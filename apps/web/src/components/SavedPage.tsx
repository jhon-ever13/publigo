import { useEffect, useState } from 'react';
import { Bookmark, RefreshCw } from 'lucide-react';
import type { AdDTO } from '@anunciaedge/shared';
import { api, mediaUrl } from '../lib/api.js';
import type { CatalogSearch } from '../lib/marketplace.js';
import type { SavedSearch, SavedSearchCheck } from '../lib/savedMarketplace.js';
import { WhatsAppContact } from './WhatsAppContact.js';
import { DefaultAdCover } from './DefaultAdCover.js';
import { isPublicAd } from '../lib/publicationTime.js';

interface SavedPageProps {
  adIds: string[];
  searches: SavedSearch[];
  checks: Map<string, SavedSearchCheck | null>;
  checking: boolean;
  onRefreshChecks: () => void;
  onOpenAd: (ad: AdDTO) => void;
  onRemoveAd: (id: string) => void;
  onOpenSearch: (search: CatalogSearch) => void;
  onRemoveSearch: (id: string) => void;
  onMarkSeen: (id: string, checkedAt: number) => void;
}

export function SavedPage({ adIds, searches, checks, checking, onRefreshChecks, onOpenAd, onRemoveAd, onOpenSearch, onRemoveSearch, onMarkSeen }: SavedPageProps) {
  const [ads, setAds] = useState<Array<{ id: string; ad?: AdDTO }> | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const reload = () => { if (!document.hidden) setRefresh((value) => value + 1); };
    document.addEventListener('visibilitychange', reload);
    return () => document.removeEventListener('visibilitychange', reload);
  }, []);

  useEffect(() => {
    let current = true;
    setAds(null);
    void Promise.all(adIds.map(async (id) => {
      try {
        const { data } = await api.getAd(id);
        return isPublicAd(data.ad) ? { id, ad: data.ad } : { id };
      } catch {
        return { id };
      }
    })).then((items) => { if (current) setAds(items); });
    return () => { current = false; };
  }, [adIds, refresh]);

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">Guardados</h2>
          <p className="mt-1 text-sm text-muted">Tus avisos y búsquedas se guardan en este navegador.</p>
        </div>
        <button type="button" onClick={() => { setRefresh((value) => value + 1); onRefreshChecks(); }} disabled={checking} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-ink disabled:opacity-50">
          <RefreshCw aria-hidden="true" className="size-4" /> {checking ? 'Comprobando…' : 'Actualizar'}
        </button>
      </header>
      <section aria-labelledby="saved-ads" className="pg-surface divide-y divide-line">
        <h3 id="saved-ads" className="flex items-center gap-2 p-4 font-bold text-ink"><Bookmark aria-hidden="true" className="size-4" /> Avisos guardados</h3>
        {adIds.length === 0 && <p className="p-4 text-sm text-muted">Todavía no has guardado avisos.</p>}
        {adIds.length > 0 && !ads && <p role="status" className="p-4 text-sm text-muted">Cargando avisos…</p>}
        {ads?.map(({ id, ad: savedAd }) => {
          const ad = savedAd && isPublicAd(savedAd) ? savedAd : undefined;
          return (
          <div key={id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            {ad ? <div className="flex min-w-0 items-center gap-3">
              {ad.mediaUrls[0] ? (
                <img src={mediaUrl(ad.mediaUrls[0])} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg object-cover" />
              ) : (
                <DefaultAdCover
                  type={ad.type}
                  category={ad.category}
                  variant="thumb"
                  className="size-16 rounded-lg"
                />
              )}
              <div className="min-w-0">
                <button type="button" onClick={() => onOpenAd(ad)} className="block wrap-anywhere text-left text-sm font-semibold text-ink hover:underline">{ad.title}</button>
                <p className="mt-1 text-xs text-muted">{ad.type === 'offer' ? 'Oferta' : 'Aviso'} · {ad.district}</p>
                {ad.pricePen > 0 && <p className="mt-1 text-sm font-bold text-ink">S/ {ad.pricePen.toFixed(2)}</p>}
              </div>
            </div> : <p className="text-sm text-muted">Aviso no disponible. Puedes actualizar para comprobarlo.</p>}
            <div className="flex flex-wrap items-center gap-2">{ad && <WhatsAppContact ad={ad} />}
              <button type="button" onClick={() => onRemoveAd(id)} aria-label={ad ? `Quitar ${ad.title} de guardados` : 'Quitar aviso de guardados'} className="min-h-11 px-2 text-sm font-semibold text-muted hover:underline">Quitar</button>
            </div>
          </div>
        ); })}
      </section>
      <section aria-labelledby="saved-searches" className="pg-surface divide-y divide-line">
        <div className="p-4">
          <h3 id="saved-searches" className="font-bold text-ink">Búsquedas guardadas</h3>
          <p className="mt-1 text-sm text-muted">PubliGo comprueba si hay avisos nuevos mientras usas la aplicación.</p>
        </div>
        {searches.length === 0 && <p className="p-4 text-sm text-muted">Guarda una búsqueda desde Explorar.</p>}
        {searches.map(({ id, criteria }) => {
          const check = checks.get(id);
          const { filters } = criteria;
          const title = criteria.query || (criteria.type === 'offer' ? 'Ofertas' : criteria.type === 'need' ? 'Avisos' : 'Todos los avisos');
          return (
            <div key={id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="wrap-anywhere font-semibold text-ink">{title}</p>
                <p className="text-xs text-muted">{[filters.district, filters.category, filters.featured ? 'Destacados' : '', criteria.semantic ? 'IA' : '', filters.minPrice === undefined ? '' : `Desde S/ ${filters.minPrice}`, filters.maxPrice === undefined ? '' : `Hasta S/ ${filters.maxPrice}`].filter(Boolean).join(' · ')}</p>
                <p role="status" className="mt-1 text-xs font-semibold text-accent-ink">
                  {check ? (check.count === 1 ? '1 aviso nuevo' : `${check.count} avisos nuevos`) : check === null ? 'No se pudo comprobar.' : 'Pendiente de comprobar.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-sm font-semibold">
                <button type="button" onClick={() => onOpenSearch(criteria)} className="min-h-10 rounded-lg border border-line px-3 text-ink hover:bg-subtle">Ver resultados</button>
                {check && check.count > 0 && <button type="button" onClick={() => onMarkSeen(id, check.checkedAt)} className="min-h-10 px-2 text-muted hover:underline">Marcar como vistos</button>}
                <button type="button" onClick={() => onRemoveSearch(id)} className="min-h-10 px-2 text-muted hover:underline">Quitar</button>
              </div>
            </div>
          );
        })}
      </section>
    </main>
  );
}
