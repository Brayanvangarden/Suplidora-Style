function columnExists(db, table, column) {
  return db
    .prepare(`PRAGMA table_info("${table}")`)
    .all()
    .some((item) => item.name === column);
}

function up(db) {
  const migrate = db.transaction(() => {
    if (!columnExists(db, "ordenes", "tipo_operacion")) {
      db.exec(`
        ALTER TABLE ordenes
        ADD COLUMN tipo_operacion TEXT NOT NULL DEFAULT 'venta'
        CHECK(tipo_operacion IN ('venta', 'apartado'))
      `);
    }

    if (!columnExists(db, "productos", "cantidad_reservada")) {
      db.exec(`
        ALTER TABLE productos
        ADD COLUMN cantidad_reservada REAL NOT NULL DEFAULT 0
        CHECK(cantidad_reservada >= 0)
      `);
    }

    if (!columnExists(db, "ordenes_detalle", "descuento_porcentaje")) {
      db.exec(`
        ALTER TABLE ordenes_detalle
        ADD COLUMN descuento_porcentaje REAL NOT NULL DEFAULT 0
        CHECK(descuento_porcentaje >= 0 AND descuento_porcentaje <= 100)
      `);
    }

    if (!columnExists(db, "ordenes_detalle", "apartado_activo")) {
      db.exec(`
        ALTER TABLE ordenes_detalle
        ADD COLUMN apartado_activo INTEGER NOT NULL DEFAULT 1
        CHECK(apartado_activo IN (0, 1))
      `);
    }

    const permissionColumns = [
      "permite_crear_apartado",
      "permite_abono_apartado",
      "permite_entrega_apartado",
      "permite_contacto_apartado",
    ];

    for (const column of permissionColumns) {
      if (!columnExists(db, "usuarios", column)) {
        db.exec(`
          ALTER TABLE usuarios
          ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0
          CHECK(${column} IN (0, 1))
        `);
      }
    }

    db.exec(`
      UPDATE usuarios
      SET
        permite_crear_apartado = 1,
        permite_abono_apartado = 1,
        permite_entrega_apartado = 1,
        permite_contacto_apartado = 1
      WHERE rol = 'admin';

      UPDATE productos
      SET cantidad_reservada = 0
      WHERE cantidad_reservada IS NULL;

      CREATE TABLE IF NOT EXISTS apartado_secuencias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anio INTEGER NOT NULL CHECK(anio BETWEEN 2000 AND 9999),
        ultimo_secuencia INTEGER NOT NULL DEFAULT 0
          CHECK(ultimo_secuencia >= 0),
        UNIQUE(anio)
      );

      CREATE TABLE IF NOT EXISTS apartados (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        orden_id INTEGER NOT NULL UNIQUE
          REFERENCES ordenes(id) ON DELETE RESTRICT,
        numero_apartado TEXT NOT NULL UNIQUE,
        fecha_inicio TEXT NOT NULL,
        fecha_vencimiento TEXT NOT NULL,
        estado TEXT NOT NULL
          CHECK(estado IN (
            'RESERVADO',
            'ABONADO',
            'PAGADO_PENDIENTE_ENTREGA',
            'ENTREGADO',
            'VENCIDO',
            'CANCELADO'
          )),
        usuario_creador_id INTEGER NOT NULL
          REFERENCES usuarios(id) ON DELETE RESTRICT,
        creado_en TEXT NOT NULL DEFAULT (datetime('now')),
        actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_apartados_estado_vencimiento
        ON apartados(estado, fecha_vencimiento);
      CREATE INDEX IF NOT EXISTS idx_apartados_usuario_creador
        ON apartados(usuario_creador_id);
      CREATE INDEX IF NOT EXISTS idx_apartados_fecha_inicio
        ON apartados(fecha_inicio);

      CREATE TABLE IF NOT EXISTS apartado_reservas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        apartado_id INTEGER NOT NULL
          REFERENCES apartados(id) ON DELETE RESTRICT,
        orden_detalle_id INTEGER NOT NULL
          REFERENCES ordenes_detalle(id) ON DELETE RESTRICT,
        producto_id INTEGER NOT NULL
          REFERENCES productos(id) ON DELETE RESTRICT,
        cantidad REAL NOT NULL CHECK(cantidad > 0),
        estado TEXT NOT NULL
          CHECK(estado IN ('RESERVADA', 'ENTREGADA', 'LIBERADA')),
        creado_en TEXT NOT NULL DEFAULT (datetime('now')),
        actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(apartado_id, orden_detalle_id)
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_reservas_apartado_producto
        ON apartado_reservas(apartado_id, producto_id);
      CREATE INDEX IF NOT EXISTS idx_apartado_reservas_producto_estado
        ON apartado_reservas(producto_id, estado);

      CREATE TABLE IF NOT EXISTS apartado_extensiones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        apartado_id INTEGER NOT NULL
          REFERENCES apartados(id) ON DELETE RESTRICT,
        fecha_anterior TEXT NOT NULL,
        fecha_nueva TEXT NOT NULL
          CHECK(fecha_nueva > fecha_anterior),
        motivo TEXT NOT NULL CHECK(trim(motivo) <> ''),
        usuario_id INTEGER NOT NULL
          REFERENCES usuarios(id) ON DELETE RESTRICT,
        fecha_autorizacion TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_extensiones_apartado_fecha
        ON apartado_extensiones(apartado_id, fecha_autorizacion);

      CREATE TABLE IF NOT EXISTS apartado_contactos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        apartado_id INTEGER NOT NULL
          REFERENCES apartados(id) ON DELETE RESTRICT,
        usuario_id INTEGER NOT NULL
          REFERENCES usuarios(id) ON DELETE RESTRICT,
        fecha_contacto TEXT NOT NULL,
        medio TEXT NOT NULL
          CHECK(medio IN ('llamada', 'whatsapp', 'visita', 'otro')),
        resultado TEXT NOT NULL CHECK(trim(resultado) <> ''),
        observaciones TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_contactos_apartado_fecha
        ON apartado_contactos(apartado_id, fecha_contacto);

      CREATE TABLE IF NOT EXISTS apartado_entregas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        apartado_id INTEGER NOT NULL UNIQUE
          REFERENCES apartados(id) ON DELETE RESTRICT,
        fecha_hora TEXT NOT NULL,
        usuario_id INTEGER NOT NULL
          REFERENCES usuarios(id) ON DELETE RESTRICT,
        ubicacion TEXT NOT NULL CHECK(ubicacion = 'TIENDA'),
        creado_en TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS apartado_entrega_detalles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entrega_id INTEGER NOT NULL
          REFERENCES apartado_entregas(id) ON DELETE RESTRICT,
        orden_detalle_id INTEGER NOT NULL
          REFERENCES ordenes_detalle(id) ON DELETE RESTRICT,
        producto_id INTEGER NOT NULL
          REFERENCES productos(id) ON DELETE RESTRICT,
        cantidad REAL NOT NULL CHECK(cantidad > 0),
        UNIQUE(entrega_id, orden_detalle_id)
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_entrega_detalles_entrega
        ON apartado_entrega_detalles(entrega_id);
      CREATE INDEX IF NOT EXISTS idx_apartado_entrega_detalles_producto
        ON apartado_entrega_detalles(producto_id);

      CREATE TABLE IF NOT EXISTS apartado_cancelaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        apartado_id INTEGER NOT NULL UNIQUE
          REFERENCES apartados(id) ON DELETE RESTRICT,
        resultado_contacto_id INTEGER NOT NULL
          REFERENCES apartado_contactos(id) ON DELETE RESTRICT,
        motivo TEXT NOT NULL CHECK(trim(motivo) <> ''),
        monto_abonado INTEGER NOT NULL CHECK(monto_abonado >= 0),
        monto_devuelto INTEGER NOT NULL CHECK(monto_devuelto >= 0),
        monto_retenido INTEGER NOT NULL CHECK(monto_retenido >= 0),
        tipo_resolucion TEXT NOT NULL
          CHECK(tipo_resolucion IN (
            'DEVOLUCION_TOTAL',
            'DEVOLUCION_PARCIAL',
            'SIN_DEVOLUCION'
          )),
        metodo_devolucion TEXT
          CHECK(metodo_devolucion IS NULL OR metodo_devolucion IN (
            'efectivo',
            'cheque',
            'datafono',
            'sinpe_movil',
            'transferencia',
            'sinpe',
            'otro'
          )),
        referencia_devolucion TEXT,
        usuario_id INTEGER NOT NULL
          REFERENCES usuarios(id) ON DELETE RESTRICT,
        fecha_cancelacion TEXT NOT NULL,
        CHECK(monto_abonado = monto_devuelto + monto_retenido),
        CHECK(
          (tipo_resolucion = 'DEVOLUCION_TOTAL'
            AND monto_devuelto = monto_abonado
            AND monto_retenido = 0)
          OR
          (tipo_resolucion = 'DEVOLUCION_PARCIAL'
            AND monto_devuelto > 0
            AND monto_devuelto < monto_abonado)
          OR
          (tipo_resolucion = 'SIN_DEVOLUCION'
            AND monto_devuelto = 0
            AND monto_retenido = monto_abonado)
        ),
        CHECK(
          (tipo_resolucion = 'SIN_DEVOLUCION'
            AND metodo_devolucion IS NULL)
          OR
          (tipo_resolucion <> 'SIN_DEVOLUCION'
            AND metodo_devolucion IS NOT NULL)
        )
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_cancelaciones_fecha
        ON apartado_cancelaciones(fecha_cancelacion);
      CREATE INDEX IF NOT EXISTS idx_apartado_cancelaciones_usuario
        ON apartado_cancelaciones(usuario_id);

      CREATE TABLE IF NOT EXISTS apartado_eventos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        apartado_id INTEGER NOT NULL
          REFERENCES apartados(id) ON DELETE RESTRICT,
        tipo_evento TEXT NOT NULL CHECK(trim(tipo_evento) <> ''),
        estado_anterior TEXT,
        estado_nuevo TEXT,
        usuario_id INTEGER
          REFERENCES usuarios(id) ON DELETE SET NULL,
        fecha_evento TEXT NOT NULL,
        detalle TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_apartado_eventos_apartado_fecha
        ON apartado_eventos(apartado_id, fecha_evento);
      CREATE INDEX IF NOT EXISTS idx_apartado_eventos_tipo_fecha
        ON apartado_eventos(tipo_evento, fecha_evento);
    `);
  });

  migrate();
}

function down() {
  // Reversión destructiva no se ejecuta automáticamente.
  // Los datos nuevos se preservan para evitar pérdida de apartados.
}

module.exports = { up, down };
