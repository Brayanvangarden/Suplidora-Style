export const apartadosService = {
  preview: async (data) => {
    const result = await window.api.apartados.preview(data);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  crear: async (data) => {
    const result = await window.api.apartados.create(data);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  getAll: async () => {
    const result = await window.api.apartados.getAll();
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  getById: async (id) => {
    const result = await window.api.apartados.getById(id);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  modificar: async (id, data) => {
    const result = await window.api.apartados.update(id, data);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  eliminar: async (id) => {
    const result = await window.api.apartados.delete(id);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  registrarAbono: async (id, data) => {
    const result = await window.api.apartados.registrarAbono(id, data);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  autorizarExtension: async (id, data) => {
    const result = await window.api.apartados.autorizarExtension(id, data);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  entregar: async (id) => {
    const result = await window.api.apartados.entregar(id);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },

  registrarContacto: async (id, data) => {
    const result = await window.api.apartados.registrarContacto(id, data);
    if (!result.ok) throw new Error(result.message);
    return result.data;
  },
};
