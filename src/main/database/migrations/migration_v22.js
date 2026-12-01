function columnExists(db, table, column) {
  return db.prepare(`PRAGMA table_info("${table}")`).all()
    .some((item) => item.name === column);
}

function up(db) {
  const migrate = db.transaction(() => {
    if (!columnExists(db, "apartado_contactos", "cliente_id")) {
      db.exec(`
        ALTER TABLE apartado_contactos
        ADD COLUMN cliente_id INTEGER REFERENCES clientes(id) ON DELETE RESTRICT
      `);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_apartado_contactos_cliente
        ON apartado_contactos(cliente_id);
      CREATE TRIGGER IF NOT EXISTS apartado_contactos_prohibir_update
      BEFORE UPDATE ON apartado_contactos
      BEGIN
        SELECT RAISE(ABORT, 'El historial de contactos es inmutable');
      END;
      CREATE TRIGGER IF NOT EXISTS apartado_contactos_prohibir_delete
      BEFORE DELETE ON apartado_contactos
      BEGIN
        SELECT RAISE(ABORT, 'El historial de contactos es inmutable');
      END;
    `);
  });
  migrate.immediate();
}

function down() {
  // El historial de contactos es permanente y no se revierte automáticamente.
}

module.exports = { up, down };
