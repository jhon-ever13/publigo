import type { Bindings } from '../env.js';

/**
 * Estrategia de Caché en Cloudflare Workers KV (`CATALOG_KV`).
 * - Solo almacena lecturas cacheadas de catálogos, destacados y detalles con TTL definido.
 * - PROHIBIDO guardar saldos, pagos, campañas activas o contadores en vivo (RNF-05).
 * - Usa versionado ligero por segmento (`catalog:ver`) para invalidar sin listar todas las claves.
 */
const CATALOG_VERSION_KEY = 'catalog:ver:global';
export const CATALOG_LIST_TTL_SECONDS = 120;
export const FEATURED_LIST_TTL_SECONDS = 300;
export const AD_DETAIL_TTL_SECONDS = 180;
export const SEARCH_CACHE_TTL_SECONDS = 90;

export async function getCatalogVersion(kv: KVNamespace): Promise<string> {
  const ver = await kv.get(CATALOG_VERSION_KEY);
  return ver ?? '1';
}

/**
 * Invalida las vistas de catálogo y opcionalmente el detalle de un anuncio específico.
 * Solo debe invocarse cuando cambia un anuncio activo o una campaña destacada (minimiza escrituras KV).
 */
export async function invalidateCatalogCache(
  env: Pick<Bindings, 'CATALOG_KV'>,
  adId?: string,
): Promise<void> {
  const nextVersion = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const ops: Promise<unknown>[] = [
    env.CATALOG_KV.put(CATALOG_VERSION_KEY, nextVersion),
  ];
  if (adId) {
    ops.push(env.CATALOG_KV.delete(`ad:detail:${adId}`));
  }
  await Promise.all(ops);
}

export async function buildCatalogCacheKey(
  kv: KVNamespace,
  params: {
    type?: string;
    category?: string;
    district?: string;
    featured?: boolean;
    q?: string;
    page: number;
    limit: number;
  },
): Promise<string> {
  const ver = await getCatalogVersion(kv);
  const parts = [
    `v=${ver}`,
    `t=${params.type ?? 'all'}`,
    `d=${params.district ?? 'all'}`,
    `c=${params.category ?? 'all'}`,
    `f=${params.featured ? '1' : '0'}`,
    `q=${params.q ? encodeURIComponent(params.q.toLowerCase()) : ''}`,
    `p=${params.page}`,
    `l=${params.limit}`,
  ];
  return `catalog:${parts.join(':')}`;
}

export async function getCachedJson<T>(kv: KVNamespace, key: string): Promise<T | null> {
  const raw = await kv.get(key, 'text');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setCachedJson<T>(
  kv: KVNamespace,
  key: string,
  value: T,
  ttlSeconds: number,
): Promise<void> {
  await kv.put(key, JSON.stringify(value), { expirationTtl: ttlSeconds });
}
