import { useEffect, useMemo, useState } from "react";
import { formatCRC } from "../../utils/currency";

const PER_PAGE = 10;

function PencilIcon(props) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .622.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
    <path d="m15 5 4 4" />
  </svg>;
}

function TrashIcon(props) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    <line x1="10" x2="10" y1="11" y2="17" />
    <line x1="14" x2="14" y1="11" y2="17" />
  </svg>;
}

const TABS = [
  ["todos", "Todos"],
  ["proximos", "Próximos a vencer"],
  ["vencidos", "Vencidos"],
  ["pagados", "Pagados pendientes de entrega"],
];

const formatDate = (value, includeTime = false) => {
  if (!value) return "—";
  const text = String(value).replace("T", " ");
  return includeTime ? text.slice(0, 16) : text.slice(0, 10);
};

function ApartadosListado({
  apartados,
  filtro,
  setFiltro,
  busqueda,
  setBusqueda,
  loading,
  counts,
  onOpen,
  onEdit,
  onDelete,
  deletingId = null,
  canManage = false,
}) {
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const query = busqueda.trim().toLocaleLowerCase();
    return apartados.filter((item) => {
      if (filtro === "proximos" && item._segment !== "proximos") return false;
      if (filtro === "vencidos" && item._segment !== "vencidos") return false;
      if (filtro === "pagados" && item._segment !== "pagados") return false;
      if (!query) return true;
      return [item.numero_apartado, item.cliente_nombre, item.cliente_empresa]
        .some((value) => String(value ?? "").toLocaleLowerCase().includes(query));
    });
  }, [apartados, filtro, busqueda]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PER_PAGE, currentPage * PER_PAGE);

  useEffect(() => setPage(1), [filtro, busqueda]);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);

  return (
    <section className="apartados-list-card">
      <div className="apartados-list-heading">
        <div>
          <h2>Seguimiento</h2>
          <p>Consulta reservas, saldos y próximas entregas.</p>
        </div>
        <label className="apartados-search">
          <span className="sr-only">Buscar por número de apartado o cliente</span>
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={busqueda}
            onChange={(event) => setBusqueda(event.target.value)}
            placeholder="Buscar apartado o cliente…"
          />
          {busqueda && <button type="button" onClick={() => setBusqueda("")} aria-label="Limpiar búsqueda">×</button>}
        </label>
      </div>

      <div className="apartados-tabs" role="tablist" aria-label="Filtrar apartados">
        {TABS.map(([value, label]) => (
          <button
            type="button"
            role="tab"
            aria-selected={filtro === value}
            className={filtro === value ? "active" : ""}
            key={value}
            onClick={() => setFiltro(value)}
          >
            {label}<span>{counts[value] ?? 0}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="apartados-loading"><span className="apartados-spinner" />Cargando apartados…</div>
      ) : visible.length === 0 ? (
        <div className="apartados-empty">
          <span aria-hidden="true">◌</span>
          <strong>{busqueda ? "No hay coincidencias" : "Aún no hay apartados aquí"}</strong>
          <p>{busqueda ? "Prueba con otro número o nombre de cliente." : "Los apartados aparecerán en esta lista cuando se registren."}</p>
        </div>
      ) : (
        <div className="table-wrapper apartados-table-wrap">
          <table className="data-table apartados-table">
            <thead><tr>
              <th>N.º de apartado</th><th>Cliente</th><th>Creación</th><th>Vencimiento</th>
              <th>Total</th><th>Abonado</th><th>Saldo</th><th>Estado</th><th>Facturación</th><th>Acción</th>
            </tr></thead>
            <tbody>{visible.map((item) => {
              const sinAbonos = Number(item.total_pagado) <= 0.005;
              const puedeEditar = sinAbonos && item.estado === "RESERVADO" && !item.vencido;
              const puedeEliminar = sinAbonos && ["RESERVADO", "VENCIDO"].includes(item.estado);
              return <tr key={item.id}>
                <td><strong className="apartado-number">{item.numero_apartado}</strong></td>
                <td><span className="apartado-client">{item.cliente_nombre || "Cliente"}</span>{item.cliente_empresa && <small className="apartado-company">{item.cliente_empresa}</small>}</td>
                <td>{formatDate(item.fecha_creacion)}</td>
                <td className={item.vencido ? "apartado-date-overdue" : ""}>{formatDate(item.fecha_vencimiento)}</td>
                <td>{formatCRC(item.total)}</td>
                <td>{formatCRC(item.total_pagado)}</td>
                <td className="apartado-balance">{formatCRC(item.saldo_pendiente)}</td>
                <td><span className={`apartado-status apartado-status-${String(item.estado).toLowerCase()}`}>{item.estado_label}</span></td>
                <td>{item.estado_facturacion === "PENDIENTE_PAGO" ? "Pendiente de pago" : item.estado_facturacion === "PENDIENTE_FACTURACION" ? "Pendiente de documento" : "Pendiente electrónica"}</td>
                <td className="action-buttons apartado-row-actions">
                  <button type="button" className="btn-icon" title="Ver detalle" aria-label={`Ver detalle de ${item.numero_apartado}`} onClick={() => onOpen(item.id)}>{"\u{1F441}\u{FE0F}"}</button>
                  {canManage && puedeEditar && <button type="button" className="btn-edit" title="Editar apartado" aria-label={`Editar ${item.numero_apartado}`} onClick={() => onEdit(item.id)}><PencilIcon /></button>}
                  {canManage && puedeEliminar && <button type="button" className="btn-edit btn-danger" title="Eliminar apartado" aria-label={`Eliminar ${item.numero_apartado}`} disabled={deletingId === item.id} onClick={() => onDelete(item)}><TrashIcon /></button>}
                </td>
              </tr>
            })}</tbody>
          </table>
        </div>
      )}

      {!loading && filtered.length > PER_PAGE && (
        <nav className="pagination" aria-label="Paginación de apartados">
          <button type="button" className="pagination-button" disabled={currentPage === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Anterior</button>
          <span className="apartados-page-label">Página {currentPage} de {pages}</span>
          <button type="button" className="pagination-button" disabled={currentPage === pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>Siguiente</button>
        </nav>
      )}
    </section>
  );
}

export default ApartadosListado;
