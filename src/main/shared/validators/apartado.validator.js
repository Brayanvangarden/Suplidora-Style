const { z } = require("zod");

const enteroNoNegativo = z.coerce
  .number()
  .finite("El importe debe ser válido")
  .int("Los importes del apartado deben expresarse en colones enteros")
  .nonnegative("El importe no puede ser negativo");

const precioNoNegativo = z.coerce
  .number()
  .finite()
  .nonnegative();

const cantidadPositiva = z.coerce
  .number()
  .finite("La cantidad debe ser válida")
  .positive("La cantidad debe ser mayor que cero");

const lineaCreateSchema = z.object({
  producto_id: z.coerce.number().int().positive("Producto inválido"),
  cantidad: cantidadPositiva,
  precio_unitario: precioNoNegativo.optional().default(0),
  descuento_porcentaje: z.coerce
    .number()
    .finite("El descuento debe ser válido")
    .min(0)
    .max(100)
    .optional()
    .default(0),
});

const createApartadoSchema = z.object({
  cliente_id: z.coerce.number().int().positive("Cliente inválido"),
  fecha_inicio: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  tipo_plazo: z.enum(["tres_meses", "otro"]).optional().default("tres_meses"),
  fecha_vencimiento: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  motivo_plazo: z.string().trim().max(500).optional().default(""),
  descuento_orden_porcentaje: z.coerce
    .number()
    .finite("El descuento debe ser válido")
    .min(0)
    .max(100)
    .optional()
    .default(0),
  notas: z.string().trim().max(2000).optional().default(""),
  detalle: z
    .array(lineaCreateSchema)
    .min(1, "Agrega al menos un producto"),
});

const updateApartadoSchema = z.object({
  detalle: z
    .array(lineaCreateSchema)
    .min(1, "Agrega al menos un producto"),
  descuento_orden_porcentaje: z.coerce
    .number()
    .finite("El descuento debe ser válido")
    .min(0)
    .max(100)
    .optional()
    .default(0),
  notas: z.string().trim().max(2000).optional(),
});

function validarCrear(data) {
  const result = createApartadoSchema.safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      message: result.error.issues[0]?.message ?? "Datos de apartado inválidos",
    };
  }
  return { ok: true, data: result.data };
}

function validarModificar(data) {
  const result = updateApartadoSchema.safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      message: result.error.issues[0]?.message ?? "Datos de apartado inválidos",
    };
  }
  return { ok: true, data: result.data };
}

module.exports = {
  crear: validarCrear,
  modificar: validarModificar,
};
