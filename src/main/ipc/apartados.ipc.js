const { ipcMain } = require("electron");
const apartadosRepo = require("../database/repositories/apartados.repository");

function registerApartadosIpc() {
  ipcMain.handle("apartados:preview", async (_, data) => {
    try {
      return { ok: true, data: apartadosRepo.previsualizar(data) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:create", async (_, data) => {
    try {
      return {
        ok: true,
        data: apartadosRepo.crear(data),
        message: "Apartado creado correctamente.",
      };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:getAll", async () => {
    try {
      return { ok: true, data: apartadosRepo.getAll() };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:getById", async (_, id) => {
    try {
      const data = apartadosRepo.getById(id);
      if (!data) return { ok: false, message: "Apartado no encontrado." };
      return { ok: true, data };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:update", async (_, { id, data }) => {
    try {
      return { ok: true, data: apartadosRepo.modificar(id, data) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:delete", async (_, id) => {
    try {
      return { ok: true, data: apartadosRepo.eliminar(id) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:registrarAbono", async (_, { id, data }) => {
    try {
      return {
        ok: true,
        data: apartadosRepo.registrarAbono(id, data),
        message: "Abono registrado correctamente.",
      };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:autorizarExtension", async (_, { id, data }) => {
    try {
      return {
        ok: true,
        data: apartadosRepo.autorizarExtension(id, data),
        message: "Extensión autorizada correctamente.",
      };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:entregar", async (_, { id }) => {
    try {
      return {
        ok: true,
        data: apartadosRepo.entregar(id),
        message: "Entrega registrada correctamente.",
      };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle("apartados:registrarContacto", async (_, { id, data }) => {
    try {
      return {
        ok: true,
        data: apartadosRepo.registrarContacto(id, data),
        message: "Contacto registrado correctamente.",
      };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });
}

module.exports = { registerApartadosIpc };
