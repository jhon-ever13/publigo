# Fase 6: Despliegue, Observabilidad y Mantenimiento — AnunciaEdge

**Proyecto:** AnunciaEdge (Stack 100% Cloudflare)  
**Entornos:** Local (`wrangler dev`) → Staging (`--env staging`) → Producción (`--env production`)

---

## 1. Pipeline de Despliegue Continuo (CI/CD)

Cada cambio aprobado en la rama principal ejecuta un flujo automatizado con GitHub Actions y Wrangler:

```mermaid
flowchart LR
    PR["Pull Request"] --> LINT["Lint + TypeCheck + Vitest"]
    LINT --> MIG["Migración D1 (Staging)"]
    MIG --> STG["Despliegue Staging (Workers + Pages)"]
    STG --> E2E["Smoke Tests (Turnstile + Match + Chat)"]
    E2E --> PROD["Despliegue Producción (Gradual)"]
    PROD --> OBS["Monitoreo (Observability + Analytics Engine)"]
```

### Comandos clave de operación con Wrangler

```bash
# 1. Aplicar migraciones SQL en D1 (producción)
npx wrangler d1 migrations apply anunciaedge-db --remote

# 2. Desplegar Worker API, Durable Objects, Queues y Workflows
npx wrangler deploy --env production

# 3. Desplegar frontend PWA en Cloudflare Pages
npx wrangler pages deploy apps/web/dist --project-name anunciaedge-web
```

## 2. Observabilidad y Monitoreo en Producción

- **Logs y trazas en vivo:** Activar **Workers Observability** para inspeccionar latencia por ruta, tasas de error HTTP `5xx` y excepciones en consumidores de Queues y Workflows ([Workers Best Practices](https://developers.cloudflare.com/workers/best-practices/)).
- **Telemetría de negocio y plataforma:** Registrar en **Analytics Engine** métricas por ruta (latencia, errores `429`, tokens consumidos de IA, impresiones y clics) sin saturar D1.
- **Recuperación ante desastres (D1 Time Travel):** Aprovechar la recuperación a un punto en el tiempo (*point-in-time recovery*) nativa de [Cloudflare D1](https://www.cloudflare.com/products/d1/) para restaurar datos ante errores humanos o migraciones fallidas.

## 3. Control de Costos y Gobierno en Cloudflare

Para que el proyecto sea sostenible para MYPES de Ayacucho bajo el plan Free o Workers Paid (`$5 USD/mes` base), se aplican estas reglas operativas:

| Servicio | Riesgo de sobrecosto | Política de control |
| :--- | :--- | :--- |
| **Durable Objects** | Facturación por duración en conexiones inactivas | Usar **WebSocket Hibernation API** obligatoriamente. |
| **Workers AI** | Abuso de endpoints públicos de mejora de texto | Exigir JWT + Turnstile + Rate Limiting por usuario/IP. |
| **Workers KV** | Escrituras frecuentes (10x más costosas que lecturas) | Usar KV solo para catálogos y destacados con TTL definido. |
| **Cloudflare R2** | Subidas multiparte abandonadas o imágenes sin comprimir | Comprimir en cliente (WebP) y configurar regla de expiración de cargas incompletas. |
| **Workflows** | Granularidad excesiva de pasos | Agrupar lógica trivial y reservar pasos duraderos solo para I/O, esperas y reintentos. |

## 4. Plan de Mantenimiento Evolutivo

- **Mantenimiento correctivo:** Reversión inmediata de versiones en Cloudflare Workers (*gradual deployments / rollbacks*) ante anomalías en tasas de error.
- **Mantenimiento adaptativo:** Actualización periódica de `compatibility_date` en `wrangler.toml` y evaluación de nuevos modelos abiertos en [Workers AI](https://developers.cloudflare.com/workers-ai/) para mejorar el *matching* en español regional (incluyendo términos locales de Ayacucho).
- **Mantenimiento evolutivo (Fase 2):** Incorporación de verificación de identidad para MYPES formales, soporte bilingüe (español / quechua chanka en categorías clave) y pasarela automatizada de cobros con Yape/Plin.
