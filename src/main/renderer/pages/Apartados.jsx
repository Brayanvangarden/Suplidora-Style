import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { apartadosService } from "../services/apartados.service";
import { tiendaService } from "../services/tienda.service";
import { filtrarApartadosSeguimiento } from "../utils/apartadoSeguimiento";
import ApartadosIndicadores from "../components/apartados/ApartadosIndicadores";
import ApartadosListado from "../components/apartados/ApartadosListado";
import NuevoApartadoModal from "../components/apartados/NuevoApartadoModal";
import ApartadoDetalleModal from "../components/apartados/ApartadoDetalleModal";

const STATUS_LABELS = {
  RESERVADO: "Reservado",
  ABONADO: "Con abonos",
  PAGADO_PENDIENTE_ENTREGA: "Pagado · pendiente de entrega",
  ENTREGADO: "Entregado",
  VENCIDO: "Vencido",
  CANCELADO: "Cancelado",
};

function Apartados() {
  const { user, isAdmin } = useAuth();
  const puedeCrear = isAdmin || Number(user?.permite_crear_apartado) === 1;
  const [apartados, setApartados] = useState([]);
  const [metodosPago, setMetodosPago] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingDetalle, setLoadingDetalle] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [apartadoEditando, setApartadoEditando] = useState(null);
  const [eliminandoApartadoId, setEliminandoApartadoId] = useState(null);
  const [detalle, setDetalle] = useState(null);

  const refresh = useCallback(async (detailId = null) => {
    setLoading(true);
    setError("");
    try {
      const rows = await apartadosService.getAll();
      const upcoming = new Set(filtrarApartadosSeguimiento(rows, "proximos").map((item) => item.id));
      const overdue = new Set(filtrarApartadosSeguimiento(rows, "vencidos").map((item) => item.id));
      const paid = new Set(filtrarApartadosSeguimiento(rows, "pagados").map((item) => item.id));
      setApartados(rows.map((item) => ({
        ...item,
        estado_label: STATUS_LABELS[item.estado] ?? item.estado,
        _segment: upcoming.has(item.id) ? "proximos" : overdue.has(item.id) ? "vencidos" : paid.has(item.id) ? "pagados" : "",
      })));
      if (detailId) {
        const freshDetail = await apartadosService.getById(detailId);
        setDetalle(freshDetail ? { ...freshDetail, estado_label: STATUS_LABELS[freshDetail.estado] ?? freshDetail.estado } : null);
      }
    } catch (loadError) {
      setError(loadError.message || "No se pudieron cargar los apartados.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    refresh();
    tiendaService.get().then((store) => {
      if (!active) return;
      setMetodosPago([
        ...(store.metodosPago.efectivo ? [{ value: "efectivo", label: "Efectivo" }] : []),
        ...(store.metodosPago.sinpe ? [{ value: "sinpe_movil", label: "SINPE Móvil" }] : []),
        ...(store.metodosPago.tarjeta ? [{ value: "datafono", label: "Tarjeta · datáfono" }] : []),
      ]);
    }).catch((storeError) => { if (active) setError(storeError.message || "No se pudo consultar la configuración de pagos."); });
    return () => { active = false; };
  }, [refresh]);

  const counts = useMemo(() => ({
    todos: apartados.length,
    proximos: apartados.filter((item) => item._segment === "proximos").length,
    vencidos: apartados.filter((item) => item._segment === "vencidos").length,
    pagados: apartados.filter((item) => item._segment === "pagados").length,
    activos: apartados.filter((item) => !["ENTREGADO", "CANCELADO"].includes(item.estado)).length,
  }), [apartados]);

  const abrirDetalle = async (id) => {
    setLoadingDetalle(true); setError("");
    try {
      const item = await apartadosService.getById(id);
      setDetalle({ ...item, estado_label: STATUS_LABELS[item.estado] ?? item.estado });
    } catch (detailError) { setError(detailError.message || "No se pudo abrir el detalle."); }
    finally { setLoadingDetalle(false); }
  };

  const crearTerminado = async (created) => {
    setNuevoAbierto(false);
    setMessage(`Apartado ${created.numero_apartado} creado correctamente.`);
    await refresh();
  };

  const editarApartado = async (id) => {
    setError("");
    try {
      const apartado = await apartadosService.getById(id);
      if (apartado.total_pagado > 0.005) {
        throw new Error("Solo se pueden modificar apartados sin abonos.");
      }
      setApartadoEditando(apartado);
    } catch (editError) {
      setError(editError.message || "No se pudo abrir el apartado para editar.");
    }
  };

  const modificarTerminado = async (updated) => {
    setApartadoEditando(null);
    setMessage(`Apartado ${updated.numero_apartado} actualizado correctamente.`);
    await refresh();
  };

  const eliminarApartado = async (item) => {
    if (Number(item.total_pagado) > 0.005) {
      setError("Solo se pueden eliminar apartados sin abonos.");
      return;
    }
    const confirmed = window.confirm(
      `¿Eliminar el apartado ${item.numero_apartado}? Se liberarán sus reservas y la acción quedará en la auditoría.`,
    );
    if (!confirmed) return;

    setEliminandoApartadoId(item.id);
    setError("");
    setMessage("");
    try {
      await apartadosService.eliminar(item.id);
      setDetalle((current) => current?.id === item.id ? null : current);
      setMessage(`Apartado ${item.numero_apartado} eliminado correctamente.`);
      await refresh();
    } catch (deleteError) {
      setError(deleteError.message || "No se pudo eliminar el apartado.");
    } finally {
      setEliminandoApartadoId(null);
    }
  };

  const stats = useMemo(() => ({
    activos: counts.activos,
    proximos: counts.proximos,
    vencidos: counts.vencidos,
    pagados: counts.pagados,
  }), [counts]);

  return (
    <div className="page-container apartados-page">
      <header className="apartados-page-header">
        <div><span className="apartados-kicker">RESERVAS Y SEGUIMIENTO</span><h1>Apartados</h1><p>Administra reservas, pagos y seguimiento de tus clientes.</p></div>
        {puedeCrear && <button type="button" className="btn-primary apartados-create-button" onClick={() => { setMessage(""); setNuevoAbierto(true); }}><span aria-hidden="true">＋</span> Nuevo apartado</button>}
      </header>

      {error && <div className="message-error" role="alert">{error}</div>}
      {message && <div className="message-success" role="status">{message}</div>}
      <ApartadosIndicadores totals={stats} />
      {loadingDetalle && <div className="apartados-loading-overlay"><span className="apartados-spinner" />Abriendo detalle…</div>}
      <ApartadosListado
        apartados={apartados}
        filtro={filtro}
        setFiltro={setFiltro}
        busqueda={busqueda}
        setBusqueda={setBusqueda}
        loading={loading}
        counts={counts}
        onOpen={abrirDetalle}
        onEdit={editarApartado}
        onDelete={eliminarApartado}
        deletingId={eliminandoApartadoId}
        canManage={puedeCrear}
      />
      {nuevoAbierto && <NuevoApartadoModal isAdmin={isAdmin} onClose={() => setNuevoAbierto(false)} onCreated={crearTerminado} />}
      {apartadoEditando && <NuevoApartadoModal
        isAdmin={isAdmin}
        apartadoInicial={apartadoEditando}
        onClose={() => setApartadoEditando(null)}
        onUpdated={modificarTerminado}
      />}
      {detalle && <ApartadoDetalleModal
        apartado={detalle}
        isAdmin={isAdmin}
        user={user}
        metodosPago={metodosPago}
        onClose={() => setDetalle(null)}
        onRefresh={refresh}
      />}
    </div>
  );
}

export default Apartados;
