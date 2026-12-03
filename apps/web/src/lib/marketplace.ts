import type { AdCategory, AdDTO, AdType, AyacuchoDistrict } from '@anunciaedge/shared';
import { api } from './api.js';

export interface CatalogFilters {
  district: AyacuchoDistrict | '';
  category: AdCategory | '';
  featured: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort: 'recommended' | 'recent' | 'price-asc' | 'price-desc';
}

export interface CatalogSearch {
  query: string;
  type: AdType | '';
  semantic: boolean;
  filters: CatalogFilters;
}

export const emptyCatalogFilters: CatalogFilters = { district: '', category: '', featured: false, sort: 'recommended' };

export async function collectAds(
  params: Parameters<typeof api.listAds>[0],
  current: () => boolean = () => true,
) {
  const limit = 50;
  const first = (await api.listAds({ ...params, page: 1, limit })).data;
  const items = new Map(first.items.map((ad) => [ad.id, ad]));
  for (let page = 2; current() && (page - 1) * limit < first.pagination.total; page++) {
    const { data } = await api.listAds({ ...params, page, limit });
    for (const ad of data.items) items.set(ad.id, ad);
    if (data.items.length < limit) break;
  }
  return [...items.values()];
}

export function catalogParams(search: CatalogSearch) {
  return {
    q: search.query.slice(0, 120) || undefined,
    type: search.type || undefined,
    district: search.filters.district || undefined,
    category: search.filters.category || undefined,
    featured: search.filters.featured || undefined,
  };
}

export function hasPriceOrOrder(filters: CatalogFilters) {
  return filters.minPrice !== undefined || filters.maxPrice !== undefined || filters.sort !== 'recommended';
}

export async function searchAllAds(search: CatalogSearch, current?: () => boolean) {
  const params = catalogParams(search);
  const items = search.semantic && search.query.length >= 2
    ? (await api.semanticSearch({ ...params, q: search.query.slice(0, 300) })).data.items
    : await collectAds(params, current);
  const { minPrice, maxPrice, featured, sort } = search.filters;
  const matches = items.filter((ad) =>
    (!featured || ad.isFeatured) &&
    (minPrice === undefined || ad.pricePen >= minPrice) &&
    (maxPrice === undefined || ad.pricePen <= maxPrice),
  );
  if (sort === 'price-asc') matches.sort((a, b) => a.pricePen - b.pricePen);
  if (sort === 'price-desc') matches.sort((a, b) => b.pricePen - a.pricePen);
  if (sort === 'recent') matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return matches;
}

export function publicAdContact(description: string) {
  const text = description.trim();
  const match = /(?:^|\r?\n)WhatsApp: \+51 (9\d{8})$/iu.exec(text);
  return {
    description: match ? text.slice(0, match.index).trimEnd() : text,
    phone: match?.[1] ?? '',
  };
}

export function withPublicWhatsApp(description: string, phone: string) {
  const text = publicAdContact(description).description;
  return phone ? `${text}\n\nWhatsApp: +51 ${phone}` : text;
}

export function whatsAppUrl(ad: Pick<AdDTO, 'description' | 'title' | 'type'>) {
  const { phone } = publicAdContact(ad.description);
  if (!phone) return null;
  const question = ad.type === 'offer' ? '¿Sigue disponible?' : '¿Sigues buscando? Puedo darte más información.';
  const text = encodeURIComponent(`Hola, vi tu aviso «${ad.title}» en PubliGo. ${question}`);
  return `https://wa.me/51${phone}?text=${text}`;
}

export function supportWhatsApp(message: string) {
  const number = String(import.meta.env.VITE_SUPPORT_WHATSAPP ?? '').replace(/[\s()+-]/gu, '');
  if (!/^[1-9]\d{7,14}$/u.test(number)) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function loadContactPhone(userId: string) {
  try { return localStorage.getItem(`publigo:contact:${userId}`) ?? ''; }
  catch { return ''; }
}

export function storeContactPhone(userId: string, phone: string) {
  try {
    if (phone) localStorage.setItem(`publigo:contact:${userId}`, phone);
    else localStorage.removeItem(`publigo:contact:${userId}`);
    return true;
  } catch { return false; }
}
