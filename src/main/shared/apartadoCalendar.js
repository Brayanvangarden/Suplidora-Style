function padTwo(value) {
  return String(value).padStart(2, "0");
}

function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!match) throw new Error("Fecha inválida. Use el formato YYYY-MM-DD.");

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error("Fecha inválida.");
  }

  return { year, month, day };
}

function formatIsoDate({ year, month, day }) {
  return `${year}-${padTwo(month)}-${padTwo(day)}`;
}

function getCostaRicaDateString(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const values = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return `${values.year}-${values.month}-${values.day}`;
}

function getCostaRicaDateTimeString(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}

function addThreeCalendarMonths(startDate) {
  const { year, month, day } = parseIsoDate(startDate);
  const targetMonthIndex = month - 1 + 3;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = (targetMonthIndex % 12) + 1;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth, 0),
  ).getUTCDate();

  return formatIsoDate({
    year: targetYear,
    month: targetMonth,
    day: Math.min(day, lastDay),
  });
}

function isFechaVencida(fechaVencimiento, now = new Date()) {
  parseIsoDate(fechaVencimiento);
  const today = getCostaRicaDateString(now);
  return today > fechaVencimiento;
}

module.exports = {
  addThreeCalendarMonths,
  getCostaRicaDateString,
  getCostaRicaDateTimeString,
  isFechaVencida,
  parseIsoDate,
};
