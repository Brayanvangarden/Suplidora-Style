function getCostaRicaDateString(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function sumarDiasIso(fecha, dias) {
  const date = new Date(`${fecha}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + dias);
  return date.toISOString().slice(0, 10);
}

export function filtrarApartadosSeguimiento(apartados, filtro, now = new Date()) {
  const hoy = getCostaRicaDateString(now);
  const limite = sumarDiasIso(hoy, 30);
  return apartados.filter((apartado) => {
    if (filtro === "vencidos") return apartado.estado === "VENCIDO";
    if (filtro === "pagados") {
      return apartado.estado === "PAGADO_PENDIENTE_ENTREGA";
    }
    if (filtro === "proximos") {
      return (
        !["ENTREGADO", "CANCELADO", "PAGADO_PENDIENTE_ENTREGA"].includes(
          apartado.estado,
        ) &&
        apartado.fecha_vencimiento >= hoy &&
        apartado.fecha_vencimiento <= limite
      );
    }
    return true;
  });
}
