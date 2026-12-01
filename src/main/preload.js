const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  tienda: {
    get: () => ipcRenderer.invoke("tienda:get"),
    update: (data) => ipcRenderer.invoke("tienda:update", data),
  },

  // ══════════════════════════════════════
  //  AUTH
  // ══════════════════════════════════════
  auth: {
    login: (credentials) => ipcRenderer.invoke("auth:login", credentials),
    logout: () => ipcRenderer.invoke("auth:logout"),
    getById: (id) => ipcRenderer.invoke("auth:getById", id),
    requestPasswordReset: (payload) =>
      ipcRenderer.invoke("auth:requestPasswordReset", payload),
    resetPassword: (payload) =>
      ipcRenderer.invoke("auth:resetPassword", payload),
  },

  // ══════════════════════════════════════
  //  CATEGORÍAS
  // ══════════════════════════════════════
  categorias: {
    getAll: () => ipcRenderer.invoke("categorias:getAll"),
    getActivas: () => ipcRenderer.invoke("categorias:getActivas"),
    getById: (id) => ipcRenderer.invoke("categorias:getById", id),
    create: (data) => ipcRenderer.invoke("categorias:create", data),
    update: (data) => ipcRenderer.invoke("categorias:update", data),
    delete: (id) => ipcRenderer.invoke("categorias:delete", id),
  },

  // ══════════════════════════════════════
  //  PRODUCTOS
  // ══════════════════════════════════════
  productos: {
    getAll: () => ipcRenderer.invoke("productos:getAll"),
    getById: (id) => ipcRenderer.invoke("productos:getById", id),
    create: (data) => ipcRenderer.invoke("productos:create", data),
    update: (data) => ipcRenderer.invoke("productos:update", data),
    importBulk: (filas) => ipcRenderer.invoke("productos:importBulk", filas),
    delete: (id) => ipcRenderer.invoke("productos:delete", id),
    stockBajo: () => ipcRenderer.invoke("productos:stockBajo"),
  },

  // ══════════════════════════════════════
  //  INVENTARIO
  // ══════════════════════════════════════
  inventario: {
    getMovimientos: (filtros) =>
      ipcRenderer.invoke("inventario:getMovimientos", filtros),
    getById: (id) => ipcRenderer.invoke("inventario:getById", id),
    entrada: (data) => ipcRenderer.invoke("inventario:entrada", data),
    salida: (data) => ipcRenderer.invoke("inventario:salida", data),
    resumenProducto: (id) =>
      ipcRenderer.invoke("inventario:resumenProducto", id),
  },

  // ══════════════════════════════════════
  //  CLIENTES
  // ══════════════════════════════════════
  clientes: {
    getAll: () => ipcRenderer.invoke("clientes:getAll"),
    getById: (id) => ipcRenderer.invoke("clientes:getById", id),
    create: (data) => ipcRenderer.invoke("clientes:create", data),
    update: (data) => ipcRenderer.invoke("clientes:update", data),
    delete: (id) => ipcRenderer.invoke("clientes:delete", id),
    updateBalance: (id, monto) =>
      ipcRenderer.invoke("clientes:updateBalance", { id, monto }),
    getPrecioEspecial: (cliente_id, producto_id) => {
      const payload =
        typeof cliente_id === "object" && cliente_id !== null
          ? cliente_id
          : { cliente_id, producto_id };

      return ipcRenderer.invoke("clientes:getPrecioEspecial", payload);
    },
    getPreciosEspeciales: () => ipcRenderer.invoke("clientes:precios:getAll"),
    getPreciosEspecialesByCliente: (cliente_id) =>
      ipcRenderer.invoke("clientes:precios:getByClienteId", cliente_id),
    createPrecioEspecial: (data) =>
      ipcRenderer.invoke("clientes:precios:create", data),
    updatePrecioEspecial: (data) =>
      ipcRenderer.invoke("clientes:precios:update", data),
    deletePrecioEspecial: (id) =>
      ipcRenderer.invoke("clientes:precios:delete", id),
    importBulk: (filas) => ipcRenderer.invoke("clientes:importBulk", filas),
  },

  proveedores: {
    getAll: (options) => ipcRenderer.invoke("proveedores:getAll", options),
    getById: (id) => ipcRenderer.invoke("proveedores:getById", id),
    create: (data) => ipcRenderer.invoke("proveedores:create", data),
    update: (data) => ipcRenderer.invoke("proveedores:update", data),
    toggleEstado: (id, estado) => ipcRenderer.invoke("proveedores:toggleEstado", { id, estado }),
  },

  // ══════════════════════════════════════
  //  ÓRDENES
  // ══════════════════════════════════════
  ordenes: {
    getAll: (filtros) => ipcRenderer.invoke("ordenes:getAll", filtros),
    getById: (id) => ipcRenderer.invoke("ordenes:getById", id),
    create: (data) => ipcRenderer.invoke("ordenes:create", data),
    update: (id, data) => ipcRenderer.invoke("ordenes:update", { id, data }),
    updateEstadoPago: (id, estadoPago) =>
      ipcRenderer.invoke("ordenes:updateEstadoPago", {
        id,
        estado_pago: estadoPago,
      }),
    resumen: () => ipcRenderer.invoke("ordenes:resumen"),
  },

  // ══════════════════════════════════════
  //  PAGOS
  // ══════════════════════════════════════
  pagos: {
    getAll: (filtros) => ipcRenderer.invoke("pagos:getAll", filtros),
    getById: (id) => ipcRenderer.invoke("pagos:getById", id),
    create: (data) => ipcRenderer.invoke("pagos:create", data),
    historialCliente: (clienteId) =>
      ipcRenderer.invoke("pagos:historialCliente", clienteId),
    resumen: () => ipcRenderer.invoke("pagos:resumen"),
  },

  apartados: {
    preview: (data) => ipcRenderer.invoke("apartados:preview", data),
    create: (data) => ipcRenderer.invoke("apartados:create", data),
    getAll: () => ipcRenderer.invoke("apartados:getAll"),
    getById: (id) => ipcRenderer.invoke("apartados:getById", id),
    update: (id, data) => ipcRenderer.invoke("apartados:update", { id, data }),
    delete: (id) => ipcRenderer.invoke("apartados:delete", id),
    registrarAbono: (id, data) =>
      ipcRenderer.invoke("apartados:registrarAbono", { id, data }),
    autorizarExtension: (id, data) =>
      ipcRenderer.invoke("apartados:autorizarExtension", { id, data }),
    entregar: (id) => ipcRenderer.invoke("apartados:entregar", { id }),
    registrarContacto: (id, data) =>
      ipcRenderer.invoke("apartados:registrarContacto", { id, data }),
  },

  // ══════════════════════════════════════
  //  FACTURAS
  // ══════════════════════════════════════
  facturas: {
    getHistorial: (filtros) =>
      ipcRenderer.invoke("facturas:getHistorial", filtros),
    getById: (id) => ipcRenderer.invoke("facturas:getById", id),
    getByPagoId: (pagoId) => ipcRenderer.invoke("facturas:getByPagoId", pagoId),
    getAbonosApartados: (filtros) => ipcRenderer.invoke("facturas:getAbonosApartados", filtros),
  },

  // ══════════════════════════════════════
  //  CUENTAS POR COBRAR
  // ══════════════════════════════════════
  cuentasPorCobrar: {
    getResumen: () => ipcRenderer.invoke("cuentasPorCobrar:getResumen"),
    getEstadoCuenta: (clienteId, mes) =>
      ipcRenderer.invoke("cuentasPorCobrar:getEstadoCuenta", {
        clienteId,
        mes,
      }),
  },

  // ══════════════════════════════════════
  //  USUARIOS
  // ══════════════════════════════════════
  usuarios: {
    getAll: () => ipcRenderer.invoke("usuarios:getAll"),
    getById: (id) => ipcRenderer.invoke("usuarios:getById", id),
    create: (data) => ipcRenderer.invoke("usuarios:create", data),
    update: (data) => ipcRenderer.invoke("usuarios:update", data),
    changePassword: (data) =>
      ipcRenderer.invoke("usuarios:changePassword", data),
    toggleEstado: (id) => ipcRenderer.invoke("usuarios:toggleEstado", id),
    delete: (id) => ipcRenderer.invoke("usuarios:delete", id),
  },

  // ══════════════════════════════════════
  //  VENDEDORES
  // ══════════════════════════════════════
  vendedores: {
    getResumen: (data) => ipcRenderer.invoke("vendedores:getResumen", data),
    getDetalle: (data) => ipcRenderer.invoke("vendedores:getDetalle", data),
    getPagos: (data) => ipcRenderer.invoke("vendedores:getPagos", data),
    registrarPago: (data) =>
      ipcRenderer.invoke("vendedores:registrarPago", data),
  },
});
