import { useEffect, useState } from 'react';
import { BarChart3, Flame, MapPin, MessageCircle, Sparkles, X } from 'lucide-react';
import {
  type AdAnalyticsDTO,
  type AdDTO,
  type AdMatchDTO,
  type UserDTO,
} from '@anunciaedge/shared';
import { api } from '../lib/api.js';
import { publicAdContact } from '../lib/marketplace.js';
import { WhatsAppContact } from './WhatsAppContact.js';
import { ReportAd } from './ReportAd.js';
import { RequestOrder } from './MarketOrders.js';
import { formatPeruTime, isPublicAd, remainingTime, serverNow } from '../lib/publicationTime.js';
import { AdImage } from './AdImage.js';

interface AdDetailModalProps {
  ad: AdDTO | null;
  currentUser: UserDTO | null;
  onClose: () => void;
  onOpenChat: (ad: AdDTO) => void;
  onOpenRelated: (ad: AdDTO) => void;
  onOpenAdvertiser: (ad: AdDTO) => void;
  onPromote: (adId: string) => void;
  onOrderLogin: () => void;
  onOrderSent: () => void;
}

export function AdDetailModal({
  ad,
  currentUser,
  onClose,
  onOpenChat,
  onOpenRelated,
  onOpenAdvertiser,
  onPromote,
  onOrderLogin,
  onOrderSent,
}: AdDetailModalProps) {
  const [matches, setMatches] = useState<AdMatchDTO[]>([]);
  const [metrics, setMetrics] = useState<AdAnalyticsDTO | null>(null);
  const [metricsError, setMetricsError] = useState(false);

  const isOwner = Boolean(ad && currentUser && ad.userId === currentUser.id);

  useEffect(() => {
    if (!ad) return;
    let current = true;
    setMatches([]);
    setMetrics(null);
    setMetricsError(false);

    api
      .getAdMatches(ad.id)
      .then((res) => { if (current) setMatches(res.data.matches); })
      .catch(() => undefined);

    if (currentUser && (currentUser.id === ad.userId || currentUser.role === 'admin')) {
      api
        .getAnalytics(ad.id)
        .then((res) => { if (current) setMetrics(res.data.metrics); })
        .catch(() => { if (current) setMetricsError(true); });
    }
    return () => { current = false; };
  }, [ad, currentUser]);

  if (!ad) return null;
  const now = serverNow();
  const visible = isPublicAd(ad, now);
  if (!isOwner && !visible) return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-4">
      <section role="dialog" aria-modal="true" aria-label="Aviso retirado" className="pg-surface space-y-4 p-5">
        <p>Este aviso ya no está disponible.</p>
        <button type="button" onClick={onClose} className="pg-primary">Cerrar</button>
      </section>
    </div>
  );
  const related = matches.flatMap((match) => {
    const candidate = match.matchedAd;
    return candidate && isPublicAd(candidate, now) && candidate.type !== ad.type && candidate.userId !== currentUser?.id
      ? [{ match, candidate }]
      : [];
  });


  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center sm:p-4">
      <div className="pg-surface max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-3xl sm:p-6">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  ad.type === 'offer'
                    ? 'bg-accent-soft text-accent-ink'
                    : 'bg-success-soft text-success-ink'
                }`}
              >
                {ad.type === 'offer' ? 'OFREZCO' : 'NECESITO'}
              </span>
              {ad.isFeatured && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent-ink">
                  <Flame className="h-3 w-3" /> Destacado
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-xs text-quiet">
                <MapPin className="h-3.5 w-3.5" /> {ad.district}
              </span>
            </div>
            <h2 className="wrap-anywhere text-2xl font-extrabold tracking-tight text-ink">{ad.title}</h2>
            <p className="mt-2 text-sm text-muted">Fin del aviso · {formatPeruTime(ad.expiresAt)} (Perú)</p>
            {visible && <p className="text-sm font-semibold text-accent-ink">{remainingTime(ad.expiresAt, now)}</p>}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle"
            className="pg-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Panel de Analítica Analytics Engine para el dueño del aviso (HU-03) */}
        {isOwner && (
          <div className="mb-5 rounded-2xl border border-line p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink">
              <BarChart3 aria-hidden="true" className="size-4 text-accent-ink" />
              Estadísticas {metrics && <span className="text-xs font-normal text-muted">· Últimos {metrics.periodDays} días</span>}
            </h3>
            {!metrics ? (
              <p role="status" className="text-sm text-muted">{metricsError ? 'No se pudieron cargar las estadísticas.' : 'Cargando estadísticas…'}</p>
            ) : (
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <div className="rounded-xl bg-canvas p-2.5">
                <p className="text-lg font-extrabold text-ink">{metrics.impressions}</p>
                <p className="text-[11px] text-quiet">Impresiones</p>
              </div>
              <div className="rounded-xl bg-canvas p-2.5">
                <p className="text-lg font-extrabold text-ink">{metrics.clicks}</p>
                <p className="text-[11px] text-quiet">Clics</p>
              </div>
              <div className="rounded-xl bg-canvas p-2.5">
                <p className="text-lg font-extrabold text-ink">{metrics.contacts}</p>
                <p className="text-[11px] text-quiet">Contactos</p>
              </div>
              <div className="rounded-xl bg-accent-soft p-2.5">
                <p className="text-lg font-extrabold text-accent-ink">{metrics.ctr}%</p>
                <p className="text-[11px] text-accent-ink">Tasa de clics</p>
              </div>
            </div>
            )}
          </div>
        )}

        {ad.mediaUrls.length > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from(new Set(ad.mediaUrls)).map((url) => (
              <AdImage authenticated={isOwner}
                key={url}
                src={url}
                alt={ad.title}
                loading="lazy"
                className="h-32 w-full rounded-xl object-cover"
              />
            ))}
          </div>
        )}

        <p className="mb-4 whitespace-pre-wrap text-sm leading-relaxed text-muted">
          {publicAdContact(ad.description).description}
        </p>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-canvas p-4">
          <div>
            {ad.pricePen > 0 && <><p className="text-xs text-quiet">
              {ad.type === 'offer' ? 'Precio referencial' : 'Presupuesto estimado'}
            </p>
            <p className="text-2xl font-extrabold text-ink">S/ {ad.pricePen.toFixed(2)}</p></>}
            {ad.authorName && (
              <button type="button" onClick={() => onOpenAdvertiser(ad)} className="min-h-10 text-left text-sm font-semibold text-muted underline hover:text-ink">
                Ver perfil de {ad.authorName}
              </button>
            )}
          </div>

          {!isOwner && visible && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-ink">{ad.type === 'offer' ? 'Contactar al anunciante' : 'Contactar a quien solicita'}</p>
              <div className="flex flex-wrap gap-2">
              <WhatsAppContact ad={ad} />
              <button type="button" onClick={() => onOpenChat(ad)} className="pg-primary">
                <MessageCircle aria-hidden="true" className="size-4" /> Chat de PubliGo
              </button>
              </div>
              {!publicAdContact(ad.description).phone && <p className="text-xs text-muted">Este aviso aún no tiene WhatsApp disponible.</p>}
            </div>
          )}
        </div>

        {!isOwner && ad.type === 'offer' && visible && (currentUser
          ? <RequestOrder adId={ad.id} onSent={onOrderSent} />
          : <button className="pg-primary mb-4" onClick={onOrderLogin}>Ingresar para solicitar compra o servicio</button>)}

        {isOwner && visible && (
          <button type="button" className="pg-primary mb-5" onClick={() => onPromote(ad.id)}>
            <Flame aria-hidden="true" className="size-4" /> Gestionar promoción
          </button>
        )}

        {/* Coincidencias semánticas Vectorize (RF-05) */}
        {related.length > 0 && (
          <div className="rounded-2xl border border-match-line bg-match-soft/50 p-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-match-ink">
              <Sparkles className="h-4 w-4" />
              {ad.type === 'offer' ? 'Solicitudes relacionadas' : 'Ofertas relacionadas'}
            </div>
            <div className="space-y-2">
              {related.map(({ match, candidate }) => (
                <button
                  key={match.id}
                  type="button"
                  onClick={() => onOpenRelated(candidate)}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl bg-surface p-3 text-left text-xs shadow-2xs hover:bg-match-soft focus-visible:outline-2 focus-visible:outline-violet-700"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate font-semibold text-ink">
                      {candidate.title}
                    </p>
                    <p className="text-quiet">
                      {candidate.district}{candidate.pricePen > 0 && ' · S/ ' + candidate.pricePen.toFixed(2)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-match-soft px-2 py-0.5 font-bold text-match-ink">
                    {Math.round(match.score * 100)}% de coincidencia
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {!isOwner && visible && <ReportAd key={currentUser?.id ?? 'guest'} adId={ad.id} userId={currentUser?.id} />}
      </div>
    </div>
  );
}
