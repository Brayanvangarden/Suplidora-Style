const { getDb } = require("../db");
const tiendaRepository = require("./tienda.repository");

function registrarComision(db, ordenId, facturaId) {
  const comisionExistente = db
    .prepare("SELECT id FROM comisiones WHERE orden_id = ?")
    .get(ordenId);
  if (comisionExistente) return;

  const orden = db
    .prepare("SELECT vendedor_id FROM ordenes WHERE id = ?")
    .get(ordenId);
  if (!orden?.vendedor_id) return;
  const factura = db
    .prepare("SELECT total FROM facturas WHERE id = ? AND orden_id = ?")
    .get(facturaId, ordenId);
  if (!factura) {
    throw new Error("No se encontró la factura para calcular comisión");
  }

  const vendedor = db
    .prepare("SELECT comision_porcentaje FROM usuarios WHERE id = ?")
    .get(orden.vendedor_id);
  if (!vendedor) {
    throw new Error("No se encontró el vendedor asignado a la orden");
  }

  const base = Number(factura.total);
  const porcentaje = Number(vendedor.comision_porcentaje);
  const monto =
    Math.round(((base * porcentaje) / 100 + Number.EPSILON) * 100) / 100;
  db.prepare(`
    INSERT INTO comisiones
      (orden_id, factura_id, vendedor_id, base, porcentaje, monto)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(ordenId, facturaId, orden.vendedor_id, base, porcentaje, monto);
}

function crearParaPago(pagoId, ordenId) {
  const db = getDb();
  const existente = db
    .prepare("SELECT id FROM facturas WHERE orden_id = ?")
    .get(ordenId);
  if (existente) {
    registrarComision(db, ordenId, existente.id);
    db.prepare("UPDATE ordenes SET estado = 'procesada' WHERE id = ?").run(
      ordenId,
    );
    return existente;
  }

  const orden = db
    .prepare(
      `
    SELECT o.*, c.nombre, c.empresa, c.correo, c.telefono, c.direccion
    FROM ordenes o
    JOIN clientes c ON c.id = o.cliente_id
    WHERE o.id = ?
  `,
    )
    .get(ordenId);
  if (!orden)
    throw new Error("No se encontró la orden para generar la factura");

  const pago = db
    .prepare("SELECT metodo_pago FROM pagos WHERE id = ?")
    .get(pagoId);
  const detalle = db
    .prepare(
      `
    SELECT d.*, p.sku AS codigo_producto, p.nombre AS producto_nombre
    FROM ordenes_detalle d
    LEFT JOIN productos p ON p.id = d.producto_id
    WHERE d.orden_id = ?
      AND (? <> 'apartado' OR d.apartado_activo = 1)
  `,
    )
    .all(ordenId, orden.tipo_operacion);
  const subtotal = detalle.reduce(
    (sum, item) => sum + Number(item.subtotal),
    0,
  );
  const totalPagado = db
    .prepare(
      "SELECT COALESCE(SUM(monto), 0) AS total FROM pagos WHERE orden_id = ?",
    )
    .get(ordenId).total;
  const siguienteNumero = db
    .prepare("SELECT COALESCE(MAX(id), 0) + 1 AS siguiente FROM facturas")
    .get().siguiente;
  const numero = `FAC-${new Date().getFullYear()}-${String(siguienteNumero).padStart(6, "0")}`;
  const nombreCliente = orden.nombre || orden.empresa || "Cliente";
  const tienda = tiendaRepository.get();

  const result = db
    .prepare(
      `
    INSERT INTO facturas (
      numero_factura, orden_id, pago_id, cliente_id, ship_to_cliente_id,
      ship_to_nombre, ship_to_empresa, ship_to_direccion, ship_to_telefono,
      ship_to_correo, empresa_nombre,
      empresa_nombre_comercial, empresa_identificacion, empresa_direccion,
      empresa_telefono, empresa_correo, cliente_nombre, cliente_identificacion,
      cliente_correo, cliente_telefono, cliente_direccion, orden_fecha,
      metodo_pago, estado_pago, subtotal, descuentos, total, monto_pagado,
      saldo, notas
    ) VALUES (
      @numero, @orden_id, @pago_id, @cliente_id, @ship_to_cliente_id,
      @ship_to_nombre, @ship_to_empresa, @ship_to_direccion, @ship_to_telefono,
      @ship_to_correo, @empresa_nombre,
      @empresa_comercial, @empresa_identificacion, @empresa_direccion,
      @empresa_telefono, @empresa_correo, @cliente_nombre, @cliente_identificacion,
      @cliente_correo, @cliente_telefono, @cliente_direccion, @orden_fecha,
      @metodo_pago, 'pagado', @subtotal, @descuentos, @total, @monto_pagado,
      0, @notas
    )
  `,
    )
    .run({
      numero,
      orden_id: ordenId,
      pago_id: pagoId,
      cliente_id: orden.cliente_id,
      ship_to_cliente_id: orden.ship_to_cliente_id,
      ship_to_nombre: orden.ship_to_nombre,
      ship_to_empresa: orden.ship_to_empresa,
      ship_to_direccion: orden.ship_to_direccion,
      ship_to_telefono: orden.ship_to_telefono,
      ship_to_correo: orden.ship_to_correo,
      empresa_nombre: tienda.nombre_comercial,
      empresa_comercial: tienda.nombre_comercial,
      empresa_identificacion: `${tienda.tipo_identificacion}: ${tienda.numero_identificacion}`,
      empresa_direccion: [
        tienda.direccion,
        tienda.ubicacion_referencia,
        tienda.distrito,
        tienda.canton,
        tienda.provincia,
        tienda.pais,
      ].filter(Boolean).join(", "),
      empresa_telefono: tienda.telefono,
      empresa_correo: tienda.correo,
      cliente_nombre: nombreCliente,
      cliente_identificacion: orden.empresa,
      cliente_correo: orden.correo,
      cliente_telefono: orden.telefono,
      cliente_direccion: orden.direccion,
      orden_fecha: orden.fecha_creacion,
      metodo_pago: pago.metodo_pago,
      subtotal,
      descuentos: Math.max(0, subtotal - Number(orden.total)),
      total: Number(orden.total),
      monto_pagado: Number(totalPagado),
      notas: orden.notas,
    });

  const insertarDetalle = db.prepare(`
    INSERT INTO facturas_detalle
      (factura_id, producto_id, codigo_producto, descripcion, cantidad, precio_unitario, descuento, subtotal)
    VALUES (@factura_id, @producto_id, @codigo_producto, @descripcion, @cantidad, @precio_unitario, @descuento, @subtotal)
  `);
  for (const item of detalle) {
    insertarDetalle.run({
      factura_id: result.lastInsertRowid,
      producto_id: item.producto_id,
      codigo_producto: item.codigo_producto,
      descripcion: item.producto_nombre || "Producto",
      cantidad: item.cantidad,
      precio_unitario: item.precio_unitario,
      descuento: orden.tipo_operacion === "apartado"
        ? Number(item.descuento_porcentaje || 0)
        : 0,
      subtotal: item.subtotal,
    });
  }
  registrarComision(db, ordenId, result.lastInsertRowid);
  db.prepare("UPDATE ordenes SET estado = 'procesada' WHERE id = ?").run(
    ordenId,
  );
  return { id: result.lastInsertRowid };
}

function getById(id) {
  const db = getDb();
  const factura = db.prepare(
    `SELECT f.*, o.tipo_operacion, ap.numero_apartado
     FROM facturas f
     JOIN ordenes o ON o.id = f.orden_id
     LEFT JOIN apartados ap ON ap.orden_id = o.id
     WHERE f.id = ?`,
  ).get(id);
  if (!factura) return null;
  const tienda = tiendaRepository.get();
  return {
    ...factura,
    empresa_nombre: tienda.nombre_comercial,
    empresa_nombre_comercial: tienda.nombre_comercial,
    empresa_identificacion: `${tienda.tipo_identificacion}: ${tienda.numero_identificacion}`,
    empresa_direccion: [
      tienda.direccion,
      tienda.ubicacion_referencia,
      tienda.distrito,
      tienda.canton,
      tienda.provincia,
      tienda.pais,
    ].filter(Boolean).join(", "),
    empresa_telefono: tienda.telefono,
    empresa_correo: tienda.correo,
    detalle: db
      .prepare(
        `
        SELECT d.*, COALESCE(p.sku, d.codigo_producto) AS codigo_producto,
               p.nombre AS producto_nombre
        FROM facturas_detalle d
        LEFT JOIN productos p ON p.id = d.producto_id
        WHERE d.factura_id = ?
        ORDER BY d.id
      `,
      )
      .all(id),
    abonos_apartado: factura.numero_apartado
      ? db.prepare(`
          SELECT r.numero_comprobante, r.fecha_registro, r.monto,
                 r.metodo_pago, r.estado
          FROM apartado_factura_abonos fa
          JOIN apartado_abono_registros r ON r.id = fa.abono_registro_id
          WHERE fa.factura_id = ?
          ORDER BY r.fecha_registro, r.id
        `).all(id)
      : [],
  };
}

function getByPagoId(pagoId) {
  const factura = getDb()
    .prepare("SELECT id FROM facturas WHERE pago_id = ?")
    .get(pagoId);
  return factura ? getById(factura.id) : null;
}

function getAbonosApartados(filtros = {}) {
  const db = getDb();
  let query = `
    SELECT r.*, ap.numero_apartado, c.nombre AS cliente_nombre,
           c.empresa AS cliente_empresa, u.nombre AS usuario_nombre
    FROM apartado_abono_registros r
    JOIN apartados ap ON ap.id = r.apartado_id
    JOIN clientes c ON c.id = r.cliente_id
    JOIN usuarios u ON u.id = r.usuario_id
    WHERE 1 = 1
  `;
  const params = [];
  if (filtros.busqueda) {
    query += " AND (r.numero_comprobante LIKE ? OR ap.numero_apartado LIKE ? OR c.nombre LIKE ? OR c.empresa LIKE ?)";
    const term = `%${String(filtros.busqueda).trim()}%`;
    params.push(term, term, term, term);
  }
  if (filtros.fecha_desde) { query += " AND DATE(r.fecha_registro) >= ?"; params.push(filtros.fecha_desde); }
  if (filtros.fecha_hasta) { query += " AND DATE(r.fecha_registro) <= ?"; params.push(filtros.fecha_hasta); }
  return db.prepare(`${query} ORDER BY r.fecha_registro DESC, r.id DESC`).all(...params);
}

function getHistorial(filtros = {}) {
  const db = getDb();
  let query = `
    SELECT
      o.id AS orden_id,
      o.fecha_creacion,
      o.fecha_entrega,
      o.estado AS estado_orden,
      o.total,
      o.tipo_operacion,
      c.id AS cliente_id,
      c.nombre AS cliente_nombre,
      c.empresa AS cliente_empresa,
      COALESCE(p.total_pagado, 0) AS monto_pagado,
      MAX(0, o.total - COALESCE(p.total_pagado, 0)) AS saldo,
      CASE
        WHEN o.estado IN ('completada', 'procesada') THEN 'finalizado'
        ELSE 'pendiente'
      END AS estado_orden_label,
      CASE
        WHEN COALESCE(p.total_pagado, 0) >= o.total - 0.005 THEN 'pagado'
        ELSE 'pendiente'
      END AS estado_pago,
      CASE
        WHEN o.tipo_operacion = 'apartado' AND f.id IS NOT NULL THEN 'pendiente_facturacion_electronica'
        WHEN o.tipo_operacion = 'apartado' AND COALESCE(p.total_pagado, 0) >= o.total - 0.005 THEN 'pendiente_facturacion'
        WHEN f.id IS NOT NULL THEN 'documento_local'
        WHEN COALESCE(p.total_pagado, 0) >= o.total - 0.005 THEN 'pendiente_facturacion'
        ELSE 'pendiente_pago'
      END AS estado_facturacion,
      f.id AS factura_id,
      f.numero_factura
      ,ap.numero_apartado
    FROM ordenes o
    LEFT JOIN clientes c ON c.id = o.cliente_id
    LEFT JOIN (
      SELECT orden_id, SUM(monto) AS total_pagado
      FROM pagos
      GROUP BY orden_id
    ) p ON p.orden_id = o.id
    LEFT JOIN facturas f ON f.orden_id = o.id
    LEFT JOIN apartados ap ON ap.orden_id = o.id
    WHERE 1 = 1
  `;
  const params = [];

  if (filtros.fecha_desde) {
    query += " AND DATE(o.fecha_creacion) >= ?";
    params.push(filtros.fecha_desde);
  }
  if (filtros.fecha_hasta) {
    query += " AND DATE(o.fecha_creacion) <= ?";
    params.push(filtros.fecha_hasta);
  }
  if (filtros.estado_pago === "pagado") {
    query += " AND COALESCE(p.total_pagado, 0) >= o.total - 0.005";
  } else if (filtros.estado_pago === "pendiente") {
    query += " AND COALESCE(p.total_pagado, 0) < o.total - 0.005";
  }

  query += " ORDER BY o.fecha_creacion DESC";
  return db.prepare(query).all(...params);
}

module.exports = { crearParaPago, getById, getByPagoId, getHistorial, getAbonosApartados };
