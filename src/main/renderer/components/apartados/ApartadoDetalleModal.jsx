import { useEffect, useState } from "react";
import CrudFormFrame from "../CrudFormFrame";
import { apartadosService } from "../../services/apartados.service";
import { formatCRC } from "../../utils/currency";
import { formatMetodoPago } from "../../utils/formatMetodoPago";
import { facturasService } from "../../services/facturas.service";
import Factura from "../Factura";

const TABS = [
  ["resumen", "Resumen"], ["abonos", "Abonos"], ["facturacion", "Facturación"], ["contactos", "Seguimiento"],
  ["extensiones", "Extensiones"], ["entrega", "Entrega"],
];

function fechaCostaRica(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function siguienteDia(fecha) {
  const date = new Date(`${fecha}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function ApartadoDetalleModal({ apartado, isAdmin, user, metodosPago, onClose, onRefresh }) {
  const [tab, setTab] = useState("resumen");
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState(metodosPago[0]?.value ?? "efectivo");
  const [notaAbono, setNotaAbono] = useState("");
  const [medio, setMedio] = useState("llamada");
  const [resultado, setResultado] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [fechaNueva, setFechaNueva] = useState("");
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [facturaSeleccionada, setFacturaSeleccionada] = useState(null);

  useEffect(() => {
    if (metodosPago.length && !metodosPago.some((item) => item.value === metodo)) {
      setMetodo(metodosPago[0].value);
    }
  }, [metodosPago, metodo]);

  const closed = ["ENTREGADO", "CANCELADO"].includes(apartado.estado);
  const puedeAbonar = (isAdmin || Number(user?.permite_abono_apartado) === 1) && !closed &&
    apartado.estado !== "PAGADO_PENDIENTE_ENTREGA" && Number(apartado.saldo_pendiente) > 0 && !apartado.vencido;
  const puedeContactar = isAdmin || Number(user?.permite_contacto_apartado) === 1;
  const puedeEntregar = (isAdmin || Number(user?.permite_entrega_apartado) === 1) &&
    apartado.estado === "PAGADO_PENDIENTE_ENTREGA" && Number(apartado.saldo_pendiente) === 0 && !apartado.entrega;
  const puedeExtender = isAdmin && !closed && apartado.estado !== "PAGADO_PENDIENTE_ENTREGA";

  const ejecutar = async (operation, success) => {
    setGuardando(true); setError(""); setMensaje("");
    try { await operation(); setMensaje(success); await onRefresh(apartado.id); return true; }
    catch (operationError) { setError(operationError.message || "No se pudo completar la operación."); return false; }
    finally { setGuardando(false); }
  };

  const guardarAbono = (event) => {
    event.preventDefault();
    if (!monto || Number(monto) <= 0 || Number(monto) > Number(apartado.saldo_pendiente)) {
      setError("El monto debe ser mayor que cero y no superar el saldo pendiente."); return;
    }
    ejecutar(() => apartadosService.registrarAbono(apartado.id, { monto: Number(monto), metodo_pago: metodo, notas: notaAbono }), "Abono registrado correctamente.")
      .then((saved) => { if (saved) { setMonto(""); setNotaAbono(""); } });
  };

  const guardarContacto = (event) => {
    event.preventDefault();
    ejecutar(() => apartadosService.registrarContacto(apartado.id, { medio, resultado, observaciones }), "Contacto guardado en el historial.")
      .then((saved) => { if (saved) { setResultado(""); setObservaciones(""); } });
  };

  const guardarExtension = (event) => {
    event.preventDefault();
    ejecutar(() => apartadosService.autorizarExtension(apartado.id, { fecha_nueva: fechaNueva, motivo }), "Extensión autorizada y registrada.")
      .then((saved) => { if (saved) { setFechaNueva(""); setMotivo(""); } });
  };

  const entregar = () => {
    if (!window.confirm(`¿Registrar la entrega completa del apartado ${apartado.numero_apartado} en tienda?`)) return;
    ejecutar(() => apartadosService.entregar(apartado.id), "Entrega completa registrada.");
  };

  const abrirFacturaFinal = async () => {
    if (!apartado.factura_final?.id) return;
    try { setFacturaSeleccionada(await facturasService.getById(apartado.factura_final.id)); }
    catch (loadError) { setError(loadError.message || "No se pudo cargar el documento final."); }
  };

  let paidRunning = 0;
  return (
    <CrudFormFrame title={`Detalle · ${apartado.numero_apartado}`} size="modal-lg apartados-modal apartados-detail-modal" onClose={onClose}>
      <div className="apartado-detail-topline">
        <div><span className={`apartado-status apartado-status-${apartado.estado.toLowerCase()}`}>{apartado.estado_label}</span><span className="apartado-detail-client">{apartado.cliente_nombre}{apartado.cliente_empresa ? ` · ${apartado.cliente_empresa}` : ""}</span></div>
        <div className="apartado-detail-balance"><span>Saldo pendiente</span><strong>{formatCRC(apartado.saldo_pendiente)}</strong></div>
      </div>
      <div className="apartados-tabs apartado-detail-tabs" role="tablist" aria-label="Detalle del apartado">
        {TABS.map(([value, label]) => <button type="button" role="tab" aria-selected={tab === value} className={tab === value ? "active" : ""} key={value} onClick={() => setTab(value)}>{label}{value === "contactos" && apartado.contactos?.length > 0 && <span>{apartado.contactos.length}</span>}</button>)}
      </div>
      {error && <div className="message-error apartados-detail-message" role="alert">{error}</div>}
      {mensaje && <div className="message-success apartados-detail-message" role="status">{mensaje}</div>}

      <div className="apartado-detail-content">
        {tab === "resumen" && <>
          <div className="apartado-detail-metrics"><div><span>Total</span><strong>{formatCRC(apartado.total)}</strong></div><div><span>Total abonado</span><strong>{formatCRC(apartado.total_pagado)}</strong></div><div><span>Saldo restante</span><strong>{formatCRC(apartado.saldo_pendiente)}</strong></div></div>
          <dl className="apartado-info-grid"><div><dt>Cliente</dt><dd>{apartado.cliente_nombre}{apartado.cliente_empresa ? ` · ${apartado.cliente_empresa}` : ""}</dd></div><div><dt>Creación</dt><dd>{apartado.fecha_creacion}</dd></div><div><dt>Fecha de inicio</dt><dd>{apartado.fecha_inicio}</dd></div><div><dt>Fecha límite</dt><dd>{apartado.fecha_vencimiento}</dd></div><div><dt>Creado por</dt><dd>{apartado.usuario_creador || "—"}</dd></div><div><dt>Estado del inventario</dt><dd>{Number(apartado.cantidad_reservada) > 0 ? `${apartado.cantidad_reservada} unidades reservadas` : apartado.vencido ? "Liberado por vencimiento" : Number(apartado.total_pagado) > 0.005 ? "Sin reserva activa" : "Pendiente del primer abono"}</dd></div></dl>
          {apartado.vencido && <div className="apartado-inline-warning">Este Apartado venció y sus productos fueron liberados para la venta. Se requiere una extensión administrativa vigente para aceptar abonos.</div>}
          <h3 className="apartado-panel-title">Productos del Apartado</h3>
          <div className="table-wrapper"><table className="data-table"><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Descuento</th><th>Estado de reserva</th></tr></thead><tbody>{apartado.detalle.map((line) => { const reservation = apartado.reservas.find((item) => item.orden_detalle_id === line.id); const estadoReserva = reservation?.estado || (apartado.total_pagado > 0.005 ? "Reserva pendiente" : "Pendiente del primer abono"); return <tr key={line.id}><td>{line.producto_nombre || `Producto #${line.producto_id}`}</td><td>{line.cantidad}</td><td>{formatCRC(line.precio_unitario)}</td><td>{Number(line.descuento_porcentaje || 0)}%</td><td>{estadoReserva}</td></tr>; })}</tbody></table></div>
          {apartado.notas && <p className="apartado-detail-notes"><strong>Notas:</strong> {apartado.notas}</p>}
          {apartado.eventos?.length > 0 && <details className="apartado-audit"><summary>Ver auditoría del apartado ({apartado.eventos.length})</summary><div className="table-wrapper"><table className="data-table"><thead><tr><th>Fecha</th><th>Evento</th><th>Usuario</th><th>Detalle</th></tr></thead><tbody>{apartado.eventos.map((event) => <tr key={event.id}><td>{event.fecha_evento}</td><td>{event.tipo_evento}</td><td>{event.usuario_nombre || "—"}</td><td>{event.detalle}</td></tr>)}</tbody></table></div></details>}
        </>}

        {tab === "abonos" && <>
          {puedeAbonar && <form className="apartado-action-form" onSubmit={guardarAbono}><div className="apartado-action-heading"><div><h3>Registrar abono</h3><p>Disponible: {formatCRC(apartado.saldo_pendiente)}</p></div></div><div className="apartado-create-grid"><div className="form-group"><label htmlFor="detail-payment-amount">Monto (CRC)</label><input id="detail-payment-amount" required type="number" min="1" step="1" max={apartado.saldo_pendiente} value={monto} onChange={(event) => setMonto(event.target.value)} /></div><div className="form-group"><label htmlFor="detail-payment-method">Método de pago</label><select id="detail-payment-method" value={metodo} onChange={(event) => setMetodo(event.target.value)} required>{metodosPago.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>{metodosPago.length === 0 && <small>No hay métodos de pago habilitados.</small>}</div><div className="form-group apartado-field-wide"><label htmlFor="detail-payment-note">Nota (opcional)</label><input id="detail-payment-note" maxLength="500" value={notaAbono} onChange={(event) => setNotaAbono(event.target.value)} /></div></div><button type="submit" className="btn-primary" disabled={guardando || !metodosPago.length}>{guardando ? "Guardando…" : "Registrar abono"}</button></form>}
          {!puedeAbonar && apartado.estado !== "PAGADO_PENDIENTE_ENTREGA" && apartado.estado !== "ENTREGADO" && apartado.estado !== "CANCELADO" && <p className="apartado-no-action">No puedes registrar abonos en este apartado según su estado o tus permisos.</p>}
          <h3 className="apartado-panel-title">Historial de abonos</h3>
          {apartado.pagos.length === 0 ? <div className="apartado-empty-inline">Todavía no hay abonos registrados.</div> : <div className="table-wrapper"><table className="data-table"><thead><tr><th>Fecha</th><th>Usuario</th><th>Método</th><th>Monto</th><th>Saldo restante</th></tr></thead><tbody>{apartado.pagos.map((payment) => { paidRunning += Number(payment.monto); return <tr key={payment.id}><td>{payment.fecha_pago}</td><td>{payment.usuario_nombre || "—"}</td><td>{formatMetodoPago(payment.metodo_pago)}</td><td>{formatCRC(payment.monto)}</td><td>{formatCRC(Math.max(0, Number(apartado.total) - paidRunning))}</td></tr>; })}</tbody></table></div>}
        </>}

        {tab === "facturacion" && <>
          <div className="apartado-delivery-state"><span className="apartado-delivery-icon">{apartado.saldo_pendiente <= 0 ? "⏳" : "◷"}</span><div><strong>{apartado.saldo_pendiente > 0 ? "Pendiente de pago" : "Pendiente de facturación electrónica"}</strong><p>Los comprobantes ABONO son registros internos. El repositorio actual no integra envío ni validación fiscal con Hacienda.</p></div></div>
          {apartado.factura_final ? <div className="apartado-action-form"><h3>Documento final local</h3><p><strong>{apartado.factura_final.numero_factura}</strong> · generado {apartado.factura_final.fecha_emision}</p><p>El documento PDF local no confirma emisión o aceptación fiscal.</p><button type="button" className="btn-primary" onClick={abrirFacturaFinal}>Ver documento local</button></div> : <div className="apartado-empty-inline">El documento local final se crea al completar el pago.</div>}
        </>}

        {apartado.comprobantes_abono?.length > 0 && tab === "abonos" && <div className="apartado-inline-warning">Comprobantes internos registrados: {apartado.comprobantes_abono.map((receipt) => `${receipt.numero_comprobante} (${formatCRC(receipt.monto)})`).join(" · ")}</div>}

        {tab === "contactos" && <>
          {puedeContactar && <form className="apartado-action-form" onSubmit={guardarContacto}><div className="apartado-action-heading"><div><h3>Registrar contacto</h3><p>El seguimiento queda guardado como historial permanente.</p></div></div><div className="apartado-create-grid"><div className="form-group"><label htmlFor="contact-method">Medio</label><select id="contact-method" value={medio} onChange={(event) => setMedio(event.target.value)}><option value="llamada">Llamada</option><option value="whatsapp">WhatsApp</option><option value="visita">Visita</option><option value="otro">Otro</option></select></div><div className="form-group"><label htmlFor="contact-result">Resultado</label><input id="contact-result" required maxLength="500" value={resultado} onChange={(event) => setResultado(event.target.value)} /></div><div className="form-group apartado-field-wide"><label htmlFor="contact-notes">Observaciones</label><textarea id="contact-notes" rows="3" maxLength="2000" value={observaciones} onChange={(event) => setObservaciones(event.target.value)} /></div></div><button type="submit" className="btn-primary" disabled={guardando}>{guardando ? "Guardando…" : "Guardar contacto"}</button></form>}
          {!puedeContactar && <p className="apartado-no-action">Tu usuario no tiene permiso para registrar contactos.</p>}
          <h3 className="apartado-panel-title">Historial de contactos</h3>
          {apartado.contactos?.length ? <div className="table-wrapper"><table className="data-table"><thead><tr><th>Fecha y hora</th><th>Cliente</th><th>Medio</th><th>Resultado</th><th>Observaciones</th><th>Responsable</th></tr></thead><tbody>{apartado.contactos.map((contact) => <tr key={contact.id}><td>{contact.fecha_contacto}</td><td>{contact.cliente_nombre || "—"}</td><td>{contact.medio}</td><td>{contact.resultado}</td><td>{contact.observaciones || "—"}</td><td>{contact.usuario_nombre || "—"}</td></tr>)}</tbody></table></div> : <div className="apartado-empty-inline">Todavía no hay contactos registrados.</div>}
        </>}

        {tab === "extensiones" && <>
          {puedeExtender && <form className="apartado-action-form" onSubmit={guardarExtension}><div className="apartado-action-heading"><div><h3>Autorizar extensión</h3><p>Solo una persona administradora puede aprobar nuevas fechas.</p></div></div><div className="apartado-create-grid"><div className="form-group"><label htmlFor="extension-date">Nuevo vencimiento</label><input id="extension-date" type="date" required min={siguienteDia(fechaCostaRica())} value={fechaNueva} onChange={(event) => setFechaNueva(event.target.value)} /></div><div className="form-group"><label htmlFor="extension-reason">Motivo</label><input id="extension-reason" required maxLength="500" value={motivo} onChange={(event) => setMotivo(event.target.value)} /></div></div><button type="submit" className="btn-primary" disabled={guardando}>{guardando ? "Guardando…" : "Autorizar extensión"}</button></form>}
          {!isAdmin && <p className="apartado-no-action">Las extensiones son exclusivas de administración.</p>}
          <h3 className="apartado-panel-title">Historial de extensiones</h3>
          {apartado.extensiones?.length ? <div className="table-wrapper"><table className="data-table"><thead><tr><th>Fecha anterior</th><th>Fecha nueva</th><th>Motivo</th><th>Administrador</th><th>Autorización</th></tr></thead><tbody>{apartado.extensiones.map((extension) => <tr key={extension.id}><td>{extension.fecha_anterior}</td><td>{extension.fecha_nueva}</td><td>{extension.motivo}</td><td>{extension.usuario_nombre || "—"}</td><td>{extension.fecha_autorizacion}</td></tr>)}</tbody></table></div> : <div className="apartado-empty-inline">Todavía no hay extensiones registradas.</div>}
        </>}

        {tab === "entrega" && <>
          <div className="apartado-delivery-state"><span className={`apartado-delivery-icon ${apartado.entrega ? "done" : ""}`}>{apartado.entrega ? "✓" : "◷"}</span><div><strong>{apartado.entrega ? "Entrega completada" : apartado.estado === "PAGADO_PENDIENTE_ENTREGA" ? "Listo para entregar" : "Pendiente de pago completo"}</strong><p>{apartado.entrega ? "La entrega quedó registrada en el historial." : "La entrega es completa y solo está disponible después del pago total."}</p></div></div>
          {puedeEntregar && <button type="button" className="btn-primary" disabled={guardando} onClick={entregar}>{guardando ? "Registrando entrega…" : "Registrar entrega completa"}</button>}
          {!apartado.entrega && apartado.estado === "PAGADO_PENDIENTE_ENTREGA" && !puedeEntregar && <p className="apartado-no-action">No tienes permiso de entrega para este apartado.</p>}
          {apartado.entrega && <><dl className="apartado-info-grid"><div><dt>Fecha y hora</dt><dd>{apartado.entrega.fecha_hora}</dd></div><div><dt>Usuario</dt><dd>{apartado.entrega.usuario_nombre || "—"}</dd></div><div><dt>Ubicación</dt><dd>Tienda física</dd></div></dl><h3 className="apartado-panel-title">Detalle de entrega</h3><div className="table-wrapper"><table className="data-table"><thead><tr><th>Producto</th><th>Cantidad</th><th>Movimiento de inventario</th></tr></thead><tbody>{apartado.entrega.detalle.map((line) => <tr key={line.id}><td>{line.producto_nombre || `Producto #${line.producto_id}`}</td><td>{line.cantidad}</td><td>#{line.movimiento_id}</td></tr>)}</tbody></table></div></>}
        </>}
      </div>
      <footer className="apartado-modal-footer"><button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button></footer>
      <Factura factura={facturaSeleccionada} onClose={() => setFacturaSeleccionada(null)} />
    </CrudFormFrame>
  );
}

export default ApartadoDetalleModal;
