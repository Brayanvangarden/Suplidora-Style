function up(db) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS apartado_abono_secuencias (
        anio INTEGER PRIMARY KEY,
        ultimo_secuencia INTEGER NOT NULL CHECK(ultimo_secuencia >= 0)
      );

      CREATE TABLE IF NOT EXISTS apartado_abono_registros (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        numero_comprobante TEXT NOT NULL UNIQUE,
        apartado_id INTEGER NOT NULL REFERENCES apartados(id) ON DELETE RESTRICT,
        orden_id INTEGER NOT NULL REFERENCES ordenes(id) ON DELETE RESTRICT,
        pago_id INTEGER NOT NULL UNIQUE REFERENCES pagos(id) ON DELETE RESTRICT,
        cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
        fecha_registro TEXT NOT NULL,
        monto REAL NOT NULL CHECK(monto > 0),
        metodo_pago TEXT NOT NULL,
        estado TEXT NOT NULL DEFAULT 'REGISTRADO'
          CHECK(estado IN ('REGISTRADO'))
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_abono_registros_apartado
        ON apartado_abono_registros(apartado_id, fecha_registro, id);
      CREATE INDEX IF NOT EXISTS idx_apartado_abono_registros_cliente
        ON apartado_abono_registros(cliente_id, fecha_registro);

      CREATE TABLE IF NOT EXISTS apartado_factura_abonos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        factura_id INTEGER NOT NULL REFERENCES facturas(id) ON DELETE RESTRICT,
        abono_registro_id INTEGER NOT NULL
          REFERENCES apartado_abono_registros(id) ON DELETE RESTRICT,
        UNIQUE(factura_id, abono_registro_id)
      );

      CREATE TRIGGER IF NOT EXISTS apartado_abono_registros_prohibir_update
      BEFORE UPDATE ON apartado_abono_registros
      BEGIN
        SELECT RAISE(ABORT, 'Los comprobantes internos de abono son inmutables');
      END;
      CREATE TRIGGER IF NOT EXISTS apartado_abono_registros_prohibir_delete
      BEFORE DELETE ON apartado_abono_registros
      BEGIN
        SELECT RAISE(ABORT, 'Los comprobantes internos de abono son inmutables');
      END;
      CREATE TRIGGER IF NOT EXISTS apartado_factura_abonos_prohibir_update
      BEFORE UPDATE ON apartado_factura_abonos
      BEGIN
        SELECT RAISE(ABORT, 'La relación entre factura y abonos es inmutable');
      END;
      CREATE TRIGGER IF NOT EXISTS apartado_factura_abonos_prohibir_delete
      BEFORE DELETE ON apartado_factura_abonos
      BEGIN
        SELECT RAISE(ABORT, 'La relación entre factura y abonos es inmutable');
      END;
    `);

    const pendientes = db.prepare(`
      SELECT p.id AS pago_id, p.orden_id, p.cliente_id, p.usuario_id,
             p.fecha_pago, p.monto, p.metodo_pago, ap.id AS apartado_id,
             ap.usuario_creador_id
      FROM pagos p
      JOIN apartados ap ON ap.orden_id = p.orden_id
      WHERE NOT EXISTS (
        SELECT 1 FROM apartado_abono_registros r WHERE r.pago_id = p.id
      )
      ORDER BY p.fecha_pago, p.id
    `).all();
    const leerSecuencia = db.prepare(
      "SELECT ultimo_secuencia FROM apartado_abono_secuencias WHERE anio = ?",
    );
    const crearSecuencia = db.prepare(`
      INSERT INTO apartado_abono_secuencias(anio, ultimo_secuencia)
      VALUES (?, 0) ON CONFLICT(anio) DO NOTHING
    `);
    const incrementarSecuencia = db.prepare(`
      UPDATE apartado_abono_secuencias SET ultimo_secuencia = ultimo_secuencia + 1
      WHERE anio = ?
    `);
    const guardar = db.prepare(`
      INSERT INTO apartado_abono_registros(
        numero_comprobante, apartado_id, orden_id, pago_id, cliente_id,
        usuario_id, fecha_registro, monto, metodo_pago, estado
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REGISTRADO')
    `);
    for (const payment of pendientes) {
      const year = Number(String(payment.fecha_pago || "").slice(0, 4)) || new Date().getFullYear();
      crearSecuencia.run(year);
      incrementarSecuencia.run(year);
      const next = Number(leerSecuencia.get(year).ultimo_secuencia);
      guardar.run(
        `AB-${year}-${String(next).padStart(6, "0")}`,
        payment.apartado_id,
        payment.orden_id,
        payment.pago_id,
        payment.cliente_id,
        payment.usuario_id ?? payment.usuario_creador_id,
        payment.fecha_pago,
        payment.monto,
        payment.metodo_pago,
      );
    }

    db.prepare(`
      INSERT OR IGNORE INTO apartado_factura_abonos(factura_id, abono_registro_id)
      SELECT f.id, r.id
      FROM facturas f
      JOIN apartados ap ON ap.orden_id = f.orden_id
      JOIN apartado_abono_registros r ON r.apartado_id = ap.id
    `).run();
  });
  migrate.immediate();
}

function down() {
  // Los comprobantes financieros históricos no se eliminan automáticamente.
}

module.exports = { up, down };
