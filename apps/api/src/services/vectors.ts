import { SEMANTIC_MATCH_THRESHOLD, type AdCategory, type AdType, type AyacuchoDistrict } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';
import { cosineSimilarity, generateEmbedding, generateLocalSemanticVector } from './ai.js';
import { getSearchEmbedding } from './cache.js';
import type { AdRow } from '../routes/ads.js';

export interface VectorMatchHit {
  id: string;
  score: number;
}

export interface UpsertVectorPayload {
  id: string;
  values: number[];
  metadata: {
    type: AdType;
    district: AyacuchoDistrict;
    category: AdCategory;
  };
}

/**
 * Inserta o actualiza el vector semántico del anuncio en Cloudflare Vectorize (`AD_VECTORS`).
 */
export async function upsertAdVector(env: Bindings, payload: UpsertVectorPayload): Promise<void> {
  if (env.AD_VECTORS && env.AI_MODE === 'cloudflare') {
    try {
      await env.AD_VECTORS.upsert([
        {
          id: payload.id,
          values: payload.values,
          metadata: payload.metadata,
        },
      ]);
      return;
    } catch {
      // Fallback silencioso en modo local sin índice remoto
    }
  }
}

/**
 * Busca coincidencias semánticas usando Cloudflare Vectorize en producción, o evaluando
 * similitud coseno local contra anuncios activos en D1 cuando `AI_MODE === 'local_fallback'`.
 */
export async function querySemanticAds(
  env: Bindings,
  options: {
    text: string;
    targetType?: AdType;
    district?: AyacuchoDistrict;
    category?: AdCategory;
    excludeAdId?: string;
    minScore?: number;
    topK?: number;
    cacheQueryEmbedding?: boolean;
  },
): Promise<VectorMatchHit[]> {
  const topK = options.topK ?? 10;
  const minScore = options.minScore ?? 0.35;
  const where: string[] = [];
  const bindings: string[] = [];
  for (const [field, value] of Object.entries({
    type: options.targetType, district: options.district, category: options.category,
  })) {
    if (value) {
      where.push(`${field} = ?`);
      bindings.push(value);
    }
  }
  if (options.excludeAdId) {
    where.push('id != ?');
    bindings.push(options.excludeAdId);
  }

  if (env.AD_VECTORS && env.AI_MODE === 'cloudflare') {
    try {
      const filter: Record<string, string> = {};
      if (options.targetType) filter.type = options.targetType;
      if (options.district) filter.district = options.district;
      if (options.category) filter.category = options.category;

      const queryVector = options.cacheQueryEmbedding
        ? await getSearchEmbedding(env, options.text)
        : await generateEmbedding(env, options.text);
      const result = await env.AD_VECTORS.query(queryVector, {
        topK: Math.min(100, topK * 3),
        returnMetadata: 'none',
        filter: Object.keys(filter).length > 0 ? filter : undefined,
      });

      const candidates = result.matches.filter((m) => m.score >= minScore);
      if (candidates.length) {
        const ids = candidates.map((m) => m.id);
        const filters = [...where, `id IN (${ids.map(() => '?').join(',')})`];
        const available = await env.DB.prepare(`SELECT id FROM public_ads WHERE ${filters.join(' AND ')}`)
          .bind(...bindings, ...ids).all<{ id: string }>();
        const visible = new Set(available.results.map((r) => r.id));
        const hits = candidates.filter((m) => visible.has(m.id)).slice(0, topK);
        if (hits.length) return hits.map((m) => ({ id: m.id, score: Number(m.score.toFixed(4)) }));
      }
    } catch {
      // Fallback abajo si Vectorize remoto no está accesible en local
    }
  }

  // Fallback local 100% emulable sobre D1 para `wrangler dev` y Vitest (CP-04)
  const queryVector = generateLocalSemanticVector(options.text);
  const rows = await env.DB.prepare(
    `SELECT id, title, description, category, district, type
     FROM public_ads
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY created_at DESC, id
     LIMIT 200`,
  )
    .bind(...bindings)
    .all<Pick<AdRow, 'id' | 'title' | 'description' | 'category' | 'district' | 'type'>>();

  const scored: VectorMatchHit[] = [];
  for (const row of rows.results ?? []) {
    const candidateText = `${row.title} ${row.description} ${row.category} ${row.district}`;
    const candidateVec = generateLocalSemanticVector(candidateText);
    let score = cosineSimilarity(queryVector, candidateVec);

    // Bonificación geográfica ligera cuando coincide el distrito de Ayacucho
    if (options.district && row.district === options.district) {
      score = Math.min(0.99, score + 0.08);
    }

    if (score >= minScore) {
      scored.push({ id: row.id, score: Number(score.toFixed(4)) });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export async function findOppositeMatchesForAd(
  env: Bindings,
  ad: {
    id: string;
    type: AdType;
    title: string;
    description: string;
    category: AdCategory;
    district: AyacuchoDistrict;
  },
): Promise<VectorMatchHit[]> {
  const oppositeType: AdType = ad.type === 'offer' ? 'need' : 'offer';
  const text = `${ad.title} ${ad.description} ${ad.category} ${ad.district}`;
  return querySemanticAds(env, {
    text,
    targetType: oppositeType,
    district: ad.district,
    excludeAdId: ad.id,
    minScore: SEMANTIC_MATCH_THRESHOLD,
    topK: 5,
  });
}
