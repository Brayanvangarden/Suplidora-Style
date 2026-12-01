import { useEffect, useMemo, useState } from "react";
import CrudFormFrame from "../CrudFormFrame";
import { clientesService } from "../../services/clientes.service";
import { productosService } from "../../services/productos.service";
import { apartadosService } from "../../services/apartados.service";
import { formatCRC } from "../../utils/currency";

function fechaCostaRica() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function addThreeCalendarMonths(startDate) {
  const [year, month, day] = startDate.split("-").map(Number);
  const targetMonthIndex = month - 1 + 3;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = (targetMonthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const pad = (value) => String(value).padStart(2, "0");
  return `${targetYear}-${pad(targetMonth)}-${pad(Math.min(day, lastDay))}`;
}

function NuevoApartadoModal({ onClose, onCreated, onUpdated, apartadoInicial = null, isAdmin = false }) {
  const [clientes, setClientes] = useState([]);
  const [productos, setProductos] = useState([]);
  const [cargandoCatalogos, setCargandoCatalogos] = useState(true);
  const [clienteId, setClienteId] = useState("");
  const [buscarCliente, setBuscarCliente] = useState("");
  const [buscarProducto, setBuscarProducto] = useState("");
  const [productoId, setProductoId] = useState("");
  const [cantidadNueva, setCantidadNueva] = useState("1");
  const [lineas, setLineas] = useState([]);
  const [descuentoGeneral, setDescuentoGeneral] = useState("0");
  const [notas, setNotas] = useState("");
  const [tipoPlazo, setTipoPlazo] = useState("tres_meses");
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [motivoPlazo, setMotivoPlazo] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [cargandoPreview, setCargandoPreview] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const fechaInicio = fechaCostaRica();
  const vencimientoEstimado = tipoPlazo === "otro"
    ? (fechaVencimiento || "Selecciona la fecha autorizada")
    : addThreeCalendarMonths(fechaInicio);

  useEffect(() => {
    let active = true;
    Promise.all([clientesService.getAll(), productosService.getAll()])
      .then(([clientData, productData]) => {
        if (!active) return;
        setClientes(clientData.filter((item) => item.estado !== "inactivo"));
        setProductos(productData.filter((item) => item.estado === "activo"));
      })
      .catch((loadError) => { if (active) setError(loadError.message || "No se pudieron cargar clientes y productos."); })
      .finally(() => { if (active) setCargandoCatalogos(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!apartadoInicial) return;
    const cantidadesReservadas = new Map();
    for (const reserva of apartadoInicial.reservas ?? []) {
      if (reserva.estado !== "RESERVADA") continue;
      const id = Number(reserva.producto_id);
      cantidadesReservadas.set(id, (cantidadesReservadas.get(id) ?? 0) + Number(reserva.cantidad));
    }
    setClienteId(String(apartadoInicial.cliente_id));
    setDescuentoGeneral(String(apartadoInicial.descuento_orden_porcentaje ?? 0));
    setNotas(apartadoInicial.notas ?? "");
    setLineas(apartadoInicial.detalle.map((linea) => {
      const producto = productos.find((item) => Number(item.id) === Number(linea.producto_id));
      return {
        producto_id: Number(linea.producto_id),
        nombre: linea.producto_nombre ?? producto?.nombre ?? `Producto #${linea.producto_id}`,
        sku: linea.producto_sku ?? producto?.sku,
        disponible: Number(producto?.stockDisponible ?? 0) + Number(cantidadesReservadas.get(Number(linea.producto_id)) ?? linea.cantidad),
        cantidad: Number(linea.cantidad),
        precio_unitario: Number(linea.precio_unitario),
        descuento_porcentaje: Number(linea.descuento_porcentaje ?? 0),
      };
    }));
  }, [apartadoInicial, productos]);

  const clientesVisibles = useMemo(() => {
    const q = buscarCliente.trim().toLocaleLowerCase();
    return clientes.filter((cliente) => !q || [cliente.nombre, cliente.empresa, cliente.numero_identificacion]
      .some((value) => String(value ?? "").toLocaleLowerCase().includes(q)));
  }, [clientes, buscarCliente]);

  const productosVisibles = useMemo(() => {
    const q = buscarProducto.trim().toLocaleLowerCase();
    return productos.filter((producto) => Number(producto.stockDisponible) > 0 &&
      !lineas.some((linea) => Number(linea.producto_id) === Number(producto.id)) &&
      (!q || [producto.nombre, producto.sku, producto.categoria_nombre].some((value) => String(value ?? "").toLocaleLowerCase().includes(q))));
  }, [productos, buscarProducto, lineas]);

  const fecha = useMemo(() => ({
    fecha_inicio: fechaInicio,
    tipo_plazo: tipoPlazo,
    ...(tipoPlazo === "otro" ? { fecha_vencimiento: fechaVencimiento, motivo_plazo: motivoPlazo } : {}),
  }), [fechaInicio, tipoPlazo, fechaVencimiento, motivoPlazo]);

  useEffect(() => {
    if (!clienteId || lineas.length === 0 || (tipoPlazo === "otro" && !fechaVencimiento)) { setPreview(null); return undefined; }
    let active = true;
    const timer = setTimeout(async () => {
      setCargandoPreview(true);
      try {
        const result = await apartadosService.preview({
          cliente_id: Number(clienteId), ...fecha,
          descuento_orden_porcentaje: Number(descuentoGeneral || 0), notas,
          detalle: lineas.map((linea) => ({
            producto_id: Number(linea.producto_id),
            cantidad: Number(linea.cantidad),
            precio_unitario: Number(linea.precio_unitario),
            descuento_porcentaje: Number(linea.descuento_porcentaje || 0),
          })),
        });
        if (active) { setPreview(result); setError(""); }
      } catch (previewError) { if (active) { setPreview(null); setError(previewError.message); } }
      finally { if (active) setCargandoPreview(false); }
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [clienteId, lineas, descuentoGeneral, notas, fecha]);

  const agregarProducto = () => {
    if (!productoId) {
      setError("Falta seleccionar el producto para el Apartado.");
      return;
    }
    const producto = productos.find((item) => Number(item.id) === Number(productoId));
    const quantity = Number(cantidadNueva);
    if (!producto) {
      setError("El producto seleccionado ya no está disponible.");
      return;
    }
    if (!cantidadNueva.trim()) {
      setError(`Falta indicar la cantidad de ${producto.nombre}.`);
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(`La cantidad de ${producto.nombre} debe ser mayor que cero.`);
      return;
    }
    if (quantity > Number(producto.stockDisponible)) {
      setError(`La disponibilidad de ${producto.nombre} es ${producto.stockDisponible}.`);
      return;
    }
    setLineas((items) => [...items, {
      producto_id: Number(producto.id),
      nombre: producto.nombre,
      sku: producto.sku,
      disponible: Number(producto.stockDisponible),
      cantidad: quantity,
      precio_unitario: Number(producto.precio ?? producto.precio_unitario ?? 0),
      descuento_porcentaje: 0,
    }]);
    setProductoId(""); setCantidadNueva("1"); setError("");
  };

  const actualizarLinea = (id, field, value) => setLineas((items) => items.map((linea) =>
    linea.producto_id === id ? { ...linea, [field]: value } : linea));

  const guardar = async (event) => {
    event.preventDefault();
    setError("");
    if (!clienteId) { setError("Selecciona un cliente."); return; }
    if (!lineas.length) { setError("Falta agregar el producto y especificar su cantidad."); return; }
    for (const linea of lineas) {
      const cantidad = Number(linea.cantidad);
      if (!linea.producto_id) {
        setError("Falta seleccionar un producto para el Apartado."); return;
      }
      if (!Number.isFinite(cantidad) || cantidad <= 0) {
        setError(`Falta indicar una cantidad válida para ${linea.nombre}.`); return;
      }
      if (cantidad > Number(linea.disponible)) {
        setError(`La cantidad de ${linea.nombre} supera las unidades disponibles (${linea.disponible}).`); return;
      }
    }
    setGuardando(true);
    try {
      const payload = {
        cliente_id: Number(clienteId), ...fecha,
        descuento_orden_porcentaje: Number(descuentoGeneral || 0), notas,
        detalle: lineas.map((linea) => ({
          producto_id: Number(linea.producto_id),
          cantidad: Number(linea.cantidad),
          precio_unitario: Number(linea.precio_unitario),
          descuento_porcentaje: Number(linea.descuento_porcentaje || 0),
        })),
      };
      if (apartadoInicial) {
        const updated = await apartadosService.modificar(apartadoInicial.id, payload);
        await onUpdated(updated);
      } else {
        const created = await apartadosService.crear(payload);
        await onCreated(created);
      }
    } catch (saveError) { setError(saveError.message || (apartadoInicial ? "No se pudieron guardar los cambios del apartado." : "No se pudo crear el apartado.")); }
    finally { setGuardando(false); }
  };

  return (
    <CrudFormFrame title={apartadoInicial ? `Editar apartado ${apartadoInicial.numero_apartado}` : "Nuevo apartado"} size="modal-lg apartados-modal" onClose={onClose}>
      <form className="apartado-create-form" onSubmit={guardar}>
        <div className="apartado-form-intro"><span className="apartado-form-mark">✦</span><div><strong>Reserva para tu cliente</strong><p>La fecha límite se calcula a tres meses calendario.</p></div></div>
        {error && <div className="message-error" role="alert">{error}</div>}
        {cargandoCatalogos ? <div className="apartados-loading"><span className="apartados-spinner" />Cargando clientes y productos…</div> : (
          <>
            <section className="apartado-form-section">
              <div className="apartado-section-heading"><span>01</span><div><h3>Cliente y vigencia</h3><p>Selecciona quién realizará el apartado.</p></div></div>
              <div className="apartado-create-grid">
                <div className="form-group apartado-field-wide">
                  <label htmlFor="apartado-cliente-search">Buscar cliente</label>
                  <input id="apartado-cliente-search" value={buscarCliente} onChange={(event) => setBuscarCliente(event.target.value)} placeholder="Nombre, empresa o identificación" />
                  <select className="apartado-select-spaced" value={clienteId} disabled={Boolean(apartadoInicial)} onChange={(event) => setClienteId(event.target.value)}>
                    <option value="">Selecciona un cliente…</option>
                    {clientesVisibles.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nombre}{cliente.empresa ? ` · ${cliente.empresa}` : ""}</option>)}
                  </select>
                  {clientesVisibles.length === 0 && <small>No hay clientes que coincidan con la búsqueda.</small>}
                </div>
                {apartadoInicial ? <div className="form-group"><label>Vencimiento</label><strong>{apartadoInicial.fecha_vencimiento}</strong><small>El plazo de un Apartado existente no se modifica desde esta pantalla.</small></div> : <div className="form-group">
                  <label htmlFor="apartado-plazo">Plazo</label>
                  <select id="apartado-plazo" value={tipoPlazo} onChange={(event) => setTipoPlazo(event.target.value)}>
                    <option value="tres_meses">Tres meses calendario</option>
                    {isAdmin && <option value="otro">Otro plazo (requiere autorización)</option>}
                  </select>
                  {tipoPlazo === "otro" && <>
                    <label htmlFor="apartado-vencimiento-especial">Fecha de vencimiento</label>
                    <input id="apartado-vencimiento-especial" type="date" min={fechaInicio} required value={fechaVencimiento} onChange={(event) => setFechaVencimiento(event.target.value)} />
                    <label htmlFor="apartado-motivo-plazo">Motivo de autorización</label>
                    <input id="apartado-motivo-plazo" required maxLength="500" value={motivoPlazo} onChange={(event) => setMotivoPlazo(event.target.value)} />
                  </>}
                </div>}
                <div className="apartado-validity-card"><span>Inicio</span><strong>{fechaInicio}</strong><span>Vencimiento estimado</span><strong>{vencimientoEstimado}</strong></div>
              </div>
            </section>

            <section className="apartado-form-section">
              <div className="apartado-section-heading"><span>02</span><div><h3>Productos del Apartado</h3><p>El stock sigue disponible para la venta hasta el primer abono. Si se agota, el abono no se registrará.</p></div></div>
              <div className="apartado-product-picker">
                <div className="form-group"><label htmlFor="apartado-product-search">Buscar producto</label><input id="apartado-product-search" value={buscarProducto} onChange={(event) => setBuscarProducto(event.target.value)} placeholder="Nombre, SKU o categoría" /></div>
                <div className="form-group"><label htmlFor="apartado-product-select">Producto</label><select id="apartado-product-select" value={productoId} onChange={(event) => { setProductoId(event.target.value); setError(""); }}><option value="">Selecciona un producto…</option>{productosVisibles.map((producto) => <option key={producto.id} value={producto.id}>{producto.nombre} · disponibles {producto.stockDisponible} · {formatCRC(producto.precio)}</option>)}</select></div>
                <div className="form-group apartado-quantity-picker"><label htmlFor="apartado-product-quantity">Cantidad</label><input id="apartado-product-quantity" type="number" min="0.001" step="0.001" value={cantidadNueva} onChange={(event) => { setCantidadNueva(event.target.value); setError(""); }} /></div>
                <button type="button" className="btn-secondary apartado-add-product" onClick={agregarProducto}>Agregar</button>
              </div>
              {lineas.length === 0 ? <div className="apartado-lines-empty">Agrega productos para revisar disponibilidad y montos.</div> : (
                <div className="table-wrapper apartado-lines-table-wrap"><table className="data-table apartado-lines-table"><thead><tr><th>Producto</th><th>Disponible</th><th>Cantidad</th><th>Precio unitario</th><th>Desc. línea %</th><th>Subtotal</th><th /></tr></thead>
                  <tbody>{lineas.map((linea, index) => {
                    const estimated = preview?.lineas?.[index]?.subtotal;
                    return <tr key={linea.producto_id}><td><strong>{linea.nombre}</strong><small className="apartado-company">{linea.sku || `#${linea.producto_id}`}</small></td><td>{linea.disponible}</td><td><input aria-label={`Cantidad de ${linea.nombre}`} type="number" min="0.001" max={linea.disponible} step="0.001" value={linea.cantidad} onChange={(event) => actualizarLinea(linea.producto_id, "cantidad", event.target.value)} /></td><td>{formatCRC(linea.precio_unitario)}</td><td><input aria-label={`Descuento de ${linea.nombre}`} type="number" min="0" max="100" step="0.01" value={linea.descuento_porcentaje} onChange={(event) => actualizarLinea(linea.producto_id, "descuento_porcentaje", event.target.value)} /></td><td>{estimated == null ? "—" : formatCRC(estimated)}</td><td><button type="button" className="apartado-remove-line" aria-label={`Quitar ${linea.nombre}`} onClick={() => setLineas((items) => items.filter((item) => item.producto_id !== linea.producto_id))}>×</button></td></tr>;
                  })}</tbody></table></div>
              )}
            </section>

            <section className="apartado-form-section">
              <div className="apartado-section-heading"><span>03</span><div><h3>Descuento y notas</h3><p>El total final siempre lo confirma el backend al guardar.</p></div></div>
              <div className="apartado-create-grid">
                <div className="form-group"><label htmlFor="apartado-global-discount">Descuento general (%)</label><input id="apartado-global-discount" type="number" min="0" max="100" step="0.01" value={descuentoGeneral} onChange={(event) => setDescuentoGeneral(event.target.value)} /></div>
                <div className="form-group"><label htmlFor="apartado-notes">Notas</label><textarea id="apartado-notes" rows="2" maxLength="2000" value={notas} onChange={(event) => setNotas(event.target.value)} placeholder="Información adicional (opcional)" /></div>
              </div>
              <div className="apartado-total-preview"><div><span>Subtotal</span><strong>{preview ? formatCRC(preview.subtotal) : formatCRC(0)}</strong></div><div><span>Descuento general</span><strong>− {preview ? formatCRC(preview.descuento_orden) : formatCRC(0)}</strong></div><div className="apartado-total-final"><span>Total estimado</span><strong>{cargandoPreview ? "Calculando…" : formatCRC(preview?.total)}</strong></div></div>
            </section>
          </>
        )}
        <footer className="apartado-modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={guardando || cargandoCatalogos}>
            {guardando ? (apartadoInicial ? "Guardando cambios…" : "Guardando apartado…") : (apartadoInicial ? "Guardar cambios" : "Crear apartado")}
          </button>
        </footer>
      </form>
    </CrudFormFrame>
  );
}

export default NuevoApartadoModal;
