# Ticketera de mantenimiento de El Derecho UCA

Portal de soporte, seguimiento y control mensual de horas para El Derecho — Pontificia Universidad Católica Argentina, operado por Karín.

## Pantallas principales

1. **Generar ticket (Personal UCA):** formulario en una sola pantalla con asunto, área de atención (5 áreas con ícono y descripción), descripción de la solicitud y capturas opcionales (botón **Adjuntar imagen**, arrastrar y soltar, o `Ctrl + V`). La identidad (`Solicitado por`) siempre proviene de la cuenta autenticada en el servidor. Si falla algún adjunto al enviar, conserva el formulario, identifica el archivo pendiente y reintenta sobre el mismo ticket asignado sin duplicarlo.
2. **Portal de tickets:** vista compartida con selector de mes contable (afecta únicamente el resumen de horas; no filtra tickets ni contadores activos), barra FIFO de la bolsa mensual de 30 horas con tooltip informativo (`ⓘ`), 3 indicadores (*Saldo mensual disponible*, *Tickets activos*, *Críticos y altos abiertos*), filtros horizontales (*Todos*, *Pendientes de revisión* con contador solo para Karín, *Crítica*, *Alta*, *Normal*, *Baja*, *En curso*, *Resueltos*, *Sistemas UCA (AWS)*) y buscador por número, asunto, solicitante y estado. En móvil, la barra de filtros se desplaza horizontalmente con flechas `<` / `>` e indicación visual sin apilar ni achicar pestañas.
3. **Tarjetas y drawer (70 % escritorio / 100 % móvil):**
   - **Karín (`admin`):** revisa solicitudes *Pendiente de revisión* dentro del drawer (*Dentro del mantenimiento* con prioridad y áreas responsables del catálogo extensible, o *Requiere presupuesto aparte* con área de derivación y motivo público); gestiona estado (*En ejecución* / *En espera*), prioridad, área de atención y responsables en **Guardar gestión**; registra avances públicos o internos con adjuntos y tiempo en horas/minutos en **Guardar actualización**; gestiona cierres en línea (**Cancelar ticket**, **Finalizar ticket**) y realiza correcciones auditadas de registros de tiempo (**Corregir registro**).
   - **Personal UCA (`el_derecho`):** vista de solo lectura con información de solicitud, primera respuesta, descripción, imágenes públicas (`Ver` / `Descargar`), historial público ordenado del más reciente al más antiguo y total de horas acumuladas.
4. **Reporte mensual de horas:** selector de período y exportaciones **CSV** y **PDF** integrados en el encabezado del reporte, 7 indicadores de solo lectura y detalle mensual por trabajo registrado (conservando área y responsables históricos de cada tarea y mostrando el estado actual del ticket; las notas internas con tiempo figuran como *Trabajo de soporte registrado* sin exponer texto ni archivos privados). Incluye modal **Ajuste de saldo** exclusivo para Karín (`admin`).

## Vista local / GitHub Pages (sin servidor PHP)

Al abrir `index.html` desde `file://`, un hosting estático (`*.github.io`) o con `?preview=local`, funciona en modo interactivo local usando datos semilla de `js/config.js` y `localStorage`, con selector de perfil (*Karín*, *Personal UCA*, *Sistemas UCA*) en la barra superior para probar ambos perfiles con el mismo aislamiento de privacidad. También está disponible `sim.html` para visualizar en simultáneo o por separado las vistas de **Personal UCA** (`role=el_derecho`) y **Gestión Karín** (`role=admin`) sin selector de perfiles dentro de cada portal. En servidor PHP/HTTPS exige siempre inicio de sesión por cuenta habilitada.

## Versión compartida (Servidor PHP 8.1+ y MySQL/MariaDB)

Requiere PHP 8.1 o posterior con PDO MySQL, extensión `fileinfo`, sesiones y MySQL o MariaDB con InnoDB, servido por HTTPS (excepción HTTP solo en loopback local).

1. **Base de datos:** importar o actualizar ejecutando `database.sql` (es idempotente y migra estados y columnas previas conservando registros históricos).
2. **Variables de entorno PHP:** configurar `ED_DB_NAME`, `ED_DB_USER`, `ED_DB_PASSWORD` (y opcionalmente `ED_DB_HOST`, `ED_DB_PORT`).
3. **Vigencia contractual:** configurar `ED_MES_INICIO` en formato `AAAA-MM` (12 períodos mensuales desde ese mes).
4. **Acceso al reporte para UCA:** habilitado por defecto para `admin` y `el_derecho` (`ED_ALLOW_CLIENT_REPORT=1`). Para restringirlo solo a administración, definir `ED_ALLOW_CLIENT_REPORT=0`.
5. **Cuentas:** aprovisionar cada usuario en `usuarios` con contraseña `password_hash()` y rol `admin`, `el_derecho` o `sistemas_uca`.
6. **Publicación:** subir `index.html`, `css/`, `js/`, `assets/`, `api/` y `.htaccess`. Mantener `database.sql`, `sim.html` y documentación fuera de la raíz pública web en producción.

### Actualización de una instalación existente

Aplicar `database.sql` antes de actualizar el PHP. El reporte conserva los partes anteriores y suma las intervenciones nuevas. Cuando solo hay un total histórico, la migración utiliza el valor anterior registrado en la auditoría si la caché ya cambió. Revisar contra un respaldo los totales sobrescritos que carezcan de partes y auditoría.

Los estados históricos sin evidencia suficiente conservan su rótulo para revisión de Karín. Los trabajos realizados por presupuesto aparte siguen fuera de la bolsa. Para identificar los casos pendientes de conciliación:

```sql
SELECT id, estado FROM tickets
WHERE estado NOT IN ('Pendiente de revisión', 'En ejecución', 'En espera',
                     'Finalizado', 'Cancelado', 'Derivada para presupuesto');
```

## Reglas de cálculo FIFO de horas

- La bolsa mensual agrega **30 h** (almacenadas en minutos exactos) y recibe hasta **30 h** no utilizadas de la bolsa del mes anterior.
- Se consumen primero las horas trasladadas (vencen al finalizar el mes y nunca vuelven a trasladarse) y luego las 30 h del mes actual.
- Si el consumo excede la bolsa disponible, el saldo queda en `0 h` y la diferencia figura como *Excedente pendiente de aprobación*, sin trasladar deuda ni aprobar automáticamente.
- Las derivaciones para presupuesto aparte se cierran sin prioridad ni horas (`No aplica`).
- Cada corrección de tiempo (`Corregir registro`) exige motivo interno obligatorio, conserva auditoría, muestra evento neutro a la UCA y recalcula saldos desde el primer mes afectado.
