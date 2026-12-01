function up(db) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS pagos_apartados_prohibir_update
      BEFORE UPDATE ON pagos
      WHEN EXISTS (
        SELECT 1 FROM apartados WHERE orden_id = OLD.orden_id
      ) OR EXISTS (
        SELECT 1 FROM apartados WHERE orden_id = NEW.orden_id
      )
      BEGIN
        SELECT RAISE(ABORT, 'Los abonos de apartados son inmutables');
      END;

      CREATE TRIGGER IF NOT EXISTS pagos_apartados_prohibir_delete
      BEFORE DELETE ON pagos
      WHEN EXISTS (
        SELECT 1 FROM apartados WHERE orden_id = OLD.orden_id
      )
      BEGIN
        SELECT RAISE(ABORT, 'Los abonos de apartados son inmutables');
      END;

      CREATE TRIGGER IF NOT EXISTS apartado_extensiones_prohibir_update
      BEFORE UPDATE ON apartado_extensiones
      BEGIN
        SELECT RAISE(ABORT, 'El historial de extensiones es inmutable');
      END;

      CREATE TRIGGER IF NOT EXISTS apartado_extensiones_prohibir_delete
      BEFORE DELETE ON apartado_extensiones
      BEGIN
        SELECT RAISE(ABORT, 'El historial de extensiones es inmutable');
      END;
    `);
  });

  migrate();
}

function down() {
  // La auditoría financiera se conserva sin reversión automática.
}

module.exports = { up, down };
