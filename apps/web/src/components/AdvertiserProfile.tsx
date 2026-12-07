import { useEffect, useState } from 'react';
import { ArrowUpRight, BadgeCheck, MapPin, Megaphone, X } from 'lucide-react';
import type { AdDTO } from '@anunciaedge/shared';
import { mediaUrl } from '../lib/api.js';
import { DefaultAdCover } from './DefaultAdCover.js';
import { collectAds } from '../lib/marketplace.js';

function initialsOf(name: string) {
  return name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((p) => Array.from(p)[0] ?? '')
    .join('')
    .toLocaleUpperCase('es-PE');
}

export function AdvertiserProfile({
  author,
  onClose,
  onOpenAd,
}: {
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
    void collectAds({}, () => current)
      .then((items) => {
        if (current) setAds(items.filter((ad) => ad.userId === author.id));
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [author.id, attempt]);

  const primaryDistrict = ads?.[0]?.district;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-4 backdrop-blur-xs">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="advertiser-name"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        className="pg-surface max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-b-none shadow-2xl sm:rounded-b-3xl"
      >
        {/* Cabecera profesional con banner */}
        <div className="relative h-20 bg-gradient-to-r from-slate-900 via-slate-800 to-amber-900/90">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(251,191,36,0.28),transparent_55%)]"
          />
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="Cerrar perfil del anunciante"
            className="absolute right-3 top-3 grid size-9 place-items-center rounded-xl bg-black/30 text-white backdrop-blur-xs transition hover:bg-black/50"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        <div className="max-h-[calc(90dvh-5rem)] overflow-y-auto px-5 pb-6">
          <div className="-mt-9 mb-4 flex items-end gap-3.5">
            <span className="grid size-18 shrink-0 place-items-center rounded-2xl border-4 border-surface bg-gradient-to-br from-amber-400 to-orange-500 text-xl font-black text-slate-950 shadow-md">
              {initialsOf(author.name)}
            </span>
            <div className="min-w-0 pb-0.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent-ink">
                <BadgeCheck aria-hidden="true" className="size-3.5" /> Anunciante en PubliGo
              </span>
              <h2
                id="advertiser-name"
                className="mt-1 wrap-anywhere text-xl font-extrabold tracking-tight text-ink"
              >
                {author.name}
              </h2>
              {primaryDistrict && (
                <p className="flex items-center gap-1 text-xs text-muted">
                  <MapPin aria-hidden="true" className="size-3.5 text-accent-ink" /> {primaryDistrict}, Ayacucho
                </p>
              )}
            </div>
          </div>

          <div className="mb-3 flex items-center justify-between border-t border-line pt-4">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-ink">
              <Megaphone aria-hidden="true" className="size-4 text-accent-ink" />
              Publicaciones activas
            </h3>
            {ads && (
              <span className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-bold text-muted">
                {ads.length} {ads.length === 1 ? 'aviso' : 'avisos'}
              </span>
            )}
          </div>

          {failed ? (
            <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger-ink">
              No se pudieron cargar los avisos.{' '}
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="font-bold underline"
              >
                Reintentar
              </button>
            </p>
          ) : !ads ? (
            <div className="space-y-2">
              {[1, 2].map((n) => (
                <div key={n} className="h-18 animate-pulse rounded-xl bg-subtle" />
              ))}
            </div>
          ) : ads.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">
              Este perfil no tiene publicaciones activas en este momento.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {ads.map((ad) => (
                <li key={ad.id}>
                  <button
                    type="button"
                    onClick={() => onOpenAd(ad)}
                    className="pg-card flex w-full items-center gap-3 p-3 text-left"
                  >
                    {ad.mediaUrls[0] ? (
                      <img
                        src={mediaUrl(ad.mediaUrls[0])}
                        alt=""
                        loading="lazy"
                        className="size-14 shrink-0 rounded-xl bg-subtle object-cover"
                      />
                    ) : (
                      <DefaultAdCover
                        type={ad.type}
                        category={ad.category}
                        variant="thumb"
                        className="size-14 rounded-xl"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="mb-0.5 inline-flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            ad.type === 'offer'
                              ? 'bg-accent-soft text-accent-ink'
                              : 'bg-success-soft text-success-ink'
                          }`}
                        >
                          {ad.type === 'offer' ? 'Oferta' : 'Aviso'}
                        </span>
                        <span className="text-[11px] text-quiet">{ad.district}</span>
                      </span>
                      <span className="block truncate text-sm font-bold text-ink">{ad.title}</span>
                      {ad.pricePen > 0 && (
                        <span className="block text-xs font-extrabold text-accent-ink">
                          S/ {ad.pricePen.toFixed(2)}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
