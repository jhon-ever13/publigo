# PubliGo · Diagnóstico, avances y propuesta para el equipo

**3 de diciembre de 2026.** Revisión del monorepo a partir de `1ef5801`. PubliGo es el nombre de producto. En el repositorio, los paquetes y recursos de Cloudflare conservan el nombre técnico AnunciaEdge.

## Qué problema resuelve

Una persona que busca empleo en su distrito debería poder encontrar una convocatoria mientras recibe postulaciones y dejar de verla al cerrarse el plazo. Lo mismo ocurre con un alquiler ocupado, una actividad que terminó o un comunicado urgente que perdió vigencia. La propuesta es trasladar esos avisos de la calle a un catálogo local que indique **dónde aplica cada aviso y hasta cuándo sirve**.

La cobertura inicial aprovecha las cinco ubicaciones del proyecto de Ayacucho. Un organizador puede publicar hoy una actividad que se anuncie mañana de 08:00 a 18:00, hora de Perú. Una vez aprobada, entra al catálogo a las 08:00. Desde las 18:00 sale de las búsquedas y queda disponible en el historial del organizador.

## Diagnóstico antes de los cambios

| Área | Qué ya existía | Qué faltaba o fallaba |
| --- | --- | --- |
| Publicación | La PWA React tenía formulario, vista previa, compresión de fotos y cuenta del anunciante. Hono recibía JSON o formularios, D1 guardaba el aviso y R2 las imágenes. | El formulario y el contrato compartido carecían de inicio y fin. Precio y WhatsApp dificultaban publicar un comunicado sin transacción. |
| Datos y estados | D1 conservaba usuarios, anuncios, pedidos, campañas, coincidencias y decisiones de moderación. Pausa, cierre, venta y pedidos aceptados ya tenían reglas propias. | El estado `expired` servía también para cierres y ventas. Faltaba distinguir vencimiento natural, decisión del anunciante y aprobación del contenido. |
| Fechas | Las campañas destacadas tenían duración y un Workflow de vencimiento. | Vencer el destaque solo cambiaba `is_featured`. El aviso común podía seguir visible indefinidamente. La comparación entre fechas ISO y texto de SQLite también afectaba a campañas superpuestas. |
| Búsqueda | Había catálogo paginado, filtros por distrito y categoría, búsquedas guardadas y búsqueda semántica. | Listado y detalle confiaban en el estado o copias en caché. La PWA también reutilizaba respuestas antiguas. Un distrito desconocido podía ampliar la consulta y el buscador local solo daba preferencia al distrito solicitado. |
| Moderación y acceso | La cola evaluaba contenido; administración permitía revisión humana. Existían autenticación, comprobaciones de propiedad y Turnstile. | Una edición podía conservar la aprobación del texto anterior. Una entrega atrasada podía reactivar un aviso. Una foto pendiente era accesible por su URL y el Worker administrativo confiaba en el perímetro de Access. |
| Interfaz | El anunciante podía gestionar ofertas y solicitudes, pausarlas y marcarlas cerradas o vendidas. | Faltaban el contador, la programación, la renovación y el historial de cambios. Las categorías favorecían servicios y comercio. La interfaz administrativa también anuncia acciones de cuentas cuyas rutas siguen pendientes. |

El esquema y los contratos compartidos permiten hacer el cambio sin introducir otra base, otro servidor ni otro sistema de cuentas. Los controladores son las rutas Hono. Las reglas de estado y las tareas asíncronas viven en la API. [Esquema inicial](apps/api/migrations/0001_initial.sql) · [Pedidos y cierres](apps/api/migrations/0003_market_orders.sql) · [Contratos compartidos](packages/shared/src) · [Mapa original de arquitectura](03_diseno_y_arquitectura_c4.md)

## Plan aplicado y avances en esta entrega

| Orden | Cambio implementado | Motivo técnico |
| --- | --- | --- |
| 1. Modelo | Se añadieron inicio, fin, aprobación independiente, revisión de contenido e historial de transiciones. Se migran los avisos existentes conservando sus identificadores y relaciones. | Permite distinguir editar, programar, vencer, cerrar, vender y renovar un mismo aviso. [Migración de vigencia](apps/api/migrations/0004_ad_lifecycle.sql) |
| 2. Backend | El Worker ejecuta cada minuto la activación y la expiración en D1. Recupera revisiones pendientes de envío a la cola. Una decisión de moderación se aplica a una revisión específica y queda registrada junto con la transición. | Funciona con el navegador cerrado. Un reintento de la versión anterior pierde efecto después de editar. [Servicio de vigencia](apps/api/src/services/adLifecycle.ts) · [Consumidor](apps/api/src/queues/adModerationConsumer.ts) · [Configuración del cron](apps/api/wrangler.toml) |
| 3. Catálogo | La vista `public_ads` exige aprobación, disponibilidad y `inicio ≤ ahora < fin`. Listado, totales, resultados semánticos, coincidencias y nuevas interacciones consultan esa regla. Las fotos privadas requieren autorización. | Un retraso del cron no prolonga la visibilidad. Se retiró la caché de respuestas públicas de anuncios. KV sigue disponible para el cálculo costoso de búsquedas semánticas. [Rutas de anuncios](apps/api/src/routes/ads.ts) · [Búsqueda](apps/api/src/routes/search.ts) · [PWA](apps/web/vite.config.ts) |
| 4. Experiencia | El formulario admite inicio inmediato o programado, duración en días o fin explícito. Se priorizaron eventos, empleos, alquileres, servicios, promociones, urgencias y comunicados. Las categorías anteriores siguen disponibles. Se puede publicar con fotos y distrito sin teléfono ni precio. | Los avisos de la calle tienen lugar en el catálogo junto con las ofertas y solicitudes existentes. El contador usa el fin de la API y sincroniza el tiempo con `X-Server-Time`. [Formulario](apps/web/src/components/PublishModal.tsx) · [Reloj y zona horaria](apps/web/src/lib/publicationTime.ts) |
| 5. Gestión del anunciante | Mis publicaciones muestra programados, vigencia, pausa, historial y renovación de vencidos elegibles. Los pedidos ya aceptados conservan su flujo. El cierre definitivo conserva el motivo de venta o resolución. | El propietario puede retirar un aviso y consultar después lo sucedido. Una compra previa puede completarse aunque el aviso haya salido del catálogo. [Mis publicaciones](apps/web/src/components/MyPublications.tsx) · [Pedidos](apps/api/src/routes/orders.ts) |

## Reglas que debe conocer el equipo

- **Moderación.** Un aviso nuevo empieza en revisión. Una aprobación antes del inicio da como resultado «Programado». Editar texto, categoría, distrito o importe vuelve a someter el contenido a revisión. Una pausa previa se conserva al aprobar. Si el servicio remoto de moderación falla, la revisión queda pendiente para un reintento.
- **Reloj.** La API recibe fechas ISO 8601 con zona explícita y guarda instantes UTC. La web recoge y presenta hora peruana. El contador informa al lector. D1 decide si el aviso se puede entregar. Cloudflare ejecuta el cron en UTC. [Cron Triggers de Cloudflare](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- **Compatibilidad.** Como decisión de esta entrega, una creación sin fechas empieza al recibirla y dispone de 30 días. Los registros abiertos previos reciben un plazo de transición de 30 días desde la migración para fechas de creación normales. Los rechazados o pausados conservan su restricción. Los cierres históricos conservan su estado. El primer evento histórico es «Migrado»; el sistema anterior no registraba todas las transiciones.
- **Renovación.** La interfaz ofrece 30 días desde la renovación de un aviso vencido naturalmente y aprobado. La API admite una duración entera positiva y exige el vencimiento anterior observado. Dos solicitudes simultáneas sobre ese mismo plazo producen una sola renovación. Un aviso vendido, cerrado o sin aprobación queda fuera de esa operación.
- **Campañas.** Pagar un destaque solo cambia la prioridad de un aviso visible. No prorroga su fecha de fin. La publicación temporal funciona también sin pagos, IA de redacción ni chat.

## Contrato para integrar otras interfaces

| Operación | Entrada o respuesta relevante |
| --- | --- |
| `POST /api/ads` | Sesión de anunciante. Admite `startsAt` y uno entre `expiresAt` y `durationDays`. Fechas sin zona, intervalos invertidos o ya terminados devuelven 400. |
| `GET /api/ads?district=Huamanga&category=Avisos%20urgentes` | Devuelve solo avisos públicos vigentes. Un distrito desconocido devuelve 400. Cada aviso incluye `startsAt`, `expiresAt`, `status` y `moderationStatus`. |
| `GET /api/ads/mine` | Incluye los estados privados del propietario, con las mismas fechas y el estado efectivo al momento de lectura. |
| `PATCH /api/ads/:id` | Acepta cambios de contenido o una petición de pausa o reanudación. Al reanudar, el estado efectivo depende de la moderación y del calendario. |
| `POST /api/ads/:id/renew` | Ejemplo de cuerpo: `{"expectedExpiresAt":"2026-12-04T23:00:00.000Z","durationDays":7}`. Una renovación incompatible con el estado actual devuelve 409. |
| `GET /api/ads/:id/history` | Devuelve eventos del más reciente al más antiguo, con estado y fechas anteriores y nuevas. Acceso del propietario o administrador. |

## Verificación y adopción

**Resultado local.** Pasaron las 13 pruebas del Worker y el chequeo de tipos del monorepo. Se generó la PWA durante el desarrollo. El último ajuste de la web, que resuelve imágenes cuando la API usa otro dominio y actualiza los rechazados al vencer, pasó el chequeo de tipos; su empaquetado final queda pendiente. La prueba de expiración invoca la rutina que utiliza el evento programado del Worker. La ejecución del cron en la cuenta de Cloudflare y la validación con usuarios en Ayacucho quedan para staging y el piloto.

1. **Desarrollo.** Con las dependencias del repositorio instaladas, ejecutar `npm run db:migrate:local`. Para trabajar con ejemplos, ejecutar después `npm run db:seed:local`. Iniciar `npm run dev:api` y `npm run dev:web` en terminales distintas. Las cuentas demo están en una semilla local separada de las migraciones desplegables. [Scripts](package.json) · [Semilla local](apps/api/seeds/local.sql)
2. **QA.** Ejecutar `npm run typecheck`, `npm test` y `npm run build`. La suite verifica los límites exactos de inicio y fin, el desfase del cron, moderación atrasada, edición de contenido aprobado, fotos privadas y renovación concurrente. También ejercita chat, catálogo, campañas y analítica. La migración se comprobó adicionalmente sobre cinco avisos anteriores con pausa, venta y un pedido aceptado. [Pruebas del Worker](apps/api/test/anunciaedge.qa.test.ts)
3. **Producto.** Validar con anunciantes locales si 30 días funciona como plazo predeterminado y de renovación. Verificar que alguien pueda publicar una convocatoria sin precio, encontrarla por distrito y entender cuándo deja de aceptar respuestas. Conservar los distritos existentes hasta contar con evidencia de demanda para ampliar cobertura.
4. **Operación en staging.** Revisar cuentas demo previamente creadas; mover la semilla protege instalaciones nuevas y las cuentas ya creadas requieren revisión. Configurar bindings y secretos reales, el dominio de equipo y la audiencia de Cloudflare Access. La cuenta moderadora usa el mismo correo en PubliGo y Access. Comprobar el cron con un anuncio de vigencia corta y sesión cerrada; observar D1, consultas anónimas y eventos del historial. [Configuración](apps/api/wrangler.toml) · [Validación de Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

## Propuestas pendientes

| Responsable sugerido | Decisión o trabajo pendiente | Evidencia para darlo por resuelto |
| --- | --- | --- |
| Producto y UX | Revisar con usuarios las categorías históricas que se solapan con las nuevas y el lenguaje comercial de las pantallas heredadas. | Una persona publica un evento, empleo o comunicado y otra lo encuentra usando categoría y distrito. |
| Backend y seguridad | Revisar la privacidad del chat existente. Las conversaciones están organizadas por anuncio y los usuarios autenticados que acceden a un anuncio público comparten sala. | Definición acordada de participantes y pruebas de autorización antes de presentar el chat como conversación privada entre dos personas. |
| Operación y QA | Medir en staging lecturas de D1, duración de la tarea programada y retraso de moderación con datos representativos. Verificar PWA instalada y acceso remoto de moderadores. | Evidencia del cambio de estado con navegador cerrado, del coste de lectura y de la retirada inmediata en búsquedas y detalle. Las cifras del emulador son locales. |
| Equipo de integraciones | Google y pagos reales tienen una propuesta separada. La pantalla actual crea órdenes de campaña y el checkout del proveedor sigue pendiente. | Retomar esas integraciones cuando el equipo las priorice, con validación del proveedor y pruebas de extremo a extremo. [Propuesta existente](docs/integraciones-google-pagos.md) |
