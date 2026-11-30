# Referencia técnica — Ticketera El Derecho (UCA)

La guía de instalación, variables de entorno (`ED_DB_*`, `ED_MES_INICIO`, `ED_ALLOW_CLIENT_REPORT`), permisos y reglas FIFO están en [README.md](README.md).

## Archivos y responsabilidades

- `index.html` y `css/styles.css`: formulario único *Generar ticket* (con reintento de adjuntos sobre el mismo ticket), *Portal de tickets* (con 3 KPIs, filtros horizontales con flechas en móvil), tarjetas limpias, *Reporte mensual de horas* (CSV + PDF), drawer del 70 % en escritorio / 100 % en móvil con guardia en línea de cambios sin guardar y conflicto de concurrencia, visor lightbox y modal exclusivo de ajuste de saldo. Contrastes verificados para modo claro y modo oscuro (`assets/karin-oscuro.png` + sello UCA blanco).
- `js/config.js`: catálogo de las 5 áreas de atención, mapa `legacyCategoryMap`, catálogo base de áreas responsables (`Karín`, `Sistemas UCA`, `Biblioteca`), límites de adjuntos y datos semilla en minutos exactos.
- `js/app.js`: sesión por perfil, reintento idempotente de adjuntos en alta y staging atómico en actualizaciones/finalización, motor FIFO en minutos exactos compartido entre portal/tarjetas/reporte, sanitización estricta de datos por rol y exportación CSV/PDF.
- `api/db.php`: sesión estricta, conexión PDO, `canAccessReport()` (habilitado por defecto para `admin` y `el_derecho`), normalización de áreas (`normalizeAreaKey`) y helper `isSystemsTicketRow()`.
- `api/login.php`: inicio, verificación y cierre de sesión con protección contra fuerza bruta y CSRF.
- `api/tickets.php`: alta vinculada al usuario autenticado (`Pendiente de revisión`, sin prioridad ni responsables iniciales), lectura aislada por rol (`el_derecho` nunca recibe notas, motivos internos ni adjuntos internos; `sistemas_uca` solo ve tickets con responsabilidad o derivación a Sistemas UCA sin horas ni correos) y acciones PUT exclusivas para `admin` (`start_maintenance`, `derive_budget`, `update_management`, `add_update`, `cancel_ticket`, `finalize_ticket`, `correct_time`) con concurrencia optimista e idempotencia por `operationKey`.
- `api/adjuntos.php`: carga de imágenes y PDFs (staging atómico para actualizaciones/cierres y carga con reintento controlado en creación) y descarga segura verificando visibilidad y rol en cada `GET`.
- `api/bolsa.php`: endpoint exclusivo para `admin` para ajustes de saldo (`0..30 h`) con auditoría.
- `database.sql` y `.htaccess`: esquema completo e idempotente (`ticketera_actualizaciones`, `ticketera_catalogo_areas`, columnas nuevas en `tickets` y `ticketera_adjuntos`, migración de estados previos) y cabeceras CSP (`script-src 'self'`).
