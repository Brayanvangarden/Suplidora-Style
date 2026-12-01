const { getDb } = require("../db");
const { procesarVencimientos } = require("./apartadoInventario.repository");

function obtenerDatosShipTo(db, clienteId) {
  if (!clienteId) {
    return {
      ship_to_cliente_id: null,
      ship_to_nombre: null,
      ship_to_empresa: null,
      ship_to_direccion: null,
      ship_to_telefono: null,
      ship_to_correo: null,
    };
  }

  const cliente = db
    .prepare(
      "SELECT id, nombre, empresa, direccion, telefono, correo FROM clientes WHERE id = ?",
    )
    .get(clienteId);
  if (!cliente) throw new Error("No se encontró el cliente de envío");

  return {
    ship_to_cliente_id: cliente.id,
    ship_to_nombre: cliente.nombre,
    ship_to_empresa: cliente.empresa,
    ship_to_direccion: cliente.direccion,
    ship_to_telefono: cliente.telefono,
    ship_to_correo: cliente.correo,
  };
}

function validarDescuento(descuentoPorcentaje, descuentoOrdenPorcentaje) {
  const descuento = Number(descuentoPorcentaje);
  const descuentoOrden = Number(descuentoOrdenPorcentaje);
  if (
    !Number.isFinite(descuento) ||
    descuento < 0 ||
    descuento > 100 ||
    !Number.isFinite(descuentoOrden) ||
    descuentoOrden < 0 ||
    descuentoOrden > 100 ||
    descuentoOrden > descuento
  ) {
    throw new Error("El descuento total no puede superar el 100%.");
  }
}

function validarVendedor(db, vendedorId) {
  const id = Number(vendedorId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("Selecciona un vendedor para la orden.");
  }
  const vendedor = db
    .prepare("SELECT id, rol FROM usuarios WHERE id = ?")
    .get(id);
  if (!vendedor || vendedor.rol !== "vendedor") {
    throw new Error("Selecciona un usuario con rol de vendedor.");
  }
  return vendedor.id;
}

function getAll(filtros = {}) {
  const db = getDb();

  let query = `
    SELECT
      o.*,
      c.nombre AS cliente_nombre,
      c.empresa AS cliente_empresa,
      u.nombre AS usuario_nombre,
      v.nombre AS vendedor_nombre
    FROM ordenes o
    LEFT JOIN clientes c ON o.cliente_id = c.id
    LEFT JOIN usuarios u ON o.usuario_id = u.id
    LEFT JOIN usuarios v ON o.vendedor_id = v.id
    WHERE 1=1
  `;
  const params = [];

  if (filtros.cliente_id) {
    query += " AND o.cliente_id = ?";
    params.push(filtros.cliente_id);
  }
  if (filtros.estado) {
    query += " AND o.estado = ?";
    params.push(filtros.estado);
  }
  if (filtros.estado_pago) {
    query += " AND o.estado_pago = ?";
    params.push(filtros.estado_pago);
  }
  if (filtros.fecha_desde) {
    query += " AND DATE(o.fecha_creacion) >= ?";
    params.push(filtros.fecha_desde);
  }
  if (filtros.fecha_hasta) {
    query += " AND DATE(o.fecha_creacion) <= ?";
    params.push(filtros.fecha_hasta);
  }

  query += " ORDER BY o.fecha_creacion DESC";
  return db.prepare(query).all(...params);
}

function getById(id) {
  const db = getDb();
  const orden = db
    .prepare(
      `
      SELECT
        o.*,
        c.nombre AS cliente_nombre,
        c.empresa AS cliente_empresa,
        c.telefono AS cliente_telefono,
        c.correo AS cliente_correo,
        c.direccion AS cliente_direccion,
        u.nombre AS usuario_nombre,
        v.nombre AS vendedor_nombre
      FROM ordenes o
      LEFT JOIN clientes c ON o.cliente_id = c.id
      LEFT JOIN usuarios u ON o.usuario_id = u.id
      LEFT JOIN usuarios v ON o.vendedor_id = v.id
      WHERE o.id = ?
    `,
    )
    .get(id);

  if (!orden) return null;

  const detalle = db
    .prepare(
      `
      SELECT
        d.*, 
        p.nombre AS producto_nombre,
        p.sku AS producto_sku,
        p.cantidad AS producto_stock
      FROM ordenes_detalle d
      LEFT JOIN productos p ON d.producto_id = p.id
      WHERE d.orden_id = ?
    `,
    )
    .all(id);

  return { ...orden, detalle };
}

function registrarSalidaOrden(
  db,
  productoId,
  cantidad,
  ordenId,
  usuarioId = null,
) {
  db.prepare(
    `
    INSERT INTO movimientos_inventario
      (producto_id, tipo, cantidad, observaciones, usuario_id)
    VALUES
      (@producto_id, 'salida', @cantidad, @observaciones, @usuario_id)
  `,
  ).run({
    producto_id: productoId,
    cantidad,
    observaciones: `Venta - Orden #${ordenId}`,
    usuario_id: usuarioId,
  });
}

function create(data) {
  const db = getDb();

  const transaction = db.transaction((data) => {
    procesarVencimientos(db);
    const {
      detalle = [],
      descuento_porcentaje = 0,
      descuento_orden_porcentaje = 0,
      ship_to_cliente_id,
      ...ordenData
    } = data;
    validarDescuento(descuento_porcentaje, descuento_orden_porcentaje);
    const vendedor_id = validarVendedor(db, ordenData.vendedor_id);
    const shipTo = obtenerDatosShipTo(db, ship_to_cliente_id);

    const subtotal = detalle.reduce((sum, item) => sum + item.subtotal, 0);
    const descuentoMonto = subtotal * (Number(descuento_porcentaje) / 100);
    const total = subtotal - descuentoMonto;

    const result = db
      .prepare(
        `
      INSERT INTO ordenes
        (cliente_id, ship_to_cliente_id, ship_to_nombre, ship_to_empresa,
         ship_to_direccion, ship_to_telefono, ship_to_correo, fecha_entrega,
         estado, estado_pago, total, descuento_orden_porcentaje, notas, usuario_id,
         vendedor_id, tipo_operacion)
      VALUES
        (@cliente_id, @ship_to_cliente_id, @ship_to_nombre, @ship_to_empresa,
         @ship_to_direccion, @ship_to_telefono, @ship_to_correo, @fecha_entrega,
         @estado, @estado_pago, @total, @descuento_orden_porcentaje, @notas, @usuario_id,
         @vendedor_id, 'venta')
    `,
      )
      .run({
        ...ordenData,
        ...shipTo,
        total,
        descuento_orden_porcentaje: Number(descuento_orden_porcentaje),
        vendedor_id,
        estado: "pendiente",
        estado_pago: "pendiente",
      });

    const orden_id = result.lastInsertRowid;

    const insertDetalle = db.prepare(`
      INSERT INTO ordenes_detalle
        (orden_id, producto_id, cantidad, precio_unitario, subtotal)
      VALUES
        (@orden_id, @producto_id, @cantidad, @precio_unitario, @subtotal)
    `);

    const descontarStock = db.prepare(`
      UPDATE productos
      SET cantidad    = cantidad - @cantidad,
          actualizado = datetime('now')
      WHERE id = @producto_id
        AND cantidad - cantidad_reservada >= @cantidad
    `);

    for (const item of detalle) {
      const prod = db
        .prepare("SELECT id, nombre, cantidad, cantidad_reservada FROM productos WHERE id = ?")
        .get(item.producto_id);

      if (!prod) {
        throw new Error("Producto no encontrado.");
      }
      const disponible = Number(prod.cantidad) - Number(prod.cantidad_reservada);
      if (disponible < item.cantidad) {
        throw new Error(
          `Stock insuficiente para ${prod.nombre}. Disponible: ${Math.max(0, disponible)}`,
        );
      }

      insertDetalle.run({ ...item, orden_id });
      const resultStock = descontarStock.run(item);
      if (resultStock.changes !== 1) {
        throw new Error(
          `Stock insuficiente para ${prod.nombre}. El inventario cambió durante la operación.`,
        );
      }
      registrarSalidaOrden(
        db,
        item.producto_id,
        item.cantidad,
        orden_id,
        ordenData.usuario_id ?? null,
      );
    }

    db.prepare(
      `
      UPDATE clientes
      SET balance_pendiente = balance_pendiente + ?,
          actualizado = datetime('now')
      WHERE id = ?
    `,
    ).run(total, ordenData.cliente_id);

    return getById(orden_id);
  });

  return transaction.immediate(data);
}

function updateEstadoPago(id, estado_pago) {
  const db = getDb();
  db.prepare(`UPDATE ordenes SET estado_pago = ? WHERE id = ?`).run(
    estado_pago,
    id,
  );
  return getById(id);
}

function getResumen() {
  const db = getDb();
  return db
    .prepare(
      `
      SELECT
        COUNT(*) AS total_ordenes,
        SUM(total) AS monto_total,
        SUM(CASE WHEN estado = 'pendiente' THEN 1 ELSE 0 END) AS pendientes,
        SUM(CASE WHEN estado = 'en_proceso' THEN 1 ELSE 0 END) AS en_proceso,
        SUM(CASE WHEN estado = 'completada' THEN 1 ELSE 0 END) AS completadas,
        SUM(CASE WHEN estado = 'procesada' THEN 1 ELSE 0 END) AS procesadas
      FROM ordenes
    `,
    )
    .get();
}

function update(id, data) {
  const db = getDb();

  const transaction = db.transaction((id, data) => {
    procesarVencimientos(db);
    const existingOrder = getById(id);
    if (!existingOrder) {
      throw new Error("Orden no encontrada");
    }

    const {
      detalle = [],
      descuento_porcentaje = 0,
      descuento_orden_porcentaje,
      ship_to_cliente_id,
      ...ordenData
    } = data;
    const descuentoOrden = Number(
      descuento_orden_porcentaje ?? existingOrder.descuento_orden_porcentaje ?? 0,
    );
    validarDescuento(descuento_porcentaje, descuentoOrden);
    const vendedor_id = validarVendedor(
      db,
      ordenData.vendedor_id ?? existingOrder.vendedor_id,
    );
    const facturaExistente = db
      .prepare("SELECT id FROM facturas WHERE orden_id = ?")
      .get(id);
    if (
      facturaExistente &&
      Number(existingOrder.vendedor_id) !== Number(vendedor_id)
    ) {
      throw new Error("No se puede cambiar el vendedor de una orden facturada.");
    }
    const shipTo = obtenerDatosShipTo(db, ship_to_cliente_id);
    const subtotal = detalle.reduce((sum, item) => sum + item.subtotal, 0);
    const descuentoMonto = subtotal * (Number(descuento_porcentaje) / 100);
    const total = subtotal - descuentoMonto;

    const restoreStock = db.prepare(`
      UPDATE productos
      SET cantidad = cantidad + @cantidad,
          actualizado = datetime('now')
      WHERE id = @producto_id
    `);

    for (const item of existingOrder.detalle) {
      restoreStock.run(item);
    }

    db.prepare(`DELETE FROM ordenes_detalle WHERE orden_id = ?`).run(id);

    const insertDetalle = db.prepare(`
      INSERT INTO ordenes_detalle
        (orden_id, producto_id, cantidad, precio_unitario, subtotal)
      VALUES
        (@orden_id, @producto_id, @cantidad, @precio_unitario, @subtotal)
    `);

    const descontarStock = db.prepare(`
      UPDATE productos
      SET cantidad    = cantidad - @cantidad,
          actualizado = datetime('now')
      WHERE id = @producto_id
        AND cantidad - cantidad_reservada >= @cantidad
    `);

    for (const item of detalle) {
      const prod = db
        .prepare("SELECT id, nombre, cantidad, cantidad_reservada FROM productos WHERE id = ?")
        .get(item.producto_id);

      if (!prod) {
        throw new Error("Producto no encontrado.");
      }
      const disponible = Number(prod.cantidad) - Number(prod.cantidad_reservada);
      if (disponible < item.cantidad) {
        throw new Error(
          `Stock insuficiente para ${prod.nombre}. Disponible: ${Math.max(0, disponible)}`,
        );
      }

      insertDetalle.run({ ...item, orden_id: id });
      const resultStock = descontarStock.run(item);
      if (resultStock.changes !== 1) {
        throw new Error(
          `Stock insuficiente para ${prod.nombre}. El inventario cambió durante la operación.`,
        );
      }
      registrarSalidaOrden(
        db,
        item.producto_id,
        item.cantidad,
        id,
        ordenData.usuario_id ?? existingOrder.usuario_id ?? null,
      );
    }

    const clienteId = ordenData.cliente_id ?? existingOrder.cliente_id;
    const usuarioId = ordenData.usuario_id ?? existingOrder.usuario_id;

    db.prepare(
      `
      UPDATE ordenes
      SET cliente_id = @cliente_id,
          ship_to_cliente_id = @ship_to_cliente_id,
          ship_to_nombre = @ship_to_nombre,
          ship_to_empresa = @ship_to_empresa,
          ship_to_direccion = @ship_to_direccion,
          ship_to_telefono = @ship_to_telefono,
          ship_to_correo = @ship_to_correo,
          fecha_entrega = @fecha_entrega,
          descuento_orden_porcentaje = @descuento_orden_porcentaje,
          notas = @notas,
          total = @total,
          usuario_id = @usuario_id,
          vendedor_id = @vendedor_id
      WHERE id = @id
    `,
    ).run({
      ...ordenData,
      ...shipTo,
      cliente_id: clienteId,
      fecha_entrega: ordenData.fecha_entrega || null,
      descuento_orden_porcentaje: descuentoOrden,
      notas: ordenData.notas || null,
      total,
      usuario_id: usuarioId,
      vendedor_id,
      id,
    });

    if (existingOrder.cliente_id === clienteId) {
      const diff = total - existingOrder.total;
      db.prepare(
        `
        UPDATE clientes
        SET balance_pendiente = balance_pendiente + ?,
            actualizado = datetime('now')
        WHERE id = ?
      `,
      ).run(diff, clienteId);
    } else {
      db.prepare(
        `
        UPDATE clientes
        SET balance_pendiente = balance_pendiente - ?,
            actualizado = datetime('now')
        WHERE id = ?
      `,
      ).run(existingOrder.total, existingOrder.cliente_id);

      db.prepare(
        `
        UPDATE clientes
        SET balance_pendiente = balance_pendiente + ?,
            actualizado = datetime('now')
        WHERE id = ?
      `,
      ).run(total, clienteId);
    }

    return getById(id);
  });

  return transaction.immediate(id, data);
}

module.exports = {
  getAll,
  getById,
  create,
  update,
  updateEstadoPago,
  getResumen,
};
