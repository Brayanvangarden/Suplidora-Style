import { useEffect, useMemo, useState } from "react";
import Factura from "../components/Factura";
import { facturasService } from "../services/facturas.service";
import { generarFacturaPdf } from "../services/facturaPdf.service";
import { formatDate, formatDateTime } from "../utils/formatDate";
import { formatCRC } from "../utils/currency";

const FACTURAS_POR_PAGINA = 10;

function Facturas() {
  const [registros, setRegistros] = useState([]);
  const [abonosApartado, setAbonosApartado] = useState([]);
  const [filtros, setFiltros] = useState({
    fecha_desde: "",
    fecha_hasta: "",
    estado_pago: "",
  });
  const [facturaSeleccionada, setFacturaSeleccionada] = useState(null);
  const [cargandoFacturaId, setCargandoFacturaId] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [pagina, setPagina] = useState(1);

  const cargarHistorial = async () => {
    setCargando(true);
    setError("");
    try {
      const [historial, abonos] = await Promise.all([
        facturasService.getHistorial(filtros),
        facturasService.getAbonosApartados(filtros),
      ]);
      setRegistros(historial);
      setAbonosApartado(abonos);
    } catch (err) {
      setError(err.message || "No se pudo cargar el historial de facturas.");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarHistorial();
    setPagina(1);
  }, [filtros.fecha_desde, filtros.fecha_hasta, filtros.estado_pago]);

  const totalPaginas = Math.max(
    1,
    Math.ceil(registros.length / FACTURAS_POR_PAGINA),
  );
  const paginaActual = Math.min(pagina, totalPaginas);
  const registrosVisibles = registros.slice(
    (paginaActual - 1) * FACTURAS_POR_PAGINA,
    paginaActual * FACTURAS_POR_PAGINA,
  );

  useEffect(() => {
    if (pagina > totalPaginas) setPagina(totalPaginas);
  }, [pagina, totalPaginas]);

  const resumen = useMemo(
    () => ({
      total: registros.length,
      pagadas: registros.filter((registro) => registro.estado_pago === "pagado")
        .length,
      pendientes: registros.filter(
        (registro) => registro.estado_pago === "pendiente",
      ).length,
      saldo: registros.reduce(
        (total, registro) => total + Number(registro.saldo),
        0,
      ),
    }),
    [registros],
  );

  const actualizarFiltro = (campo, valor) => {
    setFiltros((actuales) => ({ ...actuales, [campo]: valor }));
  };

  const abrirFactura = async (registro) => {
    if (!registro.factura_id) return;
    setCargandoFacturaId(registro.factura_id);
    try {
      setFacturaSeleccionada(
        await facturasService.getById(registro.factura_id),
      );
    } catch (err) {
      setError(err.message || "No se pudo cargar la factura.");
    } finally {
      setCargandoFacturaId(null);
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>🧾 Facturas</h1>
          <p>Historial de pagos, abonos y saldos por orden</p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={cargarHistorial}
        >
          Actualizar
        </button>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon">🧾</div>
          <div>
            <h3>{resumen.total}</h3>
            <p>Registros recientes</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">✅</div>
          <div>
            <h3>{resumen.pagadas}</h3>
            <p>Pagadas</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">⏳</div>
          <div>
            <h3>{resumen.pendientes}</h3>
            <p>Pendientes</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">💰</div>
          <div>
            <h3>{formatCRC(resumen.saldo)}</h3>
            <p>Saldo pendiente</p>
          </div>
        </div>
      </div>

      <section className="panel-card">
        <div className="filters-row">
          <div className="form-group">
            <label htmlFor="facturas-desde">Desde</label>
            <input
              id="facturas-desde"
              type="date"
              value={filtros.fecha_desde}
              onChange={(event) =>
                actualizarFiltro("fecha_desde", event.target.value)
              }
            />
          </div>
          <div className="form-group">
            <label htmlFor="facturas-hasta">Hasta</label>
            <input
              id="facturas-hasta"
              type="date"
              value={filtros.fecha_hasta}
              onChange={(event) =>
                actualizarFiltro("fecha_hasta", event.target.value)
              }
            />
          </div>
          <div className="form-group">
            <label htmlFor="facturas-estado">Estado de pago</label>
            <select
              id="facturas-estado"
              value={filtros.estado_pago}
              onChange={(event) =>
                actualizarFiltro("estado_pago", event.target.value)
              }
            >
              <option value="">Todos</option>
              <option value="pagado">Pagado</option>
              <option value="pendiente">Pendiente</option>
            </select>
          </div>
          <button
            type="button"
            className="btn-link-inline"
            onClick={() =>
              setFiltros({ fecha_desde: "", fecha_hasta: "", estado_pago: "" })
            }
          >
            Limpiar filtros
          </button>
        </div>
      </section>

      <section className="panel-card">
        <div className="section-heading">
          <div>
            <h2>Movimientos recientes</h2>
            <p>Las órdenes más recientes aparecen primero.</p>
          </div>
        </div>

        {cargando ? (
          <div className="page-loading">Cargando facturas...</div>
        ) : registros.length === 0 ? (
          <p className="empty-msg">
            No hay registros para los filtros seleccionados.
          </p>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Factura</th>
                  <th>Fecha</th>
                  <th>Total</th>
                  <th>Pagado</th>
                  <th>Saldo</th>
                  <th>Estado de facturación</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                {registrosVisibles.map((registro) => (
                  <tr key={registro.orden_id}>
                    <td>
                      {registro.cliente_nombre ||
                        registro.cliente_empresa ||
                        "—"}
                    </td>
                    <td>{registro.numero_apartado || `N.º ${String(registro.orden_id).padStart(4, "0")}`}</td>
                    <td>{formatDate(registro.fecha_creacion)}</td>
                    <td>{formatCRC(registro.total)}</td>
                    <td>{formatCRC(registro.monto_pagado)}</td>
                    <td>{formatCRC(registro.saldo)}</td>
                    <td>{registro.estado_facturacion === "pendiente_facturacion_electronica" ? "Pendiente de emisión/validación electrónica" : registro.estado_facturacion === "pendiente_facturacion" ? "Pendiente de documento" : registro.estado_facturacion === "documento_local" ? "Documento local" : "Pendiente de pago"}</td>
                    <td>
                      {registro.factura_id ? (
                        <div className="table-actions">
                          <button
                            type="button"
                            className="btn-action-outline"
                            onClick={() => abrirFactura(registro)}
                            disabled={cargandoFacturaId === registro.factura_id}
                          >
                            {cargandoFacturaId === registro.factura_id
                              ? "Cargando..."
                              : "Ver factura"}
                          </button>
                          <button
                            type="button"
                            className="btn-link-inline"
                            onClick={async () => {
                              const factura = await facturasService.getById(
                                registro.factura_id,
                              );
                              try {
                                await generarFacturaPdf(factura);
                              } catch (err) {
                                setError(
                                  err.message || "No se pudo generar el PDF.",
                                );
                              }
                            }}
                          >
                            Descargar PDF
                          </button>
                        </div>
                      ) : (
                        <span className="text-muted">Se genera al pagar</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {totalPaginas > 1 && (
              <nav className="pagination" aria-label="Paginación de facturas">
                <button
                  type="button"
                  className="pagination-button"
                  onClick={() => setPagina((actual) => Math.max(1, actual - 1))}
                  disabled={paginaActual === 1}
                >
                  Anterior
                </button>
                {Array.from(
                  { length: totalPaginas },
                  (_, index) => index + 1,
                ).map((numero) => (
                  <button
                    key={numero}
                    type="button"
                    className={`pagination-button ${paginaActual === numero ? "active" : ""}`}
                    onClick={() => setPagina(numero)}
                    aria-current={paginaActual === numero ? "page" : undefined}
                  >
                    {numero}
                  </button>
                ))}
                <button
                  type="button"
                  className="pagination-button"
                  onClick={() =>
                    setPagina((actual) => Math.min(totalPaginas, actual + 1))
                  }
                  disabled={paginaActual === totalPaginas}
                >
                  Siguiente
                </button>
              </nav>
            )}
          </div>
        )}
      </section>

      <section className="panel-card">
        <div className="section-heading">
          <div><h2>Comprobantes internos ABONO</h2><p>Registros internos vinculados a Apartados; no son comprobantes fiscales ni se envían a Hacienda.</p></div>
        </div>
        {abonosApartado.length === 0 ? <p className="empty-msg">No hay abonos de Apartados para estos filtros.</p> : (
          <div className="table-wrapper"><table className="data-table">
            <thead><tr><th>Comprobante</th><th>Apartado</th><th>Cliente</th><th>Fecha</th><th>Monto</th><th>Método</th><th>Usuario</th><th>Estado</th></tr></thead>
            <tbody>{abonosApartado.map((abono) => <tr key={abono.id}>
              <td>{abono.numero_comprobante}</td><td>{abono.numero_apartado}</td>
              <td>{abono.cliente_nombre || abono.cliente_empresa}</td>
              <td>{formatDateTime(abono.fecha_registro)}</td><td>{formatCRC(abono.monto)}</td>
              <td>{abono.metodo_pago}</td><td>{abono.usuario_nombre}</td><td>{abono.estado}</td>
            </tr>)}</tbody>
          </table></div>
        )}
      </section>

      {error && <p className="message-error">{error}</p>}
      <Factura
        factura={facturaSeleccionada}
        onClose={() => setFacturaSeleccionada(null)}
      />
    </div>
  );
}

export default Facturas;
