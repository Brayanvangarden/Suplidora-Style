function columnExists(db, table, column) {
  return db
    .prepare(`PRAGMA table_info("${table}")`)
    .all()
    .some((item) => item.name === column);
}

function up(db) {
  const migrate = db.transaction(() => {
    if (!columnExists(db, "apartados", "eliminado_en")) {
      db.exec("ALTER TABLE apartados ADD COLUMN eliminado_en TEXT");
    }
    if (!columnExists(db, "apartados", "eliminado_por")) {
      db.exec(`ALTER TABLE apartados ADD COLUMN eliminado_por INTEGER
        REFERENCES usuarios(id) ON DELETE RESTRICT`);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_apartados_eliminado_en
      ON apartados(eliminado_en);
    `);
  });
  migrate.immediate();
}

function down() {
  // Las eliminaciones lógicas y su auditoría se conservan.
}

module.exports = { up, down };
