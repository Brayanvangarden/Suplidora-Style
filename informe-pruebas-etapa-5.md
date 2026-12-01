# Informe de pruebas — Etapa 5: vencimientos y seguimiento de contactos de Apartados

**Fecha de ejecución:** 25 de noviembre de 2026  
**Dictamen:** **APROBADA CON OBSERVACIONES**

## 1. Resumen ejecutivo

Se verificaron las migraciones v18–v22 y el flujo de vencimientos, extensiones, abonos, reservas y seguimiento de contactos utilizando exclusivamente copias temporales de `beyou.db.backup-pre-v18-20261123.db`. Las pruebas SQLite se ejecutaron con el runtime Electron 35.7.5 y el ABI de su Node embebido.

Las migraciones se aplicaron en orden. `apartado_contactos` contiene `cliente_id`; están los 12 triggers esperados para impedir actualizaciones y eliminaciones de historial; `PRAGMA integrity_check` devolvió `ok`, y `PRAGMA foreign_key_check` no reportó filas. Las pruebas de comportamiento ejecutadas pasaron. El build de Vite y el instalador NSIS también se generaron correctamente, en una copia temporal del proyecto.

Las comprobaciones que requieren observar la interfaz en ejecución —el render del historial y la presentación condicional de controles por rol— quedaron **NO EJECUTADAS**: el repositorio no incluye pruebas UI ni una herramienta de automatización visual. Por eso el dictamen global conserva esta observación, aunque el servicio del historial, los permisos en la capa de negocio y el build pasaron.

## 2. Archivos inspeccionados

- `package.json`, `vite.config.js` y `pnpm-lock.yaml` para scripts, dependencias y build.
- `src/main/database/db.js` e `initDatabase.js` para la ruta y el ciclo de migración.
- `src/main/database/schema.sql` y `migration_v18.js` a `migration_v22.js`.
- `src/main/database/repositories/apartados.repository.js`.
- `src/main/ipc/apartados.ipc.js` y `src/main/preload.js`.
- `src/main/shared/apartadoCalendar.js`, `apartadoSeguimiento.js`, `authSession.js` y `validators/apartado.validator.js`.
- `src/main/renderer/pages/Apartados.jsx`, `services/apartados.service.js`, `routes/AppRoutes.jsx` y `context/AuthContext.jsx`.
- `beyou.db.backup-pre-v18-20261123.db`, usado como origen de las copias temporales.

No se encontraron scripts o suites de pruebas del proyecto para Etapa 5.

## 3. Entorno y versiones

| Componente | Versión / dato |
|---|---|
| Electron de la aplicación | 35.7.5 |
| Node embebido en Electron | 22.16.0 |
| ABI de módulos de Electron | 133 |
| better-sqlite3 | 12.11.1 |
| SQLite reportado por better-sqlite3 | 3.53.2 |
| Vite utilizado en el build | 8.3.8 |
| electron-builder utilizado | 26.18.0 |
| Sistema de build | Windows x64 |
| Zona de fecha para pruebas | `America/Costa_Rica` |

Todas las operaciones SQLite de prueba se ejecutaron desde `electron.exe` (Electron 35.7.5). No se usó Node global para cargar `better-sqlite3`; la ejecución de Vite/electron-builder se hizo fuera de las pruebas SQLite.

## 4. Pruebas ejecutadas

Se prepararon dos archivos SQLite temporales, ambos copiados del respaldo previo a v18:

- Base para pruebas funcionales: `%TEMP%\suplidora-etapa5-8661c37d7f674beaa44e9468f316c827\beyou.db`.
- Base limpia para comprobar la cadena de migraciones: `%TEMP%\suplidora-etapa5-8661c37d7f674beaa44e9468f316c827\migrations-only.db`.

La ruta exacta de la carpeta temporal queda indicada para conservar la evidencia de esta ejecución. Las pruebas funcionales crearon dos apartados, seis contactos, una extensión y dos abonos en la copia. La copia limpia para migraciones registró las cinco versiones solicitadas.

El build se ejecutó desde `build-copy`, una copia temporal del código y los recursos. Se generaron tanto el directorio de aplicación como `release\BeYou Setup 1.0.0.exe`; no se usaron los directorios `dist` o `release` del repositorio.

## 5. Resultado individual de cada prueba

### A. Migraciones

| Prueba | Resultado | Evidencia |
|---|---|---|
| Aplicar v18, v19, v20, v21 y v22 en orden | **APROBADA** | El auxiliar registró la secuencia exacta y las cinco versiones en `migraciones`. |
| Compatibilidad de las cinco migraciones | **APROBADA** | Todas ejecutaron sobre la copia limpia v17 sin error. |
| `apartado_contactos` contiene `cliente_id` | **APROBADA** | Presente en `PRAGMA table_info(apartado_contactos)`. |
| Triggers de inmutabilidad presentes | **APROBADA** | 12 triggers esperados presentes para eventos, abonos, extensiones, entregas, detalles de entrega y contactos. |
| `PRAGMA integrity_check` | **APROBADA** | Resultado: `ok` tanto en la copia de migraciones como en la copia funcional final. |
| `PRAGMA foreign_key_check` | **APROBADA** | Cero filas en ambas copias. |

### B. Vencimientos

| Prueba | Resultado | Evidencia |
|---|---|---|
| Crear apartado con fecha conocida y calcular vencimiento | **APROBADA** | Inicio `2026-08-25`, vencimiento `2026-11-25`. |
| Tres meses calendario, fin de mes y año bisiesto | **APROBADA** | `2026-01-31 → 2026-04-30`; `2023-11-30 → 2024-02-29`; `2024-11-30 → 2025-02-28`. |
| No vencido durante el día límite y vencido al día siguiente | **APROBADA** | En Costa Rica, `2026-11-26T05:59Z` aún corresponde al día 25; a `06:00Z` ya corresponde al día 26. |
| Estado persistido/consultado durante el límite y al día siguiente | **APROBADA** | En la copia funcional, vencimiento `2026-11-25`: `RESERVADO`, `vencido=false`; al cambiar el límite a `2026-11-24`, `VENCIDO`, `vencido=true`, con reserva activa. La fixture se revirtió dentro de una transacción. |
| Apartado pagado pendiente de entrega no se marca vencido | **APROBADA** | Estado `PAGADO_PENDIENTE_ENTREGA`, `vencido=false`, reserva activa conservada. |
| Vencido mantiene reservas de inventario | **APROBADA** | Estado `VENCIDO`, una reserva activa y contador reservado del producto sin cambios. |

### C. Extensiones

| Prueba | Resultado | Evidencia |
|---|---|---|
| Vendedor no puede autorizar extensión | **APROBADA** | Repositorio rechazó al usuario vendedor con error de autorización. |
| Administrador puede autorizar extensión | **APROBADA** | La extensión válida fue creada por el administrador de prueba. |
| Rechaza fecha nueva que no sea posterior a hoy y al vencimiento | **APROBADA** | Se rechazó la fecha igual a hoy. En otra fixture con vencimiento futuro `2027-02-25`, se rechazó `2026-11-26` aunque sea posterior a hoy, porque no supera el vencimiento vigente. También se probó una extensión válida posterior a ambos límites. La fixture fue revertida en transacción. |
| Guarda motivo, usuario y fechas anterior/nueva | **APROBADA** | Registro: anterior `2026-11-24`, nueva `2026-11-26`, usuario `1`, motivo `Prueba de extensión`. |
| Extensión inmutable | **APROBADA** | `UPDATE` y `DELETE` rechazados por los triggers. |
| Apartado deja de estar vencido tras una extensión vigente | **APROBADA** | `vencido=false` al consultar después de la extensión. |
| Abono tras extensión vigente | **APROBADA** | Abono de CRC 1 insertado correctamente después de extender. |

### D. Contactos

| Prueba | Resultado | Evidencia |
|---|---|---|
| Administrador puede registrar contactos | **APROBADA** | Se guardaron contactos con los cuatro medios permitidos. |
| Vendedor con permiso puede registrar contactos | **APROBADA** | Usuario `3` registró un contacto con permiso activo. |
| Vendedor sin permiso no puede registrar contactos | **APROBADA** | Usuario `4` rechazado por autorización. |
| Contacto para apartado inexistente | **APROBADA** | Apartado inexistente rechazado. |
| Medios llamada, WhatsApp, visita y otro | **APROBADA** | Los cuatro valores se insertaron y recuperaron. |
| Resultado requerido y límite de 500 caracteres | **APROBADA** | Vacío y 501 caracteres rechazados; 500 aceptados. |
| Observaciones con máximo de 2000 caracteres | **APROBADA** | 2001 rechazados; 2000 aceptados. |
| Cliente, apartado, fecha CR, usuario, medio, resultado y observaciones | **APROBADA** | FK cliente/apartado/usuario verificada; fecha almacenada `2026-11-25 21:13:06`, en la zona indicada. |
| Contactos anteriores siguen consultables | **APROBADA** | `getById` devolvió seis filas de historial para el apartado de prueba. |
| Contactos inmutables | **APROBADA** | `UPDATE` y `DELETE` rechazados por triggers. |

### E. Interfaz y build

| Prueba | Resultado | Evidencia |
|---|---|---|
| Build de producción | **APROBADA** | Vite compiló 289 módulos y electron-builder generó el unpacked y el instalador NSIS; salida 0. |
| Lógica de filtros próximos, vencidos y pagados | **APROBADA** | Ejecución directa de `filtrarApartadosSeguimiento`: próximos `[1,2]`, vencidos `[4]`, pagados pendientes `[5]`. |
| Render visual del historial de contactos | **NO EJECUTADA** | Se probó la consulta del repositorio y los datos devueltos, pero no existe automatización que renderice e inspeccione la pantalla. |
| Presentación condicional de controles según usuario | **NO EJECUTADA** | La autorización de negocio sí se probó; la presentación visual por rol no se ejercitó en una ventana Electron automatizada. |

## 6. Evidencia de resultados y errores

Resumen de migración ejecutado por Electron:

```text
Electron 35.7.5 / Node 22.16.0 / ABI 133 / SQLite 3.53.2
appliedInOrder: migration_v18, migration_v19, migration_v20, migration_v21, migration_v22
cliente_id: true
triggerCount: 12
expectedMissing: []
integrity: ok
foreignKeyViolations: []
```

La verificación de fecha de vencimiento a nivel de repositorio devolvió `RESERVADO / vencido=false` durante `2026-11-25`; al usar vencimiento `2026-11-24`, devolvió `VENCIDO / vencido=true` y `cantidad_reservada=1`. La validación independiente de extensión rechazó `2026-11-26` frente a un vencimiento actual `2027-02-25`.

Resumen de la copia funcional al final:

```text
integrity_check: ok
foreign_key_check: []
apartments: 2
contacts: 6
extensions: 1
payments for apartados: 2
migrations v18-v22: 5
```

Durante una primera consulta auxiliar de diagnóstico se intentó contar una tabla `metodos_pago` que no existe en este esquema; SQLite respondió `no such table: metodos_pago`. Esto ocurrió después de aplicar las migraciones en la copia temporal, no fue un error de migración. Se eliminó esa consulta incorrecta y se repitió la cadena desde una copia limpia; la ejecución final pasó.

La consola de Electron emitió repetidamente `CreateFile: Acceso denegado (0x5)` al iniciar el runtime, pero las tareas auxiliares se ejecutaron y produjeron sus resultados JSON; no alteró los resultados SQLite.

## 7. Integridad de la base de datos de prueba

- Copia limpia de migración: `integrity_check = ok`, `foreign_key_check = []`.
- Copia funcional final: `integrity_check = ok`, `foreign_key_check = []`.
- Ambas copias se originaron en el respaldo previo a v18 y se mantuvieron bajo `%TEMP%`.

## 8. Confirmación de que la base de datos real no fue modificada

No se inició `src/main/main.js` ni se conectó `better-sqlite3` a la base real. El ejecutable Electron cargó `better-sqlite3` únicamente con las rutas de las copias bajo `%TEMP%`.

SHA-256 de `beyou.db` real antes de la prueba: `8F7FEFDF7537E0006AB617C6D3F70E1625721E3D9525439F49B440339368BE61`.  
SHA-256 al finalizar: `8F7FEFDF7537E0006AB617C6D3F70E1625721E3D9525439F49B440339368BE61`.  
**Coinciden.** No se ejecutaron migraciones contra esa base.

La salida de build se escribió dentro de `build-copy` en `%TEMP%`; los directorios `dist` y `release` del proyecto no se usaron como destino.

## 9. Problemas encontrados

- `package.json` no declara scripts de prueba para este módulo.
- `pnpm run build` no pudo iniciar porque el gestor intentó descargar la versión declarada y recibió `fetch failed`; `npm run build` fue rechazado por `devEngines`, que requiere pnpm. Se usaron directamente los ejecutables locales de Vite y electron-builder en la copia temporal.
- La red restringida rechazó la descarga que requería electron-builder (`ECONNREFUSED 127.0.0.1:9`). Con autorización elevada se descargaron los componentes necesarios y el build terminó correctamente.
- Vite emitió avisos sobre la carga de configuración y un chunk minificado de aproximadamente 1 MB. No impidieron el build.
- electron-builder indicó que no hay certificado de firma; la firma se omitió. El instalador se generó, pero no está firmado.
- No se ejecutaron pruebas visuales automatizadas de la interfaz por falta de una suite/herramienta UI preexistente.

## 10. Dictamen técnico

**APROBADA CON OBSERVACIONES.** Las migraciones, integridad SQLite, reglas de vencimiento, extensiones, reservas, abonos, permisos de negocio y contactos pasaron en copias temporales con el runtime Electron/ABI correcto. El build de producción, incluido el instalador NSIS, finalizó correctamente. Quedan pendientes únicamente las dos verificaciones visuales de interfaz marcadas **NO EJECUTADA**; el instalador generado tampoco cuenta con firma digital.

No se avanzó a la Etapa 6 ni se implementaron funcionalidades nuevas.
