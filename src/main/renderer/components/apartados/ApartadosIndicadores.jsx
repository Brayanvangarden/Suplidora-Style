const CARDS = [
  ["activos", "Apartados activos", "◉"],
  ["proximos", "Próximos a vencer", "◷"],
  ["vencidos", "Apartados vencidos", "!"],
  ["pagados", "Pagados pendientes de entrega", "✓"],
];

function ApartadosIndicadores({ totals }) {
  return (
    <section className="apartados-stats" aria-label="Resumen de apartados">
      {CARDS.map(([key, label, icon]) => (
        <article className={`apartados-stat apartados-stat-${key}`} key={key}>
          <span className="apartados-stat-icon" aria-hidden="true">{icon}</span>
          <div>
            <p>{label}</p>
            <strong>{Number(totals[key] ?? 0).toLocaleString("es-CR")}</strong>
          </div>
        </article>
      ))}
    </section>
  );
}

export default ApartadosIndicadores;
