const { getDb } = require("../db");
const facturasRepository = require("./facturas.repository");
const tiendaRepository = require("./tienda.repository");
const { recalcularBalancePendiente } = require("./clientes.repository");

function getAll(filtros = {}) {
  let query = `
    SELECT
      p.*,
      c.nombre  AS cliente_nombre,
      c.empresa AS cliente_empresa,
      u.nombre  AS usuario_nombre,
      v.nombre  AS vendedor_nombre
    FROM pagos p
    LEFT JOIN clientes c ON p.cliente_id = c.id
    LEFT JOIN usuarios u ON p.usuario_id = u.id
    LEFT JOIN ordenes o ON p.orden_id = o.id
    LEFT JOIN usuarios v ON o.vendedor_id = v.id
    WHERE 1=1
  `;
  const params = [];

  if (filtros.cliente_id) {
    query += " AND p.cliente_id = ?";
    params.push(filtros.cliente_id);
  }
  if (filtros.orden_id) {
    query += " AND p.orden_id = ?";
    params.push(filtros.orden_id);
  }
  if (filtros.fecha_desde) {
    query += " AND DATE(p.fecha_pago) >= ?";
    params.push(filtros.fecha_desde);
  }
  if (filtros.fecha_hasta) {
    query += " AND DATE(p.fecha_pago) <= ?";
    params.push(filtros.fecha_hasta);
  }

  query += " ORDER BY p.fecha_pago DESC";
  return getDb()
    .prepare(query)
    .all(...params);
}

function getById(id) {
  return getDb()
    .prepare(
      `
      SELECT p.*, c.nombre AS cliente_nombre, v.nombre AS vendedor_nombre
      FROM pagos p
      LEFT JOIN clientes c ON p.cliente_id = c.id
      LEFT JOIN ordenes o ON p.orden_id = o.id
      LEFT JOIN usuarios v ON o.vendedor_id = v.id
      WHERE p.id = ?
    `,
    )
    .get(id);
}

function create(data) {
  const db = getDb();

  const transaction = db.transaction((data) => {
    if (!data.orden_id) {
      throw new Error("Todo pago debe estar ligado a una orden");
    }

    const metodosAceptados = tiendaRepository.get();
    const metodosConfigurados = {
      efectivo: Boolean(metodosAceptados.acepta_efectivo),
      sinpe_movil: Boolean(metodosAceptados.acepta_sinpe),
      sinpe: Boolean(metodosAceptados.acepta_sinpe),
      datafono: Boolean(metodosAceptados.acepta_tarjeta),
    };
    if (
      !Object.prototype.hasOwnProperty.call(
        metodosConfigurados,
        data.metodo_pago,
      ) ||
      !metodosConfigurados[data.metodo_pago]
    ) {
      throw new Error("El método de pago no está habilitado en la configuración de la tienda.");
    }

    const monto = Number(data.monto);
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new Error("El monto del pago debe ser mayor que cero");
    }

    const orden = db
      .prepare("SELECT id, cliente_id, total, tipo_operacion FROM ordenes WHERE id = ?")
      .get(data.orden_id);

    if (!orden) {
      throw new Error("La orden no existe");
    }
    if (orden.tipo_operacion === "apartado") {
      throw new Error("Los apartados deben abonarse desde el módulo de Apartados.");
    }
    if (Number(orden.cliente_id) !== Number(data.cliente_id)) {
      throw new Error("La orden no pertenece al cliente seleccionado");
    }

    const totalPagadoAnterior = db
      .prepare(
        "SELECT COALESCE(SUM(monto), 0) AS total FROM pagos WHERE orden_id = ?",
      )
      .get(data.orden_id).total;
    const saldoPendiente = Number(orden.total) - Number(totalPagadoAnterior);

    if (monto > saldoPendiente + 0.005) {
      throw new Error(
        `El monto no puede ser mayor al saldo pendiente de la orden (${saldoPendiente})`,
      );
    }

    // Registrar cada pago como un movimiento independiente del historial.
    const result = db
      .prepare(
        `
      INSERT INTO pagos
          (cliente_id, orden_id, monto, tipo_pago, metodo_pago, notas, usuario_id)
      VALUES
          (@cliente_id, @orden_id, @monto, @tipo_pago, @metodo_pago, @notas, @usuario_id)
    `,
      )
      .run(data);

    recalcularBalancePendiente(data.cliente_id, db);

    const totalPagado = Number(totalPagadoAnterior) + monto;
    const estado_pago =
      totalPagado >= Number(orden.total) - 0.005 ? "pagado" : "parcial";

    db.prepare("UPDATE ordenes SET estado_pago = ? WHERE id = ?").run(
      estado_pago,
      data.orden_id,
    );

    if (estado_pago === "pagado") {
      facturasRepository.crearParaPago(result.lastInsertRowid, data.orden_id);
    }

    return getById(result.lastInsertRowid);
  });

  return transaction(data);
}

function getHistorialCliente(cliente_id) {
  return getDb()
    .prepare(
      `
      SELECT p.*, o.total AS orden_total
      FROM pagos p
      LEFT JOIN ordenes o ON p.orden_id = o.id
      WHERE p.cliente_id = ?
      ORDER BY p.fecha_pago DESC
    `,
    )
    .all(cliente_id);
}

function getResumen() {
  return getDb()
    .prepare(
      `
      SELECT
        COUNT(*)          AS total_pagos,
        SUM(monto)        AS total_recaudado,
        SUM(CASE WHEN metodo_pago = 'efectivo' THEN monto ELSE 0 END) AS efectivo,
        SUM(CASE WHEN metodo_pago = 'cheque'   THEN monto ELSE 0 END) AS cheque,
        SUM(CASE WHEN metodo_pago = 'datafono' THEN monto ELSE 0 END) AS datafono,
        SUM(
          CASE WHEN metodo_pago IN ('sinpe_movil', 'sinpe', 'zelle')
            THEN monto ELSE 0
          END
        ) AS sinpe_movil
      FROM pagos
    `,
    )
    .get();
}

module.exports = { getAll, getById, create, getHistorialCliente, getResumen };
