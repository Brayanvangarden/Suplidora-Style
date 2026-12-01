const { getDb } = require("../db");
const {
  getSessionUser,
  clearSessionUser,
} = require("../../shared/authSession");
const {
  recalcularBalancePendiente,
} = require("./clientes.repository");
const facturasRepository = require("./facturas.repository");
const apartadoInventario = require("./apartadoInventario.repository");
const validator = require("../../shared/validators/apartado.validator");
const {
  addThreeCalendarMonths,
  getCostaRicaDateString,
  getCostaRicaDateTimeString,
  isFechaVencida,
  parseIsoDate,
} = require("../../shared/apartadoCalendar");

function roundHalfUp(value) {
  return Math.floor(Number(value) + 0.5);
}

function toIntegerCRC(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error("El importe debe ser un número válido.");
  }
  if (!Number.isInteger(number)) {
    throw new Error("Los importes deben expresarse en colones enteros.");
  }
  return number;
}

function obtenerUsuarioActual(db) {
  const session = getSessionUser();
  if (!session) {
    throw new Error("No hay una sesión autenticada.");
  }

  const user = db
    .prepare(
      `
      SELECT id, nombre, usuario, rol, estado,
             permite_crear_apartado, permite_abono_apartado,
             permite_entrega_apartado, permite_contacto_apartado
      FROM usuarios
      WHERE id = ?
    `,
    )
    .get(session.id);

  if (!user || user.estado !== "activo") {
    clearSessionUser();
    throw new Error("La sesión no corresponde a un usuario activo.");
  }

  return user;
}

function validarPermiso(db, permiso) {
  const user = obtenerUsuarioActual(db);
  if (user.rol === "admin") return user;

  if (permiso !== "permite_crear_apartado" &&
      permiso !== "permite_abono_apartado" &&
      permiso !== "permite_entrega_apartado" &&
      permiso !== "permite_contacto_apartado") {
    throw new Error("Permiso de apartado desconocido.");
  }

  if (Number(user[permiso]) !== 1) {
    throw new Error("El usuario no tiene autorización para esta operación.");
  }
  return user;
}

function calcularLinea(item) {
  const cantidad = Number(item.cantidad);
  const precio = Number(item.precio_unitario);
  const descuento = Number(item.descuento_porcentaje);

  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    throw new Error("La cantidad debe ser mayor que cero.");
  }
  if (!Number.isFinite(precio) || precio < 0) {
    throw new Error("El precio unitario debe ser un nÃºmero vÃ¡lido no negativo.");
  }
  if (!Number.isFinite(descuento) || descuento < 0 || descuento > 100) {
    throw new Error("El descuento de línea debe estar entre 0 y 100.");
  }

  const bruto = roundHalfUp(cantidad * precio);
  const descuentoMonto = roundHalfUp((bruto * descuento) / 100);
  return {
    cantidad,
    precio,
    descuento,
    bruto,
    descuentoMonto,
    subtotal: Math.max(0, bruto - descuentoMonto),
  };
}

function calcularTotales(detalle, descuentoOrdenPorcentaje) {
  const lineas = detalle.map(calcularLinea);
  const subtotal = lineas.reduce((sum, linea) => sum + linea.subtotal, 0);
  const descuentoOrden = roundHalfUp(
    (subtotal * Number(descuentoOrdenPorcentaje)) / 100,
  );
  return {
    lineas,
    subtotal,
    descuentoOrden,
    total: Math.max(0, subtotal - descuentoOrden),
  };
}

function registrarEvento(db, apartadoId, tipo, usuarioId, detalle, anterior, nuevo) {
  db.prepare(
    `
    INSERT INTO apartado_eventos(
      apartado_id, tipo_evento, estado_anterior, estado_nuevo,
      usuario_id, fecha_evento, detalle
    ) VALUES(?, ?, ?, ?, ?, datetime('now'), ?)
  `,
  ).run(
    apartadoId,
    tipo,
    anterior ?? null,
    nuevo ?? null,
    usuarioId,
    detalle,
  );
}

function generarNumeroApartado(db) {
  const hoy = getCostaRicaDateString();
  const anio = Number(hoy.slice(0, 4));

  db.prepare(
    `
    INSERT INTO apartado_secuencias(anio, ultimo_secuencia)
    VALUES(?, 0)
    ON CONFLICT(anio) DO NOTHING
  `,
  ).run(anio);

  db.prepare(
    "UPDATE apartado_secuencias SET ultimo_secuencia = ultimo_secuencia + 1 WHERE anio = ?",
  ).run(anio);

  const secuencia = db
    .prepare("SELECT ultimo_secuencia FROM apartado_secuencias WHERE anio = ?")
    .get(anio).ultimo_secuencia;

  return `AP-${anio}-${String(secuencia).padStart(5, "0")}`;
}

function validarFechaInicio(fechaInicio) {
  if (!fechaInicio) return getCostaRicaDateString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaInicio)) {
    throw new Error("La fecha de inicio debe tener formato YYYY-MM-DD.");
  }
  return fechaInicio;
}

function validarCliente(db, clienteId) {
  const cliente = db
    .prepare(
      "SELECT id, nombre, empresa FROM clientes WHERE id = ? AND estado = 'activo'",
    )
    .get(clienteId);
  if (!cliente) throw new Error("Cliente no encontrado o inactivo.");
  return cliente;
}

function agruparCantidades(detalle) {
  const totales = new Map();
  for (const item of detalle) {
    const key = Number(item.producto_id);
    totales.set(key, (totales.get(key) ?? 0) + Number(item.cantidad));
  }
  return totales;
}

function crear(data) {
  const db = getDb();
  const validation = validator.crear(data);
  if (!validation.ok) throw new Error(validation.message);

  const payload = validation.data;
  const user = validarPermiso(db, "permite_crear_apartado");

  return db.transaction(() => {
    apartadoInventario.procesarVencimientos(db);
    const cliente = validarCliente(db, payload.cliente_id);
    const fechaInicio = validarFechaInicio(payload.fecha_inicio);
    const vencimientoBase = addThreeCalendarMonths(fechaInicio);
    let fechaVencimiento = vencimientoBase;
    if (payload.tipo_plazo === "otro") {
      if (user.rol !== "admin") {
        throw new Error("Solo un administrador puede autorizar un plazo especial.");
      }
      const motivo = String(payload.motivo_plazo ?? "").trim();
      if (!motivo) throw new Error("El motivo del plazo especial es obligatorio.");
      try { parseIsoDate(payload.fecha_vencimiento); }
      catch { throw new Error("La fecha especial debe ser una fecha válida en formato YYYY-MM-DD."); }
      if (payload.fecha_vencimiento <= vencimientoBase) {
        throw new Error("La fecha especial debe ser posterior al plazo estándar de tres meses.");
      }
      fechaVencimiento = payload.fecha_vencimiento;
    }
    const totales = calcularTotales(
      payload.detalle,
      payload.descuento_orden_porcentaje,
    );

    const cantidades = agruparCantidades(payload.detalle);
    for (const [productoId, cantidadSolicitada] of cantidades.entries()) {
      const producto = db
        .prepare(
          "SELECT id, nombre, cantidad, cantidad_reservada, estado FROM productos WHERE id = ?",
        )
        .get(productoId);

      if (!producto || producto.estado !== "activo") {
        throw new Error("Producto no encontrado o inactivo.");
      }

      const disponible =
        Number(producto.cantidad) - Number(producto.cantidad_reservada);
      if (cantidadSolicitada > disponible + 0.000001) {
        throw new Error(
          `Stock insuficiente para ${producto.nombre}. Disponible: ${Math.max(0, disponible)}.`,
        );
      }
    }

    const numero = generarNumeroApartado(db, true);
    const vendedorId = user.rol === "vendedor" ? user.id : null;

    const orden = db.prepare(
      `
      INSERT INTO ordenes(
        cliente_id, fecha_creacion, fecha_entrega, estado, estado_pago,
        total, descuento_orden_porcentaje, notas, usuario_id, vendedor_id,
        tipo_operacion
      ) VALUES(?, ?, NULL, 'pendiente', 'pendiente',
               ?, ?, ?, ?, ?, 'apartado')
    `,
    ).run(
      cliente.id,
      `${fechaInicio} 12:00:00`,
      totales.total,
      payload.descuento_orden_porcentaje,
      payload.notas,
      user.id,
      vendedorId,
    );

    const ordenId = orden.lastInsertRowid;
    const insertDetalle = db.prepare(
      `
      INSERT INTO ordenes_detalle(
        orden_id, producto_id, cantidad, precio_unitario, subtotal,
        descuento_porcentaje, apartado_activo
      ) VALUES(?, ?, ?, ?, ?, ?, 1)
    `,
    );
    const apartado = db.prepare(
      `
      INSERT INTO apartados(
        orden_id, numero_apartado, fecha_inicio, fecha_vencimiento,
        estado, usuario_creador_id
      ) VALUES(?, ?, ?, ?, 'RESERVADO', ?)
    `,
    ).run(
      ordenId,
      numero,
      fechaInicio,
      fechaVencimiento,
      user.id,
    );

    const apartadoId = apartado.lastInsertRowid;

    if (payload.tipo_plazo === "otro") {
      db.prepare(`INSERT INTO apartado_extensiones(
        apartado_id, fecha_anterior, fecha_nueva, motivo, usuario_id
      ) VALUES (?, ?, ?, ?, ?)`).run(
        apartadoId, vencimientoBase, fechaVencimiento,
        String(payload.motivo_plazo).trim(), user.id,
      );
      registrarEvento(
        db, apartadoId, "EXTENSION_AUTORIZADA", user.id,
        `Plazo especial autorizado hasta ${fechaVencimiento}. Motivo: ${String(payload.motivo_plazo).trim()}`,
        "RESERVADO", "RESERVADO",
      );
    }

    for (let index = 0; index < payload.detalle.length; index++) {
      const original = payload.detalle[index];
      const linea = totales.lineas[index];
      insertDetalle.run(
        ordenId,
        original.producto_id,
        linea.cantidad,
        linea.precio,
        linea.subtotal,
        linea.descuento,
      );
    }

    recalcularBalancePendiente(cliente.id, db);

    registrarEvento(
      db,
      apartadoId,
      "CREACION",
      user.id,
      `Se creó el apartado ${numero} con total ${totales.total}. El inventario se reservará al registrar el primer abono.`,
      null,
      "RESERVADO",
    );

    return getById(apartadoId);
  }).immediate();
}

function previsualizar(data) {
  const validation = validator.crear(data);
  if (!validation.ok) throw new Error(validation.message);
  const fechaInicio = validation.data.fecha_inicio ?? getCostaRicaDateString();
  const result = calcularTotales(
    validation.data.detalle,
    validation.data.descuento_orden_porcentaje,
  );
  let fechaVencimiento = addThreeCalendarMonths(fechaInicio);
  if (validation.data.tipo_plazo === "otro" && validation.data.fecha_vencimiento) {
    parseIsoDate(validation.data.fecha_vencimiento);
    fechaVencimiento = validation.data.fecha_vencimiento;
  }
  return {
    fecha_inicio: fechaInicio,
    fecha_vencimiento: fechaVencimiento,
    subtotal: result.subtotal,
    descuento_orden: result.descuentoOrden,
    total: result.total,
    lineas: result.lineas.map((linea) => ({
      bruto: linea.bruto,
      descuento_monto: linea.descuentoMonto,
      subtotal: linea.subtotal,
    })),
  };
}

function calcularEstadoApartado(db, apartado) {
  const totalPagado = db
    .prepare("SELECT COALESCE(SUM(monto), 0) AS total FROM pagos WHERE orden_id = ?")
    .get(apartado.orden_id).total;

  const pagoEntero = Number(totalPagado);
  const total = Number(apartado.total);
  let estado = apartado.estado;

  if (estado === "ENTREGADO" || estado === "CANCELADO") {
    return {
      estado,
      estado_pago: pagoEntero <= 0 ? "pendiente" : pagoEntero >= total ? "pagado" : "parcial",
      total_pagado: pagoEntero,
      saldo_pendiente: Math.max(0, total - pagoEntero),
      vencido: false,
    };
  }

  if (pagoEntero >= total - 0.005) {
    estado = "PAGADO_PENDIENTE_ENTREGA";
  } else if (isFechaVencida(apartado.fecha_vencimiento)) {
    estado = "VENCIDO";
  } else if (pagoEntero > 0) {
    estado = "ABONADO";
  } else {
    estado = "RESERVADO";
  }

  return {
    estado,
    estado_pago:
      pagoEntero <= 0
        ? "pendiente"
        : pagoEntero >= total - 0.005
          ? "pagado"
          : "parcial",
    total_pagado: pagoEntero,
    saldo_pendiente: Math.max(0, total - pagoEntero),
    vencido: estado !== "PAGADO_PENDIENTE_ENTREGA" &&
      isFechaVencida(apartado.fecha_vencimiento),
  };
}

function getAll(filtros = {}) {
  const db = getDb();
  apartadoInventario.procesarVencimientos(db);
  let query =
    `
    SELECT
      ap.*,
      o.cliente_id, o.total, o.estado_pago, o.fecha_creacion,
      c.nombre AS cliente_nombre,
      c.empresa AS cliente_empresa,
      u.nombre AS usuario_creador,
      ae.fecha_hora AS fecha_hora_entrega,
      ue.nombre AS usuario_entrega,
      f.id AS factura_final_id, f.numero_factura AS numero_factura_final
    FROM apartados ap
    JOIN ordenes o ON o.id = ap.orden_id
    JOIN clientes c ON c.id = o.cliente_id
    LEFT JOIN usuarios u ON u.id = ap.usuario_creador_id
    LEFT JOIN apartado_entregas ae ON ae.apartado_id = ap.id
    LEFT JOIN usuarios ue ON ue.id = ae.usuario_id
    LEFT JOIN facturas f ON f.orden_id = o.id
    WHERE ap.eliminado_en IS NULL
  `;
  const params = [];

  if (filtros.cliente_id) {
    query += " AND o.cliente_id = ?";
    params.push(filtros.cliente_id);
  }
  query += " ORDER BY ap.fecha_vencimiento ASC, ap.id DESC";

  const rows = db.prepare(query).all(...params);
  return rows
    .map((row) => {
      const calculated = calcularEstadoApartado(db, row);
      if (filtros.estado && calculated.estado !== filtros.estado) return null;
      const reserva = db.prepare(
        `
        SELECT COALESCE(SUM(cantidad), 0) AS cantidad
        FROM apartado_reservas
        WHERE apartado_id = ? AND estado = 'RESERVADA'
      `,
      ).get(row.id).cantidad;

      return {
        ...row,
        ...calculated,
        estado_facturacion: calculated.estado_pago === "pagado"
          ? (row.factura_final_id ? "PENDIENTE_FACTURACION_ELECTRONICA" : "PENDIENTE_FACTURACION")
          : "PENDIENTE_PAGO",
        cantidad_reservada: Number(reserva),
      };
    })
    .filter(Boolean);
}

function getById(id) {
  const db = getDb();
  apartadoInventario.procesarVencimientos(db);
  const apartado = db.prepare(
    `
    SELECT
      ap.*,
      o.cliente_id, o.total, o.estado_pago, o.fecha_creacion,
      o.descuento_orden_porcentaje, o.notas,
      c.nombre AS cliente_nombre,
      c.empresa AS cliente_empresa,
      u.nombre AS usuario_creador,
      ae.fecha_hora AS fecha_hora_entrega,
      ue.nombre AS usuario_entrega
    FROM apartados ap
    JOIN ordenes o ON o.id = ap.orden_id
    JOIN clientes c ON c.id = o.cliente_id
    LEFT JOIN usuarios u ON u.id = ap.usuario_creador_id
    LEFT JOIN apartado_entregas ae ON ae.apartado_id = ap.id
    LEFT JOIN usuarios ue ON ue.id = ae.usuario_id
    WHERE ap.id = ? AND ap.eliminado_en IS NULL
  `,
  ).get(id);

  if (!apartado) return null;

  const detalle = db.prepare(
    `
    SELECT od.*,
           p.nombre AS producto_nombre,
           p.sku AS producto_sku
    FROM ordenes_detalle od
    LEFT JOIN productos p ON p.id = od.producto_id
    WHERE od.orden_id = ?
      AND od.apartado_activo = 1
    ORDER BY od.id
  `,
  ).all(apartado.orden_id);

  const reservas = db.prepare(
    `
    SELECT ar.*, od.precio_unitario, od.descuento_porcentaje
    FROM apartado_reservas ar
    JOIN ordenes_detalle od ON od.id = ar.orden_detalle_id
    WHERE ar.apartado_id = ?
    ORDER BY ar.id
  `,
  ).all(id);

  const pagos = db.prepare(
    `
    SELECT p.*, u.nombre AS usuario_nombre
    FROM pagos p
    LEFT JOIN usuarios u ON u.id = p.usuario_id
    WHERE p.orden_id = ?
    ORDER BY p.fecha_pago ASC, p.id ASC
  `,
  ).all(apartado.orden_id);

  const comprobantesAbono = db.prepare(
    `SELECT r.*, p.fecha_pago, p.notas AS nota_pago
     FROM apartado_abono_registros r
     JOIN pagos p ON p.id = r.pago_id
     WHERE r.apartado_id = ?
     ORDER BY r.fecha_registro ASC, r.id ASC`,
  ).all(id);
  const facturaFinal = db.prepare(
    `SELECT id, numero_factura, fecha_emision, estado
     FROM facturas WHERE orden_id = ?`,
  ).get(apartado.orden_id) ?? null;

  const eventos = db.prepare(
    `
    SELECT ae.*, u.nombre AS usuario_nombre
    FROM apartado_eventos ae
    LEFT JOIN usuarios u ON u.id = ae.usuario_id
    WHERE ae.apartado_id = ?
    ORDER BY ae.fecha_evento ASC, ae.id ASC
  `,
  ).all(id);

  const extensiones = db.prepare(
    `SELECT ae.*, u.nombre AS usuario_nombre
     FROM apartado_extensiones ae
     LEFT JOIN usuarios u ON u.id = ae.usuario_id
     WHERE ae.apartado_id = ?
     ORDER BY ae.fecha_autorizacion ASC, ae.id ASC`,
  ).all(id);
  const contactos = db.prepare(
    `SELECT ac.*, COALESCE(ac.cliente_id, o.cliente_id) AS cliente_id,
            c.nombre AS cliente_nombre, u.nombre AS usuario_nombre
     FROM apartado_contactos ac
     JOIN apartados ap ON ap.id = ac.apartado_id
     JOIN ordenes o ON o.id = ap.orden_id
     LEFT JOIN clientes c ON c.id = COALESCE(ac.cliente_id, o.cliente_id)
     LEFT JOIN usuarios u ON u.id = ac.usuario_id
     WHERE ac.apartado_id = ?
     ORDER BY ac.fecha_contacto ASC, ac.id ASC`,
  ).all(id);

  const entrega = db.prepare(
    `SELECT ae.*, u.nombre AS usuario_nombre
     FROM apartado_entregas ae
     LEFT JOIN usuarios u ON u.id = ae.usuario_id
     WHERE ae.apartado_id = ?`,
  ).get(id);
  const entregaDetalle = entrega
    ? db.prepare(
        `SELECT ad.*, p.nombre AS producto_nombre,
                m.fecha AS fecha_movimiento, m.observaciones AS movimiento_observaciones
         FROM apartado_entrega_detalles ad
         LEFT JOIN productos p ON p.id = ad.producto_id
         LEFT JOIN movimientos_inventario m ON m.id = ad.movimiento_id
         WHERE ad.entrega_id = ? ORDER BY ad.id`,
      ).all(entrega.id)
    : [];

  const calculated = calcularEstadoApartado(db, apartado);
  const reservaActual = db.prepare(
    `
    SELECT COALESCE(SUM(cantidad), 0) AS cantidad
    FROM apartado_reservas
    WHERE apartado_id = ? AND estado = 'RESERVADA'
  `,
  ).get(id).cantidad;

  return {
    ...apartado,
    ...calculated,
    detalle,
    reservas,
    pagos,
    comprobantes_abono: comprobantesAbono,
    factura_final: facturaFinal,
    estado_facturacion: calculated.estado_pago === "pagado"
      ? (facturaFinal ? "PENDIENTE_FACTURACION_ELECTRONICA" : "PENDIENTE_FACTURACION")
      : "PENDIENTE_PAGO",
    eventos,
    extensiones,
    contactos,
    entrega: entrega ? { ...entrega, detalle: entregaDetalle } : null,
    cantidad_reservada: Number(reservaActual),
  };
}

function validarMetodoPago(db, metodoPago) {
  const tienda = db
    .prepare("SELECT acepta_efectivo, acepta_sinpe, acepta_tarjeta FROM tienda_configuracion WHERE id = 1")
    .get();
  if (!tienda) throw new Error("No se encontró la configuración de la tienda.");
  const habilitados = {
    efectivo: Boolean(tienda.acepta_efectivo),
    sinpe_movil: Boolean(tienda.acepta_sinpe),
    sinpe: Boolean(tienda.acepta_sinpe),
    datafono: Boolean(tienda.acepta_tarjeta),
  };
  if (!habilitados[metodoPago]) {
    throw new Error("El método de pago no está habilitado en la configuración de la tienda.");
  }
}

function registrarContacto(id, data = {}) {
  const db = getDb();
  const medio = String(data.medio ?? "").trim().toLowerCase();
  const resultado = String(data.resultado ?? "").trim();
  const observaciones = String(data.observaciones ?? "").trim();
  const mediosPermitidos = new Set(["llamada", "whatsapp", "visita", "otro"]);
  if (!mediosPermitidos.has(medio)) {
    throw new Error("El medio de contacto debe ser llamada, WhatsApp, visita u otro.");
  }
  if (!resultado || resultado.length > 500) {
    throw new Error("Indica un resultado de hasta 500 caracteres.");
  }
  if (observaciones.length > 2000) {
    throw new Error("Las observaciones no pueden superar 2000 caracteres.");
  }

  return db.transaction(() => {
    const user = validarPermiso(db, "permite_contacto_apartado");
    const apartado = db.prepare(
      `SELECT ap.id, ap.numero_apartado, o.cliente_id, o.tipo_operacion
       FROM apartados ap JOIN ordenes o ON o.id = ap.orden_id
       WHERE ap.id = ? AND ap.eliminado_en IS NULL`,
    ).get(id);
    if (!apartado || apartado.tipo_operacion !== "apartado") {
      throw new Error("Apartado no encontrado.");
    }
    const fecha = getCostaRicaDateTimeString();
    const inserted = db.prepare(
      `INSERT INTO apartado_contactos(
         apartado_id, cliente_id, usuario_id, fecha_contacto,
         medio, resultado, observaciones
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, apartado.cliente_id, user.id, fecha, medio, resultado, observaciones);
    registrarEvento(
      db,
      id,
      "CONTACTO",
      user.id,
      `Contacto ${medio} registrado. Resultado: ${resultado}`,
      null,
      null,
    );
    return db.prepare(
      `SELECT ac.*, c.nombre AS cliente_nombre, u.nombre AS usuario_nombre
       FROM apartado_contactos ac
       JOIN clientes c ON c.id = ac.cliente_id
       JOIN usuarios u ON u.id = ac.usuario_id
       WHERE ac.id = ?`,
    ).get(inserted.lastInsertRowid);
  }).immediate();
}

function registrarAbono(id, data = {}) {
  const db = getDb();
  const monto = toIntegerCRC(data.monto);
  if (monto <= 0) throw new Error("El monto del abono debe ser mayor que cero.");
  const notas = data.notas == null ? null : String(data.notas).trim();
  if (notas && notas.length > 500) {
    throw new Error("La nota del abono no puede superar 500 caracteres.");
  }

  const transaction = db.transaction(() => {
    apartadoInventario.procesarVencimientos(db);
    const user = validarPermiso(db, "permite_abono_apartado");
    const apartado = db.prepare(
      `SELECT ap.*, o.cliente_id, o.total, o.tipo_operacion
       FROM apartados ap JOIN ordenes o ON o.id = ap.orden_id WHERE ap.id = ?`,
    ).get(id);
    if (!apartado || apartado.tipo_operacion !== "apartado") {
      throw new Error("Apartado no encontrado.");
    }
    if (["ENTREGADO", "CANCELADO"].includes(apartado.estado)) {
      throw new Error("No se pueden registrar abonos en un apartado cerrado.");
    }
    validarMetodoPago(db, data.metodo_pago);

    const pagado = Number(db.prepare(
      "SELECT COALESCE(SUM(monto), 0) AS total FROM pagos WHERE orden_id = ?",
    ).get(apartado.orden_id).total);
    const saldo = Number(apartado.total) - pagado;
    if (saldo <= 0.005) throw new Error("El apartado ya está pagado.");
    if (monto > saldo + 0.005) {
      throw new Error(`El abono no puede superar el saldo pendiente (${Math.max(0, saldo)}).`);
    }

    if (isFechaVencida(apartado.fecha_vencimiento)) {
      const extension = db.prepare(
        `SELECT fecha_nueva FROM apartado_extensiones
         WHERE apartado_id = ? ORDER BY fecha_autorizacion DESC, id DESC LIMIT 1`,
      ).get(id);
      if (!extension || extension.fecha_nueva < getCostaRicaDateString()) {
        throw new Error("El apartado está vencido. Se requiere una extensión vigente aprobada por un administrador.");
      }
    }

    apartadoInventario.asegurarReservasApartado(db, id, user.id);

    const pago = db.prepare(
      `INSERT INTO pagos
        (cliente_id, orden_id, monto, tipo_pago, metodo_pago, fecha_pago, notas, usuario_id)
       VALUES (?, ?, ?, 'abono', ?, datetime('now'), ?, ?)`,
    ).run(apartado.cliente_id, apartado.orden_id, monto, data.metodo_pago, notas || null, user.id);

    const totalPagado = pagado + monto;
    const estado = totalPagado >= Number(apartado.total) - 0.005
      ? "PAGADO_PENDIENTE_ENTREGA"
      : "ABONADO";
    db.prepare("UPDATE apartados SET estado = ?, actualizado_en = datetime('now') WHERE id = ?")
      .run(estado, id);
    db.prepare("UPDATE ordenes SET estado_pago = ? WHERE id = ?")
      .run(estado === "PAGADO_PENDIENTE_ENTREGA" ? "pagado" : "parcial", apartado.orden_id);

    recalcularBalancePendiente(apartado.cliente_id, db);
    registrarEvento(
      db,
      id,
      "ABONO",
      user.id,
      `Abono #${pago.lastInsertRowid} por ${monto} CRC mediante ${data.metodo_pago}.`,
      apartado.estado,
      estado,
    );

    const anioComprobante = Number(getCostaRicaDateString().slice(0, 4));
    db.prepare(`INSERT INTO apartado_abono_secuencias(anio, ultimo_secuencia)
      VALUES (?, 0) ON CONFLICT(anio) DO NOTHING`).run(anioComprobante);
    db.prepare(`UPDATE apartado_abono_secuencias
      SET ultimo_secuencia = ultimo_secuencia + 1 WHERE anio = ?`).run(anioComprobante);
    const consecutivo = Number(db.prepare(
      "SELECT ultimo_secuencia FROM apartado_abono_secuencias WHERE anio = ?",
    ).get(anioComprobante).ultimo_secuencia);
    const numeroComprobante = `AB-${anioComprobante}-${String(consecutivo).padStart(6, "0")}`;
    const fechaComprobante = getCostaRicaDateTimeString();
    db.prepare(`INSERT INTO apartado_abono_registros(
      numero_comprobante, apartado_id, orden_id, pago_id, cliente_id, usuario_id,
      fecha_registro, monto, metodo_pago, estado
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REGISTRADO')`).run(
      numeroComprobante, id, apartado.orden_id, pago.lastInsertRowid,
      apartado.cliente_id, user.id, fechaComprobante, monto, data.metodo_pago,
    );

    let facturaFinal = null;
    if (estado === "PAGADO_PENDIENTE_ENTREGA") {
      // Este repositorio crea el documento local/PDF existente. No envía XML a Hacienda.
      facturaFinal = facturasRepository.crearParaPago(pago.lastInsertRowid, apartado.orden_id);
      db.prepare(`INSERT OR IGNORE INTO apartado_factura_abonos(factura_id, abono_registro_id)
        SELECT ?, id FROM apartado_abono_registros WHERE apartado_id = ?`).run(
        facturaFinal.id, id,
      );
    }

    return {
      ...db.prepare(
      `SELECT p.*, u.nombre AS usuario_nombre FROM pagos p
       LEFT JOIN usuarios u ON u.id = p.usuario_id WHERE p.id = ?`,
      ).get(pago.lastInsertRowid),
      comprobante_abono: db.prepare(
        "SELECT * FROM apartado_abono_registros WHERE pago_id = ?",
      ).get(pago.lastInsertRowid),
      factura_final: facturaFinal,
    };
  });

  return transaction.immediate();
}

function autorizarExtension(id, data = {}) {
  const db = getDb();
  const fechaNueva = String(data.fecha_nueva ?? "").trim();
  const motivo = String(data.motivo ?? "").trim();
  const hoy = getCostaRicaDateString();
  try {
    parseIsoDate(fechaNueva);
  } catch {
    throw new Error("La nueva fecha debe tener formato YYYY-MM-DD válido.");
  }
  if (fechaNueva <= hoy) {
    throw new Error("La nueva fecha debe ser posterior al día de hoy.");
  }
  if (!motivo || motivo.length > 500) {
    throw new Error("Indica un motivo de hasta 500 caracteres.");
  }

  return db.transaction(() => {
    apartadoInventario.procesarVencimientos(db);
    const user = obtenerUsuarioActual(db);
    if (user.rol !== "admin") {
      throw new Error("Solo un administrador puede autorizar extensiones.");
    }
    const apartado = db.prepare(
      "SELECT * FROM apartados WHERE id = ?",
    ).get(id);
    if (!apartado) throw new Error("Apartado no encontrado.");
    if (["ENTREGADO", "CANCELADO", "PAGADO_PENDIENTE_ENTREGA"].includes(apartado.estado)) {
      throw new Error("No se puede extender un apartado cerrado o pagado.");
    }
    if (fechaNueva <= apartado.fecha_vencimiento) {
      throw new Error("La nueva fecha debe ser posterior al vencimiento actual.");
    }
    db.prepare(
      `INSERT INTO apartado_extensiones
        (apartado_id, fecha_anterior, fecha_nueva, motivo, usuario_id)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, apartado.fecha_vencimiento, fechaNueva, motivo, user.id);
    const totalPagado = Number(db.prepare(
      "SELECT COALESCE(SUM(monto), 0) AS total FROM pagos WHERE orden_id = ?",
    ).get(apartado.orden_id).total);
    const estadoReactivado = totalPagado > 0.005 ? "ABONADO" : "RESERVADO";
    db.prepare(
      "UPDATE apartados SET fecha_vencimiento = ?, estado = ?, actualizado_en = datetime('now') WHERE id = ?",
    ).run(fechaNueva, estadoReactivado, id);
    if (totalPagado > 0.005) {
      apartadoInventario.asegurarReservasApartado(db, id, user.id);
    }
    registrarEvento(
      db,
      id,
      "EXTENSION_AUTORIZADA",
      user.id,
      `Extensión autorizada hasta ${fechaNueva}. Motivo: ${motivo}`,
      apartado.estado,
      apartado.estado,
    );
    return getById(id);
  }).immediate();
}

function entregar(id) {
  const db = getDb();
  const transaction = db.transaction(() => {
    apartadoInventario.procesarVencimientos(db);
    const user = validarPermiso(db, "permite_entrega_apartado");
    const apartado = db.prepare(
      `SELECT ap.*, o.cliente_id, o.total, o.tipo_operacion
       FROM apartados ap JOIN ordenes o ON o.id = ap.orden_id WHERE ap.id = ?`,
    ).get(id);
    if (!apartado || apartado.tipo_operacion !== "apartado") {
      throw new Error("Apartado no encontrado.");
    }
    if (apartado.estado !== "PAGADO_PENDIENTE_ENTREGA") {
      throw new Error("Solo se pueden entregar apartados pagados pendientes de entrega.");
    }

    const totalPagado = Number(db.prepare(
      "SELECT COALESCE(SUM(monto), 0) AS total FROM pagos WHERE orden_id = ?",
    ).get(apartado.orden_id).total);
    const saldo = Number(apartado.total) - totalPagado;
    if (saldo !== 0) {
      throw new Error("El saldo del apartado debe ser exactamente cero para entregarlo.");
    }
    if (db.prepare("SELECT 1 FROM apartado_entregas WHERE apartado_id = ?").get(id)) {
      throw new Error("El apartado ya tiene una entrega registrada.");
    }

    const lineas = db.prepare(
      `SELECT od.id AS orden_detalle_id, od.producto_id, od.cantidad,
              p.cantidad AS stock_fisico, p.cantidad_reservada
       FROM ordenes_detalle od
       JOIN productos p ON p.id = od.producto_id
       WHERE od.orden_id = ? AND od.apartado_activo = 1
       ORDER BY od.id`,
    ).all(apartado.orden_id);
    if (lineas.length === 0) throw new Error("El apartado no tiene productos activos para entregar.");

    const reservas = new Map();
    for (const linea of lineas) {
      const reserva = db.prepare(
        `SELECT id, producto_id, cantidad FROM apartado_reservas
         WHERE apartado_id = ? AND orden_detalle_id = ? AND estado = 'RESERVADA'`,
      ).get(id, linea.orden_detalle_id);
      if (
        !reserva ||
        Number(reserva.producto_id) !== Number(linea.producto_id) ||
        Number(reserva.cantidad) !== Number(linea.cantidad)
      ) {
        throw new Error(`La reserva del detalle ${linea.orden_detalle_id} no coincide con la cantidad a entregar.`);
      }
      const grupo = reservas.get(linea.producto_id) ?? {
        cantidad: 0,
        stock_fisico: Number(linea.stock_fisico),
        cantidad_reservada: Number(linea.cantidad_reservada),
      };
      grupo.cantidad += Number(linea.cantidad);
      grupo.detalles ??= [];
      grupo.detalles.push({ ...linea, reserva_id: reserva.id });
      reservas.set(linea.producto_id, grupo);
    }

    const reservasActivas = Number(db.prepare(
      "SELECT COUNT(*) AS total FROM apartado_reservas WHERE apartado_id = ? AND estado = 'RESERVADA'",
    ).get(id).total);
    if (reservasActivas !== lineas.length) {
      throw new Error("El apartado tiene reservas activas que no corresponden a sus líneas.");
    }
    for (const [productoId, grupo] of reservas.entries()) {
      if (
        grupo.cantidad > grupo.stock_fisico ||
        grupo.cantidad > grupo.cantidad_reservada ||
        grupo.stock_fisico < grupo.cantidad_reservada
      ) {
        throw new Error(`Stock físico o reservado inconsistente para el producto ${productoId}.`);
      }
    }

    const entrega = db.prepare(
      `INSERT INTO apartado_entregas(apartado_id, fecha_hora, usuario_id, ubicacion)
       VALUES (?, datetime('now'), ?, 'TIENDA')`,
    ).run(id, user.id);
    const descontarStock = db.prepare(
      `UPDATE productos
       SET cantidad = cantidad - ?, cantidad_reservada = cantidad_reservada - ?,
           actualizado = datetime('now')
       WHERE id = ? AND cantidad >= ? AND cantidad_reservada >= ?`,
    );
    const registrarSalida = db.prepare(
      `INSERT INTO movimientos_inventario
        (producto_id, tipo, cantidad, observaciones, usuario_id)
       VALUES (?, 'salida', ?, ?, ?)`,
    );
    const marcarReserva = db.prepare(
      `UPDATE apartado_reservas
       SET estado = 'ENTREGADA', actualizado_en = datetime('now')
       WHERE id = ? AND estado = 'RESERVADA'`,
    );
    const insertarDetalleEntrega = db.prepare(
      `INSERT INTO apartado_entrega_detalles
        (entrega_id, orden_detalle_id, producto_id, cantidad, movimiento_id)
       VALUES (?, ?, ?, ?, ?)`,
    );

    for (const [productoId, grupo] of reservas.entries()) {
      const descontado = descontarStock.run(
        grupo.cantidad,
        grupo.cantidad,
        productoId,
        grupo.cantidad,
        grupo.cantidad,
      );
      if (descontado.changes !== 1) {
        throw new Error(`No se pudo descontar el stock del producto ${productoId}.`);
      }

      for (const linea of grupo.detalles) {
        const observaciones = `Entrega Apartado ${apartado.numero_apartado} · detalle #${linea.orden_detalle_id}`;
        const movimiento = registrarSalida.run(
          productoId,
          linea.cantidad,
          observaciones,
          user.id,
        );
        const reservaActualizada = marcarReserva.run(linea.reserva_id);
        if (reservaActualizada.changes !== 1) {
          throw new Error(`No se pudo cerrar la reserva ${linea.reserva_id}.`);
        }
        insertarDetalleEntrega.run(
          entrega.lastInsertRowid,
          linea.orden_detalle_id,
          productoId,
          linea.cantidad,
          movimiento.lastInsertRowid,
        );
      }
    }

    db.prepare("UPDATE apartados SET estado = 'ENTREGADO', actualizado_en = datetime('now') WHERE id = ?")
      .run(id);
    db.prepare("UPDATE ordenes SET estado = 'completada' WHERE id = ?")
      .run(apartado.orden_id);
    registrarEvento(
      db,
      id,
      "ENTREGA",
      user.id,
      `Entrega completa en tienda física. ${lineas.map((linea) => `detalle #${linea.orden_detalle_id}: ${linea.cantidad} unidades, producto ${linea.producto_id}`).join("; ")}`,
      "PAGADO_PENDIENTE_ENTREGA",
      "ENTREGADO",
    );

    return getById(id);
  });

  return transaction.immediate();
}

function modificar(id, data) {
  const db = getDb();
  const validation = validator.modificar(data);
  if (!validation.ok) throw new Error(validation.message);
  const payload = validation.data;

  const user = validarPermiso(db, "permite_crear_apartado");

  return db.transaction(() => {
    apartadoInventario.procesarVencimientos(db);
    const apart = db.prepare("SELECT * FROM apartados WHERE id = ?").get(id);
    if (!apart) throw new Error("Apartado no encontrado.");

    const orden = db.prepare("SELECT * FROM ordenes WHERE id = ?").get(apart.orden_id);
    if (!orden || orden.tipo_operacion !== "apartado") {
      throw new Error("La orden no corresponde a un apartado.");
    }

    if (apart.estado !== "RESERVADO") {
      throw new Error("Solo se puede modificar un apartado en estado RESERVADO.");
    }

    if (isFechaVencida(apart.fecha_vencimiento)) {
      throw new Error("El apartado está vencido.");
    }

    const tienePagos = db.prepare(
      "SELECT 1 FROM pagos WHERE orden_id = ? LIMIT 1",
    ).get(apart.orden_id);
    if (tienePagos) {
      throw new Error("No se puede modificar un apartado después del primer abono.");
    }

    const tieneEntrega = db.prepare(
      "SELECT 1 FROM apartado_entregas WHERE apartado_id = ?",
    ).get(id);
    if (tieneEntrega) {
      throw new Error("No se puede modificar un apartado entregado.");
    }

    const tieneCancelacion = db.prepare(
      "SELECT 1 FROM apartado_cancelaciones WHERE apartado_id = ?",
    ).get(id);
    if (tieneCancelacion) {
      throw new Error("No se puede modificar un apartado cancelado.");
    }

    const totales = calcularTotales(
      payload.detalle,
      payload.descuento_orden_porcentaje,
    );

    const cantidadesNuevas = agruparCantidades(payload.detalle);
    const reservasActuales = db.prepare(
      `
      SELECT producto_id, cantidad
      FROM apartado_reservas
      WHERE apartado_id = ? AND estado = 'RESERVADA'
    `,
    ).all(id);

    for (const reserva of reservasActuales) {
      const liberada = db.prepare(
        `
        UPDATE productos
        SET cantidad_reservada = cantidad_reservada - ?,
            actualizado = datetime('now')
        WHERE id = ?
          AND cantidad_reservada >= ?
      `,
      ).run(
        reserva.cantidad,
        reserva.producto_id,
        reserva.cantidad,
      );
      if (liberada.changes !== 1) {
        throw new Error("No se pudo liberar el stock reservado de forma consistente.");
      }
    }

    db.prepare(
      "UPDATE apartado_reservas SET estado = 'LIBERADA', actualizado_en = datetime('now') WHERE apartado_id = ? AND estado = 'RESERVADA'",
    ).run(id);

    for (const reserva of reservasActuales) {
      registrarEvento(
        db,
        id,
        "LIBERACION_RESERVA",
        user.id,
        `Se liberaron ${reserva.cantidad} unidades del producto ${reserva.producto_id}.`,
        "RESERVADA",
        "LIBERADA",
      );
    }

    for (const [productoId, cantidadNueva] of cantidadesNuevas.entries()) {
      const producto = db.prepare(
        "SELECT id, nombre, cantidad, cantidad_reservada, estado FROM productos WHERE id = ?",
      ).get(productoId);
      if (!producto || producto.estado !== "activo") {
        throw new Error("Producto no encontrado o inactivo.");
      }
      const disponible =
        Number(producto.cantidad) - Number(producto.cantidad_reservada);
      if (cantidadNueva > disponible + 0.000001) {
        throw new Error(
          `Stock insuficiente para ${producto.nombre}. Disponible: ${Math.max(0, disponible)}.`,
        );
      }
    }

    db.prepare(
      "UPDATE ordenes_detalle SET apartado_activo = 0 WHERE orden_id = ?",
    ).run(apart.orden_id);

    const insertDetalle = db.prepare(
      `
      INSERT INTO ordenes_detalle(
        orden_id, producto_id, cantidad, precio_unitario, subtotal,
        descuento_porcentaje, apartado_activo
      ) VALUES(?, ?, ?, ?, ?, ?, 1)
    `,
    );
    for (let index = 0; index < payload.detalle.length; index++) {
      const original = payload.detalle[index];
      const linea = totales.lineas[index];
      insertDetalle.run(
        apart.orden_id,
        original.producto_id,
        linea.cantidad,
        linea.precio,
        linea.subtotal,
        linea.descuento,
      );
    }

    db.prepare(
      `
      UPDATE ordenes
      SET total = ?,
          descuento_orden_porcentaje = ?,
          notas = COALESCE(?, notas)
      WHERE id = ?
    `,
    ).run(
      totales.total,
      payload.descuento_orden_porcentaje,
      payload.notas,
      apart.orden_id,
    );

    recalcularBalancePendiente(orden.cliente_id, db);

    registrarEvento(
      db,
      id,
      "MODIFICACION",
      user.id,
      `Se modificaron líneas, cantidades, precios y/o descuentos. Nuevo total ${totales.total}.`,
      apart.estado,
      apart.estado,
    );

    return getById(id);
  }).immediate();
}

function eliminar(id) {
  const db = getDb();
  return db.transaction(() => {
    apartadoInventario.procesarVencimientos(db);
    const user = validarPermiso(db, "permite_crear_apartado");
    const apartado = db.prepare(
      `SELECT ap.*, o.cliente_id, o.tipo_operacion
       FROM apartados ap JOIN ordenes o ON o.id = ap.orden_id
       WHERE ap.id = ? AND ap.eliminado_en IS NULL`,
    ).get(id);
    if (!apartado || apartado.tipo_operacion !== "apartado") {
      throw new Error("Apartado no encontrado.");
    }
    if (!["RESERVADO", "VENCIDO"].includes(apartado.estado)) {
      throw new Error("Solo se puede eliminar un apartado activo sin abonos.");
    }

    const pago = db.prepare(
      "SELECT 1 FROM pagos WHERE orden_id = ? LIMIT 1",
    ).get(apartado.orden_id);
    if (pago) {
      throw new Error("No se puede eliminar un apartado que ya tiene abonos.");
    }

    const reservas = db.prepare(
      `SELECT producto_id, SUM(cantidad) AS cantidad
       FROM apartado_reservas
       WHERE apartado_id = ? AND estado = 'RESERVADA'
       GROUP BY producto_id`,
    ).all(id);
    const liberarStock = db.prepare(
      `UPDATE productos
       SET cantidad_reservada = cantidad_reservada - ?, actualizado = datetime('now')
       WHERE id = ? AND cantidad_reservada >= ?`,
    );
    for (const reserva of reservas) {
      const result = liberarStock.run(
        reserva.cantidad, reserva.producto_id, reserva.cantidad,
      );
      if (result.changes !== 1) {
        throw new Error(`No se pudo liberar la reserva del producto ${reserva.producto_id}.`);
      }
    }

    db.prepare(
      `UPDATE apartado_reservas
       SET estado = 'LIBERADA', actualizado_en = datetime('now')
       WHERE apartado_id = ? AND estado = 'RESERVADA'`,
    ).run(id);
    db.prepare(
      "UPDATE ordenes_detalle SET apartado_activo = 0 WHERE orden_id = ?",
    ).run(apartado.orden_id);
    db.prepare(
      "UPDATE ordenes SET estado = 'cancelada' WHERE id = ?",
    ).run(apartado.orden_id);

    const fechaEliminacion = getCostaRicaDateTimeString();
    db.prepare(
      `UPDATE apartados
       SET estado = 'CANCELADO', eliminado_en = ?, eliminado_por = ?,
           actualizado_en = datetime('now')
       WHERE id = ? AND eliminado_en IS NULL`,
    ).run(fechaEliminacion, user.id, id);
    registrarEvento(
      db,
      id,
      "ELIMINACION",
      user.id,
      `Apartado eliminado lÃ³gicamente por solicitud del usuario. Se liberaron ${reservas.length} reservas de producto.`,
      apartado.estado,
      "CANCELADO",
    );
    recalcularBalancePendiente(apartado.cliente_id, db);

    return {
      id: Number(id),
      numero_apartado: apartado.numero_apartado,
      eliminado_en: fechaEliminacion,
    };
  }).immediate();
}

module.exports = {
  crear,
  previsualizar,
  getAll,
  getById,
  registrarContacto,
  registrarAbono,
  autorizarExtension,
  entregar,
  modificar,
  eliminar,
};
