# Producción agrícola

## Activación

1. Copia `.env.example` a `.env` y configura `DATABASE_URL` y `DIRECT_URL`:
   - **Pruebas locales (base de datos estática):** inicia PostgreSQL 16 local con `pnpm run db:test:start`, aplica migraciones con `pnpm run db:migrate` y carga el conjunto estático de pruebas con `pnpm run db:seed` (o `pnpm run db:seed:reset` para reiniciarlo).
   - **Neon (PostgreSQL serverless):** asigna la cadena *pooled* (`-pooler...neon.tech?sslmode=require`) en `DATABASE_URL` y la cadena *direct* (sin `-pooler`) en `DIRECT_URL`, luego ejecuta `pnpm exec prisma generate` y `pnpm run db:migrate`.
2. Configura el secreto de sesión, el origen de la aplicación y el acceso administrativo inicial según el [README](README.md#instalación-y-actualización).
3. Ejecuta `pnpm run build`. El acceso desplegado usa HTTPS y una cookie de sesión de ocho horas revocable en la base de datos. Los intentos de ingreso se limitan por cuenta y cliente en ventanas de 15 minutos.

La auditoría identifica la cuenta que realiza cada operación nueva y conserva el perfil de las operaciones anteriores. Los historiales conservan las referencias a unidades, cultivos, variedades y áreas. Al desactivar un cultivo, sus cosechas siguen en el historial y sus existencias salen del catálogo de despacho hasta que se reactive. La papelera permite restaurar registros durante 60 días.

## Despachos e historial de entregas

Lodana registra despachos y descuenta sus asignaciones del saldo disponible. Los informes se consultan desde el despacho. Las cantidades de recepciones históricas se conservan y las salidas repartidas entre varios destinos se muestran sin alertas de faltantes. La integración transmite cosechas a Agro Market. [API de integración](README.md#api-de-integración-de-cosechas).

## Resumen analítico y Consultas públicas

- **Resumen** agrupa los movimientos mensuales en PostgreSQL. Selecciona el período, el cultivo y la unidad. Los indicadores suman solo las cantidades de la unidad elegida. Las comparaciones porcentuales requieren cobertura mensual equivalente y períodos cerrados.
- La producción útil descuenta las mermas aplicables de cada cosecha de origen. El gráfico de mermas usa la fecha de registro de la pérdida. Los despachos y las recepciones históricas se agrupan por su propia fecha. Las recepciones usan la hora de Ecuador.
- La estacionalidad exige al menos dos años calendario completos y consistencia entre años. Para la previsión se requieren 24 meses cerrados consecutivos con registros por cultivo y unidad. El modelo pondera los mismos meses de los dos años anteriores y ajusta por la mediana de sus doce variaciones interanuales. Los rangos usan errores retrospectivos del mismo horizonte cuando hay al menos seis observaciones para estimarlos. El registro mensual permite evaluar continuidad y deja abierta la cobertura real de cada mes.
- **Consultas** se abre desde inicio sin PIN. `/api/public-analytics` publica meses cerrados y excluye celdas con menos de tres registros por indicador, cultivo y unidad. También reserva la producción útil cuando su diferencia con la cosechada revelaría una merma poco frecuente. Las comparaciones y previsiones públicas usan los valores publicados. Los motivos de pérdida detallados se consultan desde el Resumen interno.

## Panel administrativo y Centro de reportes automáticos

- **Administración (`/administracion`)** requiere la cuenta única de administración. Permite consultar despachos e informes, verificar la integridad de datos, gestionar usuarios y sesiones, revisar la auditoría y configurar la institución y los reportes.
- **Reportes (`/reportes`)** requiere perfil `queries` o `admin`. Permite generar vistas previas y reportes guardados (Producción agrícola, Costos de producción, Despachos y recepciones, Consolidado de productividad y análisis de impacto, y Semanal operativo), consultar el historial diferenciando reportes automáticos y manuales, y descargar en **PDF institucional** o **CSV**.
- **Automatización**: usa `America/Guayaquil`, genera reportes semanales (lunes a domingo) y mensuales (meses calendario cerrados) evitando duplicados mediante `dedupeKey` y recuperando períodos pendientes tras apagados del servidor. Configurable mediante `CRON_SECRET`, `GET/POST /api/cron/reports`, `vercel.json` o `npm run reports:auto`. Consulta `README.md` para detalles completos.
