function columnExists(db, table, column) {
  return db
    .prepare(`PRAGMA table_info("${table}")`)
    .all()
    .some((item) => item.name === column);
}

function up(db) {
  const migrate = db.transaction(() => {
    if (!columnExists(db, "apartado_entrega_detalles", "movimiento_id")) {
      db.exec(`
        ALTER TABLE apartado_entrega_detalles
        ADD COLUMN movimiento_id INTEGER
          REFERENCES movimientos_inventario(id) ON DELETE RESTRICT
      `);
    }

    db.exec(`
      CREATE TRIGGER IF NOT EXISTS apartado_entregas_prohibir_update
      BEFORE UPDATE ON apartado_entregas
      BEGIN
        SELECT RAISE(ABORT, 'El historial de entregas es inmutable');
      END;

      CREATE TRIGGER IF NOT EXISTS apartado_entregas_prohibir_delete
      BEFORE DELETE ON apartado_entregas
      BEGIN
        SELECT RAISE(ABORT, 'El historial de entregas es inmutable');
      END;

      CREATE TRIGGER IF NOT EXISTS apartado_entrega_detalles_prohibir_update
      BEFORE UPDATE ON apartado_entrega_detalles
      BEGIN
        SELECT RAISE(ABORT, 'El detalle de entregas es inmutable');
      END;

      CREATE TRIGGER IF NOT EXISTS apartado_entrega_detalles_prohibir_delete
      BEFORE DELETE ON apartado_entrega_detalles
      BEGIN
        SELECT RAISE(ABORT, 'El detalle de entregas es inmutable');
      END;
    `);
  });

  migrate.immediate();
}

function down() {
  // El historial de inventario no se revierte automáticamente.
}

module.exports = { up, down };
