# Integración comercial de Apartados, Pagos y Facturas

Fecha: 28 de noviembre de 2026

## Resultado

Se integró el flujo interno de Apartados, pagos y documentos locales. La emisión y validación fiscal electrónica quedó pendiente: en el código inspeccionado no existe un servicio de envío a Hacienda, firma XML, autenticación OIDC ni consulta de respuestas. El documento final de un Apartado se identifica como documento interno y la pantalla muestra la facturación electrónica pendiente; no se presenta como aceptado por Hacienda.

## Cambios

- La creación de Apartados permite el plazo estándar de tres meses o un plazo especial. Solo una sesión de administrador puede crear el plazo especial; la fecha, motivo y usuario se conservan en el historial de extensiones.
- Pagos permite elegir Orden o Apartado. La ruta de órdenes normales conserva su repositorio y validaciones.
- Cada abono de Apartado crea un comprobante interno inmutable `AB-AAAA-######`, ligado a Apartado, orden, pago, cliente y usuario. Los abonos parciales no crean el documento final.
- El abono que completa el saldo genera, dentro de la transacción, un documento local usando el repositorio de Facturas existente. La operación es idempotente por la restricción única de factura por orden. El detalle guarda las líneas activas y los descuentos del Apartado.
- Se conservan enlaces explícitos entre el documento final y todos sus comprobantes ABONO. El módulo Facturas muestra por separado los comprobantes internos e indica que no son fiscales.
- Los abonos no cambian el inventario físico ni las reservas. La entrega existente sigue descontando stock y liberando reservas.

## Archivos de esta integración

- Nueva migración [migration_v23.js](src/main/database/migrations/migration_v23.js): comprobantes inmutables ABONO, secuencias anuales, relación inmutable con la factura final y backfill idempotente de pagos de Apartados ya existentes.
- [apartados.repository.js](src/main/database/repositories/apartados.repository.js), [facturas.repository.js](src/main/database/repositories/facturas.repository.js), [facturas.ipc.js](src/main/ipc/facturas.ipc.js), [preload.js](src/main/preload.js) y los servicios de Apartados/Facturas.
- [Pagos.jsx](src/main/renderer/pages/Pagos.jsx), [Facturas.jsx](src/main/renderer/pages/Facturas.jsx), el detalle y listado de Apartados, el formulario de creación y los componentes de factura/PDF.
- [apartado.validator.js](src/main/shared/validators/apartado.validator.js).

El árbol ya tenía cambios sin confirmar de las etapas anteriores. Se preservaron; este informe no enumera esos cambios como trabajo nuevo.

## Pruebas sobre copias SQLite con Electron

Runtime usado: Electron 35.7.5, Node 22.16.0, ABI 133, compatible con `better-sqlite3`.

- Plazo especial y rechazo a usuario vendedor sin autorización: **PASS**.
- Primer abono parcial, comprobante ABONO y ausencia de documento final: **PASS**.
- Abono final, documento local único, líneas activas y descuento persistidos: **PASS**.
- Búsqueda/listado de abonos desde Facturas y relación de todos los recibos con la factura final: **PASS**.
- Triggers de inmutabilidad para recibos y enlaces factura-abonos: **PASS**.
- Balance recalculado frente a suma de órdenes menos pagos: **PASS**.
- Stock físico sin cambios por abonos; reserva conservada hasta entrega: **PASS**.
- Entrega completa en copia: descuento de stock, liberación de reserva y movimiento de salida: **PASS**.
- Pago normal de orden y factura local normal: **PASS**.
- Migración v23 ejecutada repetidamente y backfill: **PASS**.
- Login por IPC en copia temporal: **PASS**.
- `integrity_check`: `ok`; `foreign_key_check`: sin filas.

## Build

- Vite: **PASS** (293 módulos). Quedaron las advertencias existentes de configuración CJS/ESM y tamaño de bundle.
- Empaquetado Windows unpacked con Electron Builder: **PASS**, usando la distribución Electron instalada y sin recompilar dependencias.
- `npm run build` no pudo iniciar porque npm rechaza el `devEngines.packageManager` del proyecto, que requiere pnpm 11.1.2. El equivalente Vite + Electron Builder se ejecutó directamente. El colector de dependencias de pnpm recibió `spawn EPERM`; Electron Builder continuó mediante recorrido manual.

## Facturación electrónica pendiente

La API oficial de recepción de comprobantes está protegida con OIDC y espera datos del comprobante junto con XML firmado; la especificación 4.4 está vigente desde el 1 de junio de 2025. Este proyecto no contiene ese conector ni su configuración. Referencias oficiales: [API de Comprobantes Electrónicos](https://www.hacienda.go.cr/docs/ComprobantesElectronicosAPI.html) y [Anexo técnico 4.4](https://www.hacienda.go.cr/docs/ANEXOS_Y_ESTRUCTURAS_V4.4.pdf).

Para completar la emisión fiscal hace falta integrar el proveedor/servicio autorizado que utilizará Suplidora Style, configurar de forma segura el certificado y credenciales del emisor, y probar con el ambiente de Hacienda correspondiente. No se generó XML, consecutivo ni clave fiscal inventada, y no se envió información a Hacienda.

## Base real

No se aplicaron migraciones ni se escribieron datos en la base real. Las pruebas abrieron la base fuente en modo de solo lectura y trabajaron con copias temporales. La consulta final de solo lectura reportó migración v23 no aplicada, `integrity_check = ok` y `foreign_key_check = []`.
