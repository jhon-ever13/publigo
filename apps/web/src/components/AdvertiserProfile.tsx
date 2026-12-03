import { useEffect, useState } from 'react';
import { MessageSquare, UserRound, X } from 'lucide-react';
import type { AdDTO } from '@anunciaedge/shared';
import { collectAds } from '../lib/marketplace.js';
import { mediaUrl } from '../lib/api.js';
import { isPublicAd } from '../lib/publicationTime.js';

export function AdvertiserProfile({ author, onClose, onOpenAd }: {
  author: { id: string; name: string };
  onClose: () => void;
  onOpenAd: (ad: AdDTO) => void;
}) {
  const [ads, setAds] = useState<AdDTO[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setAds(null);
    setFailed(false);
    void collectAds({}, () => current).then((items) => {
      if (current) setAds(items.filter((ad) => ad.userId === author.id));
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [author.id, attempt]);

  const visibleAds = ads?.filter((ad) => isPublicAd(ad));
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="advertiser-name" onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}
        className="pg-surface max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-b-2xl">
        <header className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <UserRound aria-hidden="true" className="size-10 shrink-0 rounded-lg bg-subtle p-2 text-muted" />
            <div className="min-w-0">
              <p className="text-xs text-muted">Anunciante</p>
              <h2 id="advertiser-name" className="wrap-anywhere text-xl font-bold text-ink">{author.name}</h2>
            </div>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Cerrar perfil del anunciante" className="pg-close"><X aria-hidden="true" className="size-5" /></button>
        </header>
        <h3 className="mt-5 font-bold text-ink">Publicaciones activas</h3>
        {failed ? (
          <p role="alert" className="mt-2 text-sm text-danger-ink">No se pudieron cargar los avisos. <button type="button" onClick={() => setAttempt((value) => value + 1)} className="font-bold underline">Reintentar</button></p>
        ) : !visibleAds ? (
          <p role="status" className="mt-2 text-sm text-muted">Cargando publicaciones…</p>
        ) : visibleAds.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Este perfil no tiene avisos activos.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {visibleAds.map((ad) => (
              <li key={ad.id}>
                <button type="button" onClick={() => onOpenAd(ad)} className="flex w-full gap-3 rounded-lg px-2 py-3 text-left hover:bg-subtle">
                  {ad.mediaUrls[0] && <img src={mediaUrl(ad.mediaUrls[0])} alt="" loading="lazy" className="size-12 shrink-0 rounded-md object-cover" />}
                  <span className="min-w-0">
                    <span className="block wrap-anywhere text-sm font-bold text-ink">{ad.title}</span>
                    <span className="block text-xs text-muted">{ad.type === 'offer' ? 'Oferta' : 'Solicitud'} · {ad.district}{ad.pricePen > 0 && ' · S/ ' + ad.pricePen.toFixed(2)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <section aria-labelledby="advertiser-reviews" className="mt-5 rounded-xl border border-line bg-canvas p-4">
          <h3 id="advertiser-reviews" className="flex items-center gap-2 font-bold text-ink">
            <MessageSquare aria-hidden="true" className="size-4 text-accent-ink" /> Reseñas de compradores
          </h3>
          <p className="mt-2 text-sm text-muted">Las reseñas estarán disponibles cuando PubliGo pueda comprobar las compras realizadas.</p>
        </section>
      </section>
    </div>
  );
}
