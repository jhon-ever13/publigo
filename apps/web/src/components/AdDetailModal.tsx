import { useEffect, useState } from 'react';
import { BarChart3, Flame, MapPin, MessageCircle, Sparkles, X } from 'lucide-react';
import {
  CAMPAIGN_PLANS,
  type AdAnalyticsDTO,
  type AdDTO,
  type AdMatchDTO,
  type UserDTO,
} from '@anunciaedge/shared';
import { api } from '../lib/api.js';

interface AdDetailModalProps {
  ad: AdDTO | null;
  currentUser: UserDTO | null;
  onClose: () => void;
  onOpenChat: (ad: AdDTO) => void;
  onOpenRelated: (ad: AdDTO) => void;
  onRefreshCatalog: () => void;
}

export function AdDetailModal({
  ad,
  currentUser,
  onClose,
  onOpenChat,
  onOpenRelated,
  onRefreshCatalog,
}: AdDetailModalProps) {
  const [matches, setMatches] = useState<AdMatchDTO[]>([]);
  const [metrics, setMetrics] = useState<AdAnalyticsDTO | null>(null);
  const [metricsError, setMetricsError] = useState(false);
  const [campaignFeedback, setCampaignFeedback] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);

  const isOwner = Boolean(ad && currentUser && ad.userId === currentUser.id);

  useEffect(() => {
    if (!ad) return;
    let current = true;
    setCampaignFeedback(null);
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
  const related = matches.flatMap((match) => {
    const candidate = match.matchedAd;
    return candidate && candidate.type !== ad.type && candidate.userId !== currentUser?.id
      ? [{ match, candidate }]
      : [];
  });

  async function handleStartCampaign(days: 3 | 7 | 15) {
    if (!ad) return;
    setPromoting(true);
    setCampaignFeedback(null);
    try {
      const created = await api.createCampaign({ adId: ad.id, daysDuration: days });
      const campaign = created.data.campaign;
      // En entorno local se confirma el webhook inmediatamente para demostrar Workflows + D1 + KV
      await api.simulateDevCampaignPayment(campaign.id, campaign.amountPen);
      setCampaignFeedback(
        `Campaña de ${days} días activada vía Cloudflare Workflows (is_featured=1 e invalidación KV completada).`,
      );
      onRefreshCatalog();
    } catch (err) {
      setCampaignFeedback(err instanceof Error ? err.message : 'No se pudo activar la campaña');
    } finally {
      setPromoting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4">
      <div className="pg-surface max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-3xl sm:p-6">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  ad.type === 'offer'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {ad.type === 'offer' ? 'OFREZCO' : 'NECESITO'}
              </span>
              {ad.isFeatured && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                  <Flame className="h-3 w-3" /> Destacado
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <MapPin className="h-3.5 w-3.5" /> {ad.district}
              </span>
            </div>
            <h2 className="wrap-anywhere text-2xl font-extrabold tracking-tight text-slate-950">{ad.title}</h2>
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
          <div className="mb-5 rounded-2xl border border-slate-200 p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
              <BarChart3 aria-hidden="true" className="size-4 text-amber-700" />
              Estadísticas {metrics && <span className="text-xs font-normal text-slate-600">· Últimos {metrics.periodDays} días</span>}
            </h3>
            {!metrics ? (
              <p role="status" className="text-sm text-slate-600">{metricsError ? 'No se pudieron cargar las estadísticas.' : 'Cargando estadísticas…'}</p>
            ) : (
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-2.5">
                <p className="text-lg font-extrabold text-slate-900">{metrics.impressions}</p>
                <p className="text-[11px] text-slate-500">Impresiones</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <p className="text-lg font-extrabold text-slate-900">{metrics.clicks}</p>
                <p className="text-[11px] text-slate-500">Clics</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <p className="text-lg font-extrabold text-slate-900">{metrics.contacts}</p>
                <p className="text-[11px] text-slate-500">Contactos</p>
              </div>
              <div className="rounded-xl bg-amber-50 p-2.5">
                <p className="text-lg font-extrabold text-amber-800">{metrics.ctr}%</p>
                <p className="text-[11px] text-amber-700">Tasa de clics</p>
              </div>
            </div>
            )}
          </div>
        )}

        {ad.mediaUrls.length > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ad.mediaUrls.map((url) => (
              <img
                key={url}
                src={url}
                alt={ad.title}
                loading="lazy"
                className="h-32 w-full rounded-xl object-cover"
              />
            ))}
          </div>
        )}

        <p className="mb-4 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
          {ad.description}
        </p>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div>
            <p className="text-xs text-slate-500">
              {ad.type === 'offer' ? 'Precio referencial' : 'Presupuesto estimado'}
            </p>
            <p className="text-2xl font-extrabold text-slate-900">S/ {ad.pricePen.toFixed(2)}</p>
            {ad.authorName && (
              <p className="text-xs text-slate-500">Publicado por {ad.authorName}</p>
            )}
          </div>

          {!isOwner && ad.status === 'active' && <button
            type="button"
            onClick={() => onOpenChat(ad)}
            className="pg-primary"
          >
            <MessageCircle className="h-4 w-4" />
            Contactar por chat
          </button>}
        </div>

        {/* Destacar campaña con Cloudflare Workflows (RF-09) */}
        {isOwner && (
          <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
            <p className="mb-2 text-xs font-bold text-amber-900">
              Impulsar este anuncio con Cloudflare Workflows
            </p>
            <div className="grid grid-cols-3 gap-2">
              {Object.values(CAMPAIGN_PLANS).map((plan) => (
                <button
                  key={plan.days}
                  type="button"
                  disabled={promoting}
                  onClick={() => handleStartCampaign(plan.days)}
                  className="rounded-xl border border-amber-300 bg-white p-2.5 text-center transition hover:border-amber-500 disabled:opacity-50"
                >
                  <p className="text-xs font-bold text-slate-900">{plan.days} días</p>
                  <p className="text-sm font-extrabold text-amber-700">
                    S/ {plan.amountPen.toFixed(2)}
                  </p>
                </button>
              ))}
            </div>
            {campaignFeedback && (
              <p className="mt-2.5 rounded-xl bg-white px-3 py-2 text-xs font-medium text-emerald-700">
                {campaignFeedback}
              </p>
            )}
          </div>
        )}

        {/* Coincidencias semánticas Vectorize (RF-05) */}
        {related.length > 0 && (
          <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-violet-900">
              <Sparkles className="h-4 w-4" />
              {ad.type === 'offer' ? 'Solicitudes relacionadas' : 'Ofertas relacionadas'}
            </div>
            <div className="space-y-2">
              {related.map(({ match, candidate }) => (
                <button
                  key={match.id}
                  type="button"
                  onClick={() => onOpenRelated(candidate)}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl bg-white p-3 text-left text-xs shadow-2xs hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-700"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate font-semibold text-slate-900">
                      {candidate.title}
                    </p>
                    <p className="text-slate-500">
                      {candidate.district} · S/ {candidate.pricePen.toFixed(2)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 font-bold text-violet-800">
                    {Math.round(match.score * 100)}% de coincidencia
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
