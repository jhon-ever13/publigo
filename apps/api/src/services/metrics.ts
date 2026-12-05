import { calculateCtr, type AdAnalyticsDTO } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';

export interface AdMetricEvent {
  adId: string;
  eventType: 'impression' | 'click' | 'contact';
  district?: string;
  latencyMs?: number;
}

export interface PlatformMetricEvent {
  eventType: 'rate_limited' | 'ai_enhance' | 'ai_draft' | 'ai_moderation' | 'semantic_search';
  route: string;
  district?: string;
  value?: number;
}

// Agregador ligero en memoria solo como respaldo de consulta en entorno local (`wrangler dev` / Vitest)
// donde la API SQL remota de Cloudflare Analytics Engine no está conectada.
// En producción todas las métricas se escriben y consultan desde `AD_METRICS` (Analytics Engine).
const localMetricFallback = new Map<
  string,
  { impressions: number; clicks: number; contacts: number }
>();

export function resetLocalMetricsForTests(): void {
  localMetricFallback.clear();
}

/**
 * Registra eventos de negocio en Cloudflare Analytics Engine sin escribir en D1 ni KV (RF-10, HU-03, CP-07).
 */
export function trackAdMetric(env: Bindings, event: AdMetricEvent): void {
  if (env.AD_METRICS) {
    try {
      env.AD_METRICS.writeDataPoint({
        indexes: [event.adId],
        blobs: [event.eventType, event.district ?? 'Huamanga', env.ENVIRONMENT],
        doubles: [1, event.latencyMs ?? 0],
      });
    } catch {
      // No bloquear la petición del usuario si falla telemetría
    }
  }

  if (env.ENVIRONMENT === 'dev' || env.ENVIRONMENT === 'test') {
    const entry = localMetricFallback.get(event.adId) ?? {
      impressions: 0,
      clicks: 0,
      contacts: 0,
    };
    if (event.eventType === 'impression') entry.impressions += 1;
    if (event.eventType === 'click') entry.clicks += 1;
    if (event.eventType === 'contact') entry.contacts += 1;
    localMetricFallback.set(event.adId, entry);
  }
}

export function trackPlatformMetric(env: Bindings, event: PlatformMetricEvent): void {
  if (!env.AD_METRICS) return;
  try {
    env.AD_METRICS.writeDataPoint({
      indexes: [event.route],
      blobs: [event.eventType, event.district ?? 'global', env.ENVIRONMENT],
      doubles: [event.value ?? 1],
    });
  } catch {
    // Non-blocking telemetry
  }
}

/**
 * Consulta impresiones, clics, contactos y CTR desde la API SQL de Cloudflare Analytics Engine.
 * Si no hay credenciales de API configuradas (local/test), retorna el agregador de respaldo local.
 */
export async function queryAdAnalytics(
  env: Bindings,
  adId: string,
  periodDays = 30,
): Promise<AdAnalyticsDTO> {
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN && env.ENVIRONMENT !== 'test') {
    const safeAdId = adId.replace(/[^a-zA-Z0-9_-]/g, '');
    const sql = `
      SELECT
        blob1 AS event_type,
        SUM(double1 * _sample_interval) AS total
      FROM anunciaedge_metrics
      WHERE index1 = '${safeAdId}'
        AND timestamp >= NOW() - INTERVAL '${Math.min(90, Math.max(1, periodDays))}' DAY
      GROUP BY blob1
    `;

    try {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/analytics_engine/sql`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
            'Content-Type': 'text/plain',
          },
          body: sql,
        },
      );

      if (response.ok) {
        const json = (await response.json()) as {
          data?: Array<{ event_type: string; total: number }>;
        };
        let impressions = 0;
        let clicks = 0;
        let contacts = 0;

        for (const row of json.data ?? []) {
          const val = Math.round(Number(row.total ?? 0));
          if (row.event_type === 'impression') impressions = val;
          if (row.event_type === 'click') clicks = val;
          if (row.event_type === 'contact') contacts = val;
        }

        return {
          adId,
          impressions,
          clicks,
          contacts,
          ctr: calculateCtr(impressions, clicks),
          periodDays,
          source: 'analytics_engine',
        };
      }
    } catch {
      // Fallback below
    }
  }

  const local = localMetricFallback.get(adId) ?? { impressions: 0, clicks: 0, contacts: 0 };
  return {
    adId,
    impressions: local.impressions,
    clicks: local.clicks,
    contacts: local.contacts,
    ctr: calculateCtr(local.impressions, local.clicks),
    periodDays,
    source: 'local_fallback',
  };
}
