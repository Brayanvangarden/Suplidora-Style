function up(db) {
  const migrate = db.transaction(() => {
    const eventTable = db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='apartado_eventos'",
      )
      .get();
    if (!eventTable) return;

    db.exec(`
      CREATE TRIGGER IF NOT EXISTS apartados_eventos_prohibir_update
      BEFORE UPDATE ON apartado_eventos
      BEGIN
        SELECT RAISE(ABORT, 'El historial de apartado_eventos es inmutable');
      END;

      CREATE TRIGGER IF NOT EXISTS apartados_eventos_prohibir_delete
      BEFORE DELETE ON apartado_eventos
      BEGIN
        SELECT RAISE(ABORT, 'El historial de apartado_eventos es inmutable');
      END;
    `);
  });

  migrate();
}

function down() {
  // Las reglas de inmutabilidad se conservan por seguridad.
}

module.exports = { up, down };
