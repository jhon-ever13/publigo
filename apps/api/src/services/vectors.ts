import { SEMANTIC_MATCH_THRESHOLD, type AdCategory, type AdType, type AyacuchoDistrict } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';
import { cosineSimilarity, generateEmbedding, generateLocalSemanticVector } from './ai.js';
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
  },
): Promise<VectorMatchHit[]> {
  const topK = options.topK ?? 10;
  const minScore = options.minScore ?? 0.35;
  const queryVector = await generateEmbedding(env, options.text);

  if (env.AD_VECTORS && env.AI_MODE === 'cloudflare') {
    try {
      const filter: Record<string, string> = {};
      if (options.targetType) filter.type = options.targetType;
      if (options.district) filter.district = options.district;
      if (options.category) filter.category = options.category;

      const result = await env.AD_VECTORS.query(queryVector, {
        topK: topK + 2,
        returnMetadata: 'none',
        filter: Object.keys(filter).length > 0 ? filter : undefined,
      });

      return (result.matches ?? [])
        .filter((m) => m.id !== options.excludeAdId && m.score >= minScore)
        .slice(0, topK)
        .map((m) => ({ id: m.id, score: Number(m.score.toFixed(4)) }));
    } catch {
      // Fallback abajo si Vectorize remoto no está accesible en local
    }
  }

  // Fallback local 100% emulable sobre D1 para `wrangler dev` y Vitest (CP-04)
  const where: string[] = ["status = 'active'"];
  const bindings: unknown[] = [];

  if (options.targetType) {
    where.push('type = ?');
    bindings.push(options.targetType);
  }
  if (options.category) {
    where.push('category = ?');
    bindings.push(options.category);
  }
  if (options.excludeAdId) {
    where.push('id != ?');
    bindings.push(options.excludeAdId);
  }

  const rows = await env.DB.prepare(
    `SELECT id, title, description, category, district, type
     FROM ads
     WHERE ${where.join(' AND ')}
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
