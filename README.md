# Lodana Agro

Sistema de producción agrícola de la **Finca Experimental Lodana** de la Universidad Laica Eloy Alfaro de Manabí (ULEAM). Usa Next.js, React, Prisma y PostgreSQL.

- **Producción** en `/lodana`. Cultivos, variedades, zonas, áreas, unidades, cosechas, mermas, costos, despachos, disponibilidad y papelera.
- **Consultas públicas** en `/consultas`. Estadísticas agregadas de meses cerrados con umbral mínimo de publicación.
- **Reportes** en `/reportes`. Producción, costos, despachos, consolidado de impacto, reportes semanales y exportaciones en PDF y CSV.
- **Administración** en `/administracion`. Usuarios, roles, sesiones, auditoría, supervisión y automatización de reportes.

## Instalación y actualización

1. Configura `DATABASE_URL`, `DIRECT_URL`, `APP_ORIGIN` y `LODANA_SESSION_SECRET` en `.env`. Usa el origen HTTPS canónico en producción y un secreto aleatorio de al menos 32 caracteres. Para un proxy inverso propio, configura `LODANA_CLIENT_IP_HEADER` con una cabecera que el proxy sobrescriba. En Vercel se usa la cabecera de la plataforma.
2. Instala las dependencias, genera Prisma con `npx prisma generate` y aplica `npm run db:migrate`. En una base de pruebas vacía puedes ejecutar `npm run db:seed` para cargar datos de ejemplo.
3. Ejecuta `npm run dev` para desarrollo. En una instalación nueva, define un PIN aleatorio de 6 a 12 dígitos en `LODANA_PIN_ADMIN`. En la portada, abre **Acceso administrativo** y selecciona **Usar el PIN de configuración inicial**. Las instalaciones con un PIN inicial persistido pueden usarlo para este paso.
4. En **Administración → Usuarios y sesiones**, elige **Configurar cuenta**. Al guardarla, el sistema retira el PIN inicial y cierra sus sesiones. Vuelve a entrar por **Acceso administrativo** con el usuario y PIN de la cuenta creada.

**Registrar usuario** en la portada crea una cuenta de Producción. La administración puede asignar el rol de Reportes al equipo. La cuenta única de administración accede a todas las áreas protegidas y gestiona usuarios y sesiones. En una actualización con varias cuentas administrativas, la migración conserva la activa más antigua (o habilita la más antigua si todas estaban deshabilitadas), convierte las demás a Producción y revoca las sesiones de esas cuentas.

Cada persona usa un usuario único y un PIN de 6 a 12 dígitos almacenado con scrypt. **Mi perfil** muestra cuándo se inició la sesión y su vencimiento a las ocho horas. Desde allí se puede cambiar el PIN o cerrar la sesión. Cambiar el PIN cierra las demás sesiones. Los cambios administrativos de rol, el restablecimiento de PIN y la deshabilitación revocan las sesiones afectadas.

Lodana conserva los despachos, las recepciones históricas y los reportes guardados. Los paneles y reportes nuevos muestran los despachos y las cantidades registradas como recibidas. Una entrega repartida entre varios destinos se registra sin alertas ni saldos pendientes por la cantidad que recibió Agro Market.

## API de integración de cosechas

`POST /api/integrations/agro-market/harvests` requiere una sesión de producción o administración y el mismo origen de la aplicación. El cuerpo JSON contiene de 1 a 50 IDs en `harvestIds`. Usa los identificadores devueltos por `GET /api/harvests`.

Configura `AGRO_MARKET_HARVEST_URL` con la URL HTTPS del receptor y `AGRO_MARKET_HARVEST_TOKEN` con un token Bearer de al menos 32 caracteres. En desarrollo se admite HTTP a localhost. Lodana envía un POST con `Authorization: Bearer <token>`, `Content-Type: application/json` e `Idempotency-Key`. El receptor devuelve un 2xx después de aceptar el lote y debe deduplicar reintentos con esa clave y actualizar cada cosecha por `(source, id)`.

Cada lote incluye `schemaVersion: 1`, `source: "finca-lodana"` y `harvests`. Cada cosecha incluye `id`, `date` (AAAA-MM-DD), `updatedAt` (ISO 8601), `quantity` y `estimatedUnitPriceUsd` como decimales de texto, además de los pares `id` y `name` de cultivo, variedad, área y unidad. Variedad, área y precio pueden ser nulos. El envío no afecta stock ni genera despachos. Una corrección puede exportarse de nuevo seleccionando los mismos IDs. Si la solicitud vence o se rechaza, repite el mismo lote para conservar su clave siempre que sus datos sigan iguales. La API registra el resultado y el usuario en auditoría.

| Resultado | Estado HTTP |
| --- | --- |
| Lote aceptado, devuelve `deliveryId`, `harvestIds` y `sentCount` | 200 |
| Datos inválidos o cosechas no activas | 400 o 404 |
| Integración sin configurar | 503 |
| Receptor inaccesible, rechazo o espera superior a 8 segundos | 502 o 504 |

## Configuración de reportes automáticos

Los reportes automáticos operan en la zona horaria **`America/Guayaquil`**:
- **Semanal operativo (`WEEKLY_OPERATIONAL`)**: períodos cerrados de lunes a domingo.
- **Mensual consolidado (`CONSOLIDATED_IMPACT`)**: meses calendario cerrados.
- **Recuperación tras apagado**: cada ejecución evalúa las últimas `maxBackfillWeeks` semanas cerradas y `maxBackfillMonths` meses cerrados configurados en Administración → Configuración, generando solo los faltantes o reintentando los fallidos, sin crear duplicados gracias a `dedupeKey`.
- Los reportes generados están disponibles en **Reportes → Historial**. Cada PDF presenta las tablas del informe seleccionado como una planilla A4 horizontal con encabezados repetidos y columnas numéricas alineadas. El CSV se puede abrir en Excel.

### Ejecución local (Windows Task Scheduler o cron)
```bash
npm run reports:auto
```
En Windows Task Scheduler, crea una tarea diaria (ej. `00:15` hora Ecuador) ejecutando `node scripts/run-report-automation.mjs` en el directorio del proyecto.

### Pruebas inmediatas sin esperar al cierre de semana o mes
```bash
# Simular una fecha de ejecución específica
node scripts/run-report-automation.mjs --as-of=2026-12-01

# Forzar el cierre automático de un mes calendario específico
node scripts/run-report-automation.mjs --month=2026-10

# Forzar el cierre automático de una semana (lunes a domingo que contiene la fecha)
node scripts/run-report-automation.mjs --week=2026-11-16
```
También puedes ejecutar estos cierres desde **Reportes → Automatización** con perfil `admin`.

### Producción (Vercel / cron externo)
El repositorio incluye `vercel.json` configurado para invocar `/api/cron/reports` diariamente a las `05:15 UTC` (`00:15` Ecuador). Configura `CRON_SECRET` en las variables de entorno de producción de Vercel para que el programador lo envíe automáticamente. Si usas otro programador, envía `Authorization: Bearer <CRON_SECRET>`.

## Verificación y pruebas

```bash
npm run test       # Pruebas unitarias (modelo analítico, auditoría, seguridad PIN, períodos, reglas deterministas, PDF/CSV)
npm run typecheck  # Verificación de tipos TypeScript
npm run build      # Compilación de producción Next.js
```

## Limitaciones conocidas

- Los gráficos incrustados en PDF utilizan trazado vectorial nativo liviano (líneas y barras agrupadas) optimizado para legibilidad en impresión A4; no renderizan capas interactivas del navegador.
- El análisis de impacto es estrictamente descriptivo y determinista; no realiza inferencia causal ni sustituye una evaluación agronómica de campo.
- El cálculo de costo directo por unidad útil excluye los gastos generales no asignados y se omite cuando un mismo cultivo se registra en múltiples unidades incompatibles dentro del período.
- Para la consulta detallada de reglas de producción de Lodana, consulta [PRODUCCION_AGRICOLA.md](PRODUCCION_AGRICOLA.md).
