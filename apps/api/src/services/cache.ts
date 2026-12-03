import type { Bindings } from '../env.js';
import { generateEmbedding } from './ai.js';

/** KV conserva el cálculo del modelo. La vigencia y el contenido se consultan en D1. */
export async function getSearchEmbedding(env: Bindings, text: string): Promise<number[]> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const key = `search:embedding:bge-m3:${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
  const cached = await env.CATALOG_KV.get<number[]>(key, 'json').catch(() => null);
  if (Array.isArray(cached) && cached.length === 1024) return cached;

  const vector = await generateEmbedding(env, text);
  // El respaldo local tiene otra dimensión y no pertenece al índice remoto de 1024.
  if (vector.length === 1024) {
    await env.CATALOG_KV.put(key, JSON.stringify(vector), { expirationTtl: 90 }).catch(() => {});
  }
  return vector;
}
