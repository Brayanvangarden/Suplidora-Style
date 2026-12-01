import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { usePagos } from "../hooks/usePagos";
import { useClientes } from "../hooks/useClientes";
import { useOrdenes } from "../hooks/useOrdenes";
import Factura from "../components/Factura";
import { facturasService } from "../services/facturas.service";
import { formatCRC } from "../utils/currency";
import { formatMetodoPago } from "../utils/formatMetodoPago";
import { useTienda } from "../hooks/useTienda";
import { apartadosService } from "../services/apartados.service";

const METODOS_PAGO = [
  { value: "efectivo", label: "Efectivo", key: "efectivo" },
  { value: "sinpe_movil", label: "SINPE", key: "sinpe" },
  { value: "datafono", label: "Tarjeta", key: "tarjeta" },
];

const formatOrdenNumero = (id) =>
  `N.º ${String(Number(id ?? 0)).padStart(4, "0")}`;
const bloquearTeclasNoNumericas = (event) => {
  if (["e", "E", "+", "-"].includes(event.key)) event.preventDefault();
};

const aceptarMonto = (value) => (/^\d*(\.\d*)?$/.test(value) ? value : null);

function Pagos() {
  const { user } = useAuth();
  const { pagos, resumen, loading, error, registrarPago } = usePagos();
  const { clientes, fetchClientes } = useClientes();
  const { ordenes, fetchOrdenes } = useOrdenes();
  const { tienda, error: errorTienda } = useTienda();
  const metodosPagoDisponibles = useMemo(
    () =>
      tienda
        ? METODOS_PAGO.filter((metodo) => tienda.metodosPago[metodo.key])
        : [],
    [tienda],
  );

  const [form, setForm] = useState({
    clienteId: "",
    ordenId: "",
    monto: "",
    tipoPago: "abono",
    metodoPago: "efectivo",
    referencia: "",
    notas: "",
  });
  const [mensaje, setMensaje] = useState("");
  const [mensajeTipo, setMensajeTipo] = useState("success");
  const [busqueda, setBusqueda] = useState("");
  const [busquedaOrden, setBusquedaOrden] = useState("");
  const [facturasPorPago, setFacturasPorPago] = useState({});
  const [facturaReciente, setFacturaReciente] = useState(null);
  const [facturaSeleccionada, setFacturaSeleccionada] = useState(null);
  const [cargandoFacturaId, setCargandoFacturaId] = useState(null);
  const [tipoOperacion, setTipoOperacion] = useState("orden");
  const [apartados, setApartados] = useState([]);
  const [apartadoSeleccionado, setApartadoSeleccionado] = useState(null);
  const [busquedaApartado, setBusquedaApartado] = useState("");
  const [guardandoAbonoApartado, setGuardandoAbonoApartado] = useState(false);

  useEffect(() => {
    if (
      metodosPagoDisponibles.length > 0 &&
      !metodosPagoDisponibles.some((metodo) => metodo.value === form.metodoPago)
    ) {
      setForm((current) => ({
        ...current,
        metodoPago: metodosPagoDisponibles[0].value,
        referencia: "",
      }));
    }
  }, [metodosPagoDisponibles, form.metodoPago]);

  const limpiarPantalla = () => {
    setForm({
      clienteId: "",
      ordenId: "",
      monto: "",
      tipoPago: "abono",
      metodoPago: "efectivo",
      referencia: "",
      notas: "",
    });
    setBusqueda("");
    setBusquedaOrden("");
    setTipoOperacion("orden");
    setApartadoSeleccionado(null);
    setBusquedaApartado("");
    setMensaje("");
    setMensajeTipo("success");
    setFacturaReciente(null);
    setFacturaSeleccionada(null);
  };

  const abrirFactura = async (pago) => {
    if (!pago.orden_id) return;
    setCargandoFacturaId(pago.id);
    try {
      const factura =
        facturasPorPago[pago.id] ??
        (await facturasService.getByPagoId(pago.id));
      if (!factura) {
        setMensajeTipo("error");
        setMensaje(
          "La factura estará disponible cuando el pago complete totalmente la orden.",
        );
        return;
      }
      setFacturasPorPago((prev) => ({ ...prev, [pago.id]: factura }));
      setFacturaSeleccionada(factura);
    } catch (err) {
      setMensajeTipo("error");
      setMensaje(err.message || "No se pudo cargar la factura.");
    } finally {
      setCargandoFacturaId(null);
    }
  };

  useEffect(() => {
    let activo = true;
    const cargarFacturas = async () => {
      const resultados = await Promise.all(
        pagos.map(async (pago) => [
          pago.id,
          await facturasService.getByPagoId(pago.id),
        ]),
      );
      if (activo) setFacturasPorPago(Object.fromEntries(resultados));
    };
    cargarFacturas().catch(() => {
      if (activo) setFacturasPorPago({});
    });
    return () => {
      activo = false;
    };
  }, [pagos]);

  useEffect(() => {
    let activo = true;
    apartadosService.getAll().then((rows) => { if (activo) setApartados(rows); }).catch(() => {});
    return () => { activo = false; };
  }, []);

  const apartadosPendientes = useMemo(() => {
    const q = busquedaApartado.trim().toLocaleLowerCase();
    return apartados.filter((item) => Number(item.saldo_pendiente) > 0.005 &&
      !["ENTREGADO", "CANCELADO", "PAGADO_PENDIENTE_ENTREGA"].includes(item.estado) &&
      (!q || [item.numero_apartado, item.cliente_nombre, item.cliente_empresa]
        .some((value) => String(value ?? "").toLocaleLowerCase().includes(q))));
  }, [apartados, busquedaApartado]);

  const seleccionarApartado = async (item) => {
    setMensaje("");
    try {
      const apartado = await apartadosService.getById(item.id);
      setApartadoSeleccionado(apartado);
      setForm((current) => ({
        ...current,
        clienteId: String(apartado.cliente_id),
        ordenId: "",
        monto: current.tipoPago === "pago_total" ? String(apartado.saldo_pendiente) : "",
      }));
    }
    catch (err) { setMensajeTipo("error"); setMensaje(err.message || "No se pudo abrir el apartado."); }
  };

  const registrarPagoApartado = async (event) => {
    event.preventDefault();
    const monto = Number(form.monto);
    if (!apartadoSeleccionado || !Number.isFinite(monto) || monto <= 0 || monto > Number(apartadoSeleccionado.saldo_pendiente)) {
      setMensajeTipo("error"); setMensaje("Selecciona un apartado y un monto que no supere su saldo."); return;
    }
    if (form.tipoPago === "pago_total" && Math.abs(monto - Number(apartadoSeleccionado.saldo_pendiente)) > 0.005) {
      setMensajeTipo("error"); setMensaje("El pago total debe cubrir todo el saldo pendiente del apartado."); return;
    }
    setGuardandoAbonoApartado(true); setMensaje("");
    try {
      const resultadoAbono = await apartadosService.registrarAbono(apartadoSeleccionado.id, {
        monto, metodo_pago: form.metodoPago, notas: form.notas,
      });
      const [updatedList, updatedDetail] = await Promise.all([
        apartadosService.getAll(), apartadosService.getById(apartadoSeleccionado.id),
        fetchPagos(), fetchOrdenes(), fetchClientes(),
      ]).then((values) => [values[0], values[1]]);
      setApartados(updatedList); setApartadoSeleccionado(updatedDetail);
      setForm((current) => ({ ...current, monto: "", tipoPago: "abono", notas: "", referencia: "" }));
      setMensajeTipo("success");
      setMensaje(`Comprobante interno ${resultadoAbono.comprobante_abono?.numero_comprobante || "ABONO"} registrado.${resultadoAbono.factura_final ? ` Documento final local ${resultadoAbono.factura_final.numero_factura} creado; su estado fiscal electrónico sigue pendiente.` : ""}`);
      if (resultadoAbono.factura_final?.id) {
        const factura = await facturasService.getById(resultadoAbono.factura_final.id);
        setFacturaReciente(factura); setFacturaSeleccionada(factura);
      }
    } catch (err) { setMensajeTipo("error"); setMensaje(err.message || "No se pudo registrar el abono del apartado."); }
    finally { setGuardandoAbonoApartado(false); }
  };

  const ordenesPendientes = useMemo(
    () =>
      ordenes
        .map((orden) => {
          const totalPagado = pagos
            .filter((pago) => String(pago.orden_id) === String(orden.id))
            .reduce((total, pago) => total + Number(pago.monto), 0);
          return {
            ...orden,
            totalPagado,
            saldoPendiente: Math.max(0, Number(orden.total) - totalPagado),
          };
        })
        .filter(
          (orden) =>
            orden.tipo_operacion !== "apartado" &&
            orden.saldoPendiente > 0.005,
        ),
    [ordenes, pagos],
  );

  const ordenSeleccionada = useMemo(
    () =>
      ordenesPendientes.find(
        (orden) => String(orden.id) === String(form.ordenId),
      ),
    [ordenesPendientes, form.ordenId],
  );

  const saldoOrdenRestante = ordenSeleccionada?.saldoPendiente ?? null;

  const clienteSeleccionado = useMemo(
    () =>
      clientes.find((cliente) => String(cliente.id) === String(form.clienteId)),
    [clientes, form.clienteId],
  );

  const ordenesCliente = useMemo(() => {
    if (!form.clienteId) return [];
    return ordenesPendientes.filter(
      (orden) => String(orden.cliente_id) === String(form.clienteId),
    );
  }, [form.clienteId, ordenesPendientes]);

  const ordenesFiltradasBusqueda = useMemo(() => {
    const q = busquedaOrden.trim().toLowerCase();
    if (!q) return [];
    return ordenesPendientes.filter(
      (orden) =>
        String(orden.id).includes(q) ||
        orden.cliente_nombre?.toLowerCase().includes(q) ||
        orden.cliente_empresa?.toLowerCase().includes(q),
    );
  }, [busquedaOrden, ordenesPendientes]);

  const seleccionarOrden = (orden) => {
    setForm({
      ...form,
      clienteId: String(orden.cliente_id),
      ordenId: String(orden.id),
      monto: form.tipoPago === "pago_total" ? String(orden.saldoPendiente) : "",
      referencia: "",
    });
    setBusquedaOrden("");
    setMensaje("");
  };

  const limpiarOrdenSeleccionada = () => {
    setForm({ ...form, ordenId: "", monto: "", referencia: "" });
  };

  const cambiarTipoPago = (tipoPago, saldoDisponible = saldoOrdenRestante) => {
    setForm({
      ...form,
      tipoPago,
      monto:
        tipoPago === "pago_total" && saldoDisponible != null
          ? String(saldoDisponible)
          : "",
    });
  };

  const saldoOperacionRestante = tipoOperacion === "apartado"
    ? apartadoSeleccionado?.saldo_pendiente ?? null
    : saldoOrdenRestante;

  // ── Indicador en vivo: cuánto queda mientras se escribe el monto ──
  const previsualizacion = useMemo(() => {
    if (saldoOperacionRestante == null) return null;
    const monto = Number(form.monto);
    if (!monto || monto <= 0) return null;

    if (monto > saldoOperacionRestante + 0.005) {
      return { tipo: "error", texto: "El monto supera el saldo pendiente." };
    }

    const restante = saldoOperacionRestante - monto;
    if (restante <= 0.005) {
      return {
        tipo: "completo",
        texto: `Este pago deja ${tipoOperacion === "apartado" ? "el apartado" : "la orden"} completamente ${tipoOperacion === "apartado" ? "saldado" : "saldada"}.`,
      };
    }
    return {
      tipo: "abono",
      texto: `Es un abono. Después de este pago quedarán ${formatCRC(restante)} pendientes.`,
    };
  }, [form.monto, saldoOperacionRestante, tipoOperacion]);

  const pagosFiltrados = useMemo(() => {
    if (!busqueda) return pagos;
    const q = busqueda.toLowerCase();
    return pagos.filter(
      (pago) =>
        String(pago.id).includes(q) ||
        pago.cliente_nombre?.toLowerCase().includes(q) ||
        formatMetodoPago(pago.metodo_pago).toLowerCase().includes(q) ||
        String(pago.orden_id).includes(q),
    );
  }, [pagos, busqueda]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMensaje("");

    if (tipoOperacion === "apartado") {
      await registrarPagoApartado(event);
      return;
    }

    const monto = Number(form.monto);
    if (!form.clienteId || !form.ordenId || !monto || monto <= 0) {
      setMensajeTipo("error");
      setMensaje("Selecciona una orden y escribe un monto válido.");
      return;
    }

    if (
      form.tipoPago === "pago_total" &&
      Math.abs(monto - Number(saldoOrdenRestante)) > 0.005
    ) {
      setMensajeTipo("error");
      setMensaje("El pago total debe cubrir todo el saldo pendiente.");
      return;
    }

    if (monto > saldoOrdenRestante + 0.005) {
      setMensajeTipo("error");
      setMensaje(
        `El monto no puede ser mayor al saldo pendiente de la orden (${formatCRC(saldoOrdenRestante)}).`,
      );
      return;
    }

    const referencia = form.referencia.trim();
    const etiquetaReferencia = {
      datafono: "Referencia Datáfono",
      sinpe_movil: "Referencia Sinpe Móvil",
    }[form.metodoPago];
    const notasPayload = [
      form.notas?.trim(),
      referencia && etiquetaReferencia
        ? `${etiquetaReferencia}: ${referencia}`
        : "",
    ]
      .filter(Boolean)
      .join(" | ");

    const resultado = await registrarPago({
      cliente_id: Number(form.clienteId),
      orden_id: Number(form.ordenId),
      monto,
      tipo_pago: form.tipoPago,
      metodo_pago: form.metodoPago,
      notas: notasPayload,
      usuario_id: user?.id,
    });

    if (!resultado.ok) {
      setMensajeTipo("error");
      setMensaje(resultado.message || "No se pudo registrar el pago.");
      return;
    }

    setMensajeTipo("success");
    const saldoRestante = Math.max(0, saldoOrdenRestante - monto);
    setFacturaReciente(null);
    setFacturaSeleccionada(null);
    setMensaje(
      saldoRestante > 0.005
        ? `Abono registrado. Saldo restante: ${formatCRC(saldoRestante)}`
        : "Pago registrado. La orden quedó pagada.",
    );
    if (resultado.data?.id) {
      try {
        const factura = await facturasService.getByPagoId(resultado.data.id);
        setFacturaReciente(factura);
        setFacturaSeleccionada(factura);
        setFacturasPorPago((prev) => ({
          ...prev,
          [resultado.data.id]: factura,
        }));
      } catch {
        setFacturaReciente(null);
        setFacturaSeleccionada(null);
      }
    }
    await Promise.all([fetchOrdenes(), fetchClientes()]);
    setForm({
      clienteId: "",
      ordenId: "",
      monto: "",
      tipoPago: "abono",
      metodoPago: "efectivo",
      referencia: "",
      notas: "",
    });
  };

  if (loading) {
    return <div className="page-loading">Cargando pagos…</div>;
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>💳 Pagos</h1>
          <p>{pagos.length} pagos registrados</p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon">💰</div>
          <div>
            <h3>{resumen?.total_pagos ?? 0}</h3>
            <p>Pagos totales</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">📈</div>
          <div>
            <h3>
              {formatCRC(resumen?.total_recaudado)}
            </h3>
            <p>Total recaudado</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">🏦</div>
          <div>
            <h3>{formatCRC(resumen?.efectivo)}</h3>
            <p>Efectivo</p>
          </div>
        </div>
      </div>

      <div className="panel-row">
        <form className="panel-card" onSubmit={handleSubmit}>
          <div className="pago-form-header">
            <h2>Registrar pago</h2>
            <button
              type="button"
              className="btn-secondary"
              onClick={limpiarPantalla}
            >
              Limpiar
            </button>
          </div>

          <div className="form-group">
            <label htmlFor="pago-tipo-operacion">Operación que se paga</label>
            <select id="pago-tipo-operacion" value={tipoOperacion} onChange={(event) => {
              setTipoOperacion(event.target.value);
              setMensaje(""); setApartadoSeleccionado(null); setBusquedaApartado("");
              setForm((current) => ({ ...current, monto: "", notas: "", referencia: "" }));
            }}>
              <option value="orden">Orden</option><option value="apartado">Apartado</option>
            </select>
          </div>

          {/* ── Paso 1: Buscar orden (protagonista) ─────────────── */}
          {tipoOperacion === "orden" ? (!ordenSeleccionada ? (
            <div className="pago-buscador">
              <label className="pago-buscador-label">
                Número de orden o nombre del cliente
              </label>
              <div className="search-bar">
                <input
                  type="text"
                  autoFocus
                  placeholder="Ej: 12, o Andrea Solís..."
                  value={busquedaOrden}
                  onChange={(e) => setBusquedaOrden(e.target.value)}
                />
                {busquedaOrden && (
                  <button
                    type="button"
                    className="search-bar-clear"
                    onClick={() => setBusquedaOrden("")}
                    aria-label="Limpiar búsqueda"
                  >
                    ✕
                  </button>
                )}
              </div>

              {busquedaOrden && (
                <div className="pago-resultados">
                  {ordenesFiltradasBusqueda.length === 0 ? (
                    <p className="field-help">
                      No se encontró ninguna orden pendiente con eso.
                    </p>
                  ) : (
                    ordenesFiltradasBusqueda.map((orden) => (
                      <button
                        type="button"
                        key={orden.id}
                        className="pago-resultado-item"
                        onClick={() => seleccionarOrden(orden)}
                      >
                        <span className="pago-resultado-orden">
                          {formatOrdenNumero(orden.id)} — {orden.cliente_nombre}
                        </span>
                        <span className="pill pill-warn">
                          Faltan {formatCRC(orden.saldoPendiente)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {!busquedaOrden && (
                <details className="pago-alt-camino">
                  <summary>O elegir por cliente en vez de por orden</summary>
                  <div className="form-group">
                    <select
                      value={form.clienteId}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          clienteId: e.target.value,
                          ordenId: "",
                        })
                      }
                    >
                      <option value="">Selecciona un cliente</option>
                      {clientes.map((cliente) => (
                        <option key={cliente.id} value={cliente.id}>
                          {cliente.nombre}{" "}
                          {cliente.empresa ? `- ${cliente.empresa}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  {form.clienteId && ordenesCliente.length === 0 && (
                    <p className="field-help">
                      Este cliente no tiene órdenes pendientes de pago.
                    </p>
                  )}

                  {ordenesCliente.length > 0 && (
                    <div className="pago-resultados">
                      {ordenesCliente.map((orden) => (
                        <button
                          type="button"
                          key={orden.id}
                          className="pago-resultado-item"
                          onClick={() => seleccionarOrden(orden)}
                        >
                          <span className="pago-resultado-orden">
                            {formatOrdenNumero(orden.id)}
                          </span>
                          <span className="pill pill-warn">
                            Faltan {formatCRC(orden.saldoPendiente)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </details>
              )}
            </div>
          ) : (
            <>
              {/* ── Paso 2: Orden seleccionada, con sus datos ────── */}
              <div className="pago-orden-card">
                <div className="pago-orden-card-header">
                  <div>
                    <span className="pago-orden-numero">
                      Orden {formatOrdenNumero(ordenSeleccionada.id)}
                    </span>
                    <span className="pago-orden-cliente">
                      {ordenSeleccionada.cliente_nombre}
                      {ordenSeleccionada.cliente_empresa
                        ? ` — ${ordenSeleccionada.cliente_empresa}`
                        : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={limpiarOrdenSeleccionada}
                  >
                    Cambiar orden
                  </button>
                </div>

                <div className="detail-grid">
                  <div className="detail-row">
                    <span className="detail-label">Total de la orden</span>
                    <span className="detail-value">
                      {formatCRC(ordenSeleccionada.total)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Ya pagado</span>
                    <span className="detail-value">
                      {formatCRC(ordenSeleccionada.totalPagado)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Saldo pendiente</span>
                    <span className="detail-value">
                      {formatCRC(saldoOrdenRestante)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Vendedor</span>
                    <span className="detail-value">
                      {ordenSeleccionada.vendedor_nombre || "—"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="form-group">
                <label>Tipo de pago</label>
                <div className="radio-group">
                  <label>
                    <input
                      type="radio"
                      name="tipoPago"
                      value="pago_total"
                      checked={form.tipoPago === "pago_total"}
                      onChange={() => cambiarTipoPago("pago_total")}
                    />
                    Pago total
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="tipoPago"
                      value="abono"
                      checked={form.tipoPago === "abono"}
                      onChange={() => cambiarTipoPago("abono")}
                    />
                    Abono
                  </label>
                </div>
              </div>

              <div className="form-group">
                <label>
                  Monto a pagar * (máximo {formatCRC(saldoOrdenRestante)})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  autoFocus
                  value={form.monto}
                  readOnly={form.tipoPago === "pago_total"}
                  onKeyDown={bloquearTeclasNoNumericas}
                  onChange={(e) => {
                    const value = aceptarMonto(e.target.value);
                    if (value !== null) setForm({ ...form, monto: value });
                  }}
                  required
                />
                {form.tipoPago === "abono" && (
                  <button
                    type="button"
                    className="btn-link-inline"
                    onClick={() => cambiarTipoPago("pago_total")}
                  >
                    Usar el saldo completo ({formatCRC(saldoOrdenRestante)})
                  </button>
                )}
              </div>

              {previsualizacion && (
                <p
                  className={
                    previsualizacion.tipo === "error"
                      ? "message-error"
                      : previsualizacion.tipo === "completo"
                        ? "message-success"
                        : "form-note"
                  }
                >
                  {previsualizacion.texto}
                </p>
              )}

              <div className="form-group">
                <label>Método de pago</label>
                <select
                  value={form.metodoPago}
                  disabled={!tienda || metodosPagoDisponibles.length === 0}
                  onChange={(e) => {
                    const metodo = e.target.value;
                    setForm({
                      ...form,
                      metodoPago: metodo,
                      referencia: metodo === form.metodoPago ? form.referencia : "",
                    });
                  }}
                >
                  {metodosPagoDisponibles.map((metodo) => (
                    <option key={metodo.value} value={metodo.value}>
                      {metodo.label}
                    </option>
                  ))}
                </select>
              </div>

              {["datafono", "sinpe_movil"].includes(form.metodoPago) && (
                <div className="form-group">
                  <label>Referencia</label>
                  <input
                    type="text"
                    value={form.referencia}
                    onChange={(e) =>
                      setForm({ ...form, referencia: e.target.value })
                    }
                    placeholder={
                      form.metodoPago === "sinpe_movil"
                        ? "Número o referencia de Sinpe Móvil"
                        : "Número o referencia del datáfono"
                    }
                  />
                </div>
              )}

              <div className="form-group">
                <label>Notas</label>
                <textarea
                  rows={3}
                  value={form.notas}
                  onChange={(e) => setForm({ ...form, notas: e.target.value })}
                />
              </div>

              {clienteSeleccionado?.balance_pendiente != null && (
                <div className="form-note">
                  Balance pendiente total del cliente:{" "}
                  {formatCRC(clienteSeleccionado.balance_pendiente)}
                </div>
              )}
            </>
          )) : (
            <section className="pago-buscador">
              <label className="pago-buscador-label" htmlFor="pago-buscar-apartado">Buscar por número de apartado o cliente</label>
              {!apartadoSeleccionado && <>
                <input id="pago-buscar-apartado" value={busquedaApartado} onChange={(event) => setBusquedaApartado(event.target.value)} placeholder="AP-2026-00001 o nombre del cliente" />
                <div className="pago-resultados">
                  {apartadosPendientes.length === 0 ? <p className="field-help">No hay apartados pendientes que coincidan.</p> : apartadosPendientes.map((item) => (
                    <button type="button" key={item.id} className="pago-resultado-item" onClick={() => seleccionarApartado(item)}>
                      <span className="pago-resultado-orden">{item.numero_apartado} — {item.cliente_nombre}</span>
                      <span className="pill pill-warn">Saldo {formatCRC(item.saldo_pendiente)}</span>
                    </button>
                  ))}
                </div>
              </>}
              {apartadoSeleccionado && <>
                <div className="pago-orden-card">
                  <div className="pago-orden-card-header"><div><span className="pago-orden-numero">Apartado {apartadoSeleccionado.numero_apartado}</span><span className="pago-orden-cliente">{apartadoSeleccionado.cliente_nombre}</span></div><button type="button" className="btn-secondary" onClick={() => setApartadoSeleccionado(null)}>Cambiar apartado</button></div>
                  <div className="detail-grid"><div className="detail-row"><span className="detail-label">Total</span><span className="detail-value">{formatCRC(apartadoSeleccionado.total)}</span></div><div className="detail-row"><span className="detail-label">Total abonado</span><span className="detail-value">{formatCRC(apartadoSeleccionado.total_pagado)}</span></div><div className="detail-row"><span className="detail-label">Saldo pendiente</span><span className="detail-value">{formatCRC(apartadoSeleccionado.saldo_pendiente)}</span></div><div className="detail-row"><span className="detail-label">Estado</span><span className="detail-value">{apartadoSeleccionado.estado}</span></div></div>
                </div>
                <div className="form-group">
                  <label>Tipo de pago</label>
                  <div className="radio-group">
                    <label><input type="radio" name="tipoPago" value="pago_total" checked={form.tipoPago === "pago_total"} onChange={() => cambiarTipoPago("pago_total", apartadoSeleccionado.saldo_pendiente)} /> Pago total</label>
                    <label><input type="radio" name="tipoPago" value="abono" checked={form.tipoPago === "abono"} onChange={() => cambiarTipoPago("abono", apartadoSeleccionado.saldo_pendiente)} /> Abono</label>
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="pago-apartado-monto">Monto a pagar (máximo {formatCRC(apartadoSeleccionado.saldo_pendiente)})</label>
                  <input id="pago-apartado-monto" type="text" inputMode="decimal" value={form.monto} readOnly={form.tipoPago === "pago_total"} onKeyDown={bloquearTeclasNoNumericas} onChange={(event) => { const value = aceptarMonto(event.target.value); if (value !== null) setForm({ ...form, monto: value }); }} required />
                  {form.tipoPago === "abono" && <button type="button" className="btn-link-inline" onClick={() => cambiarTipoPago("pago_total", apartadoSeleccionado.saldo_pendiente)}>Usar el saldo completo ({formatCRC(apartadoSeleccionado.saldo_pendiente)})</button>}
                </div>
                {previsualizacion && <p className={previsualizacion.tipo === "error" ? "message-error" : previsualizacion.tipo === "completo" ? "message-success" : "form-note"}>{previsualizacion.texto}</p>}
                <div className="form-group"><label htmlFor="pago-apartado-metodo">Método de pago</label><select id="pago-apartado-metodo" value={form.metodoPago} disabled={!tienda || metodosPagoDisponibles.length === 0} onChange={(event) => setForm({ ...form, metodoPago: event.target.value })}>{metodosPagoDisponibles.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</select></div>
                <div className="form-group"><label htmlFor="pago-apartado-notas">Notas</label><textarea id="pago-apartado-notas" rows={2} value={form.notas} onChange={(event) => setForm({ ...form, notas: event.target.value })} /></div>
                {apartadoSeleccionado.comprobantes_abono?.length > 0 && <div className="form-note">Abonos anteriores: {apartadoSeleccionado.comprobantes_abono.map((receipt) => `${receipt.numero_comprobante} · ${formatCRC(receipt.monto)}`).join("; ")}</div>}
                {apartadoSeleccionado.vencido && <p className="message-error">Apartado vencido: necesita extensión administrativa vigente.</p>}
                {!(user?.rol === "admin" || Number(user?.permite_abono_apartado) === 1) && <p className="message-error">Tu usuario no tiene permiso para registrar abonos de Apartados.</p>}
              </>}
            </section>
          )}

          {mensaje && (
            <p
              className={
                mensajeTipo === "error" ? "message-error" : "message-success"
              }
            >
              {mensaje}
            </p>
          )}

          {mensajeTipo === "success" && facturaReciente && (
            <div className="factura-disponible">
              <strong>
                Factura generada: {facturaReciente.numero_factura}
              </strong>
              <button
                type="button"
                className="btn-primary"
                onClick={() => setFacturaSeleccionada(facturaReciente)}
              >
                Ver factura y descargar PDF
              </button>
            </div>
          )}

          <button
            className="btn-primary"
            type="submit"
            disabled={tipoOperacion === "orden"
              ? !ordenSeleccionada || !tienda || metodosPagoDisponibles.length === 0
              : !apartadoSeleccionado || apartadoSeleccionado.vencido || !(user?.rol === "admin" || Number(user?.permite_abono_apartado) === 1) || !tienda || metodosPagoDisponibles.length === 0 || guardandoAbonoApartado}
          >
            {tipoOperacion === "orden" ? "Registrar pago" : guardandoAbonoApartado ? "Registrando abono…" : "Registrar abono"}
          </button>
        </form>

        <div className="panel-card panel-table">
          <div className="toolbar">
            <h2>Órdenes pendientes de pago</h2>
          </div>

          {ordenesPendientes.length === 0 ? (
            <p className="empty-msg">No hay órdenes pendientes de pago.</p>
          ) : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Orden</th>
                    <th>Cliente</th>
                    <th>Total</th>
                    <th>Pagado</th>
                    <th>Faltante</th>
                  </tr>
                </thead>
                <tbody>
                  {ordenesPendientes.map((orden) => (
                    <tr
                      key={orden.id}
                      className={
                        String(orden.id) === String(form.ordenId)
                          ? "row-selected"
                          : ""
                      }
                      onClick={() => seleccionarOrden(orden)}
                      style={{ cursor: "pointer" }}
                    >
                      <td>{formatOrdenNumero(orden.id)}</td>
                      <td>{orden.cliente_nombre}</td>
                      <td>{formatCRC(orden.total)}</td>
                      <td>
                        {formatCRC(orden.totalPagado)}
                      </td>
                      <td>
                        {formatCRC(orden.saldoPendiente)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="toolbar">
            <h2>Historial de pagos</h2>
            <input
              type="text"
              className="search-input"
              placeholder="🔍 Buscar pagos..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>

          {pagosFiltrados.length === 0 ? (
            <p className="empty-msg">No hay pagos registrados.</p>
          ) : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Cliente</th>
                    <th>Orden</th>
                    <th>Vendedor</th>
                    <th>Monto</th>
                    <th>Tipo</th>
                    <th>Método</th>
                    <th>Fecha</th>
                    <th>Factura</th>
                  </tr>
                </thead>
                <tbody>
                  {pagosFiltrados.map((pago) => (
                    <tr key={pago.id}>
                      <td>{pago.id}</td>
                      <td>{pago.cliente_nombre}</td>
                      <td>
                        {pago.orden_id ? formatOrdenNumero(pago.orden_id) : "—"}
                      </td>
                      <td>{pago.vendedor_nombre || "—"}</td>
                      <td>{formatCRC(pago.monto)}</td>
                      <td>
                        {pago.tipo_pago === "pago_total"
                          ? "Pago total"
                          : "Abono"}
                      </td>
                      <td>{formatMetodoPago(pago.metodo_pago)}</td>
                      <td>
                        {pago.fecha_pago
                          ? new Date(pago.fecha_pago).toLocaleDateString(
                              "es-CR",
                            )
                          : "—"}
                      </td>
                      <td>
                        {pago.orden_id ? (
                          <button
                            type="button"
                            className="btn-action-outline"
                            onClick={() => abrirFactura(pago)}
                            disabled={cargandoFacturaId === pago.id}
                          >
                            {cargandoFacturaId === pago.id
                              ? "Cargando..."
                              : "Ver factura"}
                          </button>
                        ) : (
                          <span className="text-muted">Sin orden asociada</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {error && <p className="message-error">{error}</p>}
      {errorTienda && <p className="message-error">{errorTienda}</p>}
      <Factura
        factura={facturaSeleccionada}
        onClose={() => setFacturaSeleccionada(null)}
      />
    </div>
  );
}
export default Pagos;
