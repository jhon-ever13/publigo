import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Zap } from 'lucide-react';
import { CAMPAIGN_PLANS, type AdDTO, type CampaignDTO, type CampaignDuration } from '@anunciaedge/shared';
import { api } from '../lib/api.js';
import { supportWhatsApp } from '../lib/marketplace.js';
import { isPublicAd, serverNow } from '../lib/publicationTime.js';

const price = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
const shortDate = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'short', year: 'numeric' });

interface BoostProps {
  ads: AdDTO[];
  adsStatus: 'loading' | 'ready' | 'error';
  initialAdId: string;
  onRetryAds: () => void;
  onBack: () => void;
}

function campaignStatus(campaign: CampaignDTO) {
  if (campaign.paymentStatus === 'pending') return 'Pendiente de pago';
  if (campaign.paymentStatus === 'failed') return 'Pago fallido';
  return campaign.expiresAt && Date.parse(campaign.expiresAt) <= serverNow() ? 'Finalizada' : 'Activa';
}

export function BoostPage({ ads, adsStatus, initialAdId, onRetryAds, onBack }: BoostProps) {
  const activeAds = ads.filter((ad) => isPublicAd(ad));
  const [selection, setSelection] = useState(initialAdId);
  const adId = activeAds.some((ad) => ad.id === selection) ? selection : activeAds[0]?.id ?? '';
  const [days, setDays] = useState<CampaignDuration>(3);
  const [campaigns, setCampaigns] = useState<CampaignDTO[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const submitting = useRef(false);
  const requestVersion = useRef(0);
  const pending = campaigns.some((item) => item.paymentStatus === 'pending');

  useEffect(() => {
    let current = true;
    const version = ++requestVersion.current;
    api.myCampaigns().then(({ data }) => {
      if (!current || version !== requestVersion.current) return;
      setCampaigns(data.items);
      setReady(true);
      setLoadError('');
    }).catch(() => {
      if (current && version === requestVersion.current) { setReady(false); setLoadError('No se pudo consultar el estado de tus campañas.'); }
    });
    return () => { current = false; };
  }, [refresh]);

  useEffect(() => {
    if (!pending) return;
    const update = () => { if (!document.hidden && !submitting.current) setRefresh((n) => n + 1); };
    const timer = window.setInterval(update, 15000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, [pending]);

  const existing = campaigns.find((item) => item.adId === adId && ['Pendiente de pago', 'Activa'].includes(campaignStatus(item)));
  async function createOrder() {
    if (!adId || existing || !ready || submitting.current) return;
    submitting.current = true;
    requestVersion.current++;
    setSaving(true);
    setNotice('');
    try {
      const { data } = await api.createCampaign({ adId, daysDuration: days });
      setCampaigns((previous) => [data.campaign, ...previous.filter((item) => item.id !== data.campaign.id)]);
      setNotice('Orden creada. Puedes consultar su referencia en Mis campañas.');
    } catch (error) {
      setReady(false);
      setNotice(error instanceof Error ? error.message : 'No se pudo crear la orden.');
    } finally {
      submitting.current = false;
      setSaving(false);
      setRefresh((n) => n + 1);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted"><ArrowLeft className="size-4" /> Volver a Mi cuenta</button>
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-ink">Destacar un aviso</h1>
        <p className="mt-2 text-sm text-muted">Cuando se confirma el pago, tu aviso aparece entre los primeros del catálogo durante el plazo elegido.</p>
      </header>
      <section className="pg-surface space-y-5 p-5 sm:p-6">
        {adsStatus === 'loading' ? <p role="status">Cargando tus avisos…</p>
          : adsStatus === 'error' ? <button className="pg-primary" onClick={onRetryAds}>Volver a cargar mis avisos</button>
          : !adId ? <p className="text-muted">Necesitas un aviso activo para crear una campaña.</p> : <>
            <label className="block text-sm font-semibold">Aviso que quieres destacar
              <select className="pg-field mt-2" value={adId} disabled={saving} onChange={(event) => { setSelection(event.target.value); setNotice(''); }}>
                {activeAds.map((ad) => <option key={ad.id} value={ad.id}>{ad.title}</option>)}
              </select>
            </label>
            <fieldset disabled={saving} className="grid gap-2 sm:grid-cols-3">
              <legend className="mb-2 text-sm font-semibold">Duración de la campaña</legend>
              {Object.values(CAMPAIGN_PLANS).map((plan) => (
                <label key={plan.days} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line p-3 has-checked:border-accent-line has-checked:bg-accent-soft">
                  <input type="radio" name="boost-plan" checked={days === plan.days} onChange={() => setDays(plan.days)} />
                  <span><strong className="block">{plan.days} días</strong><span className="text-sm text-muted">{price.format(plan.amountPen)}</span></span>
                </label>
              ))}
            </fieldset>
            <p className="text-sm text-muted">Crear la orden genera una referencia y registra el importe pendiente. El plazo empieza cuando PubliGo recibe la confirmación del pago.</p>
            {existing ? <p className="text-sm text-muted">Este aviso ya tiene una campaña {campaignStatus(existing).toLowerCase()}. Consulta sus detalles más abajo.</p> :
              <button className="pg-primary" disabled={!ready || saving} onClick={() => void createOrder()}><Zap className="size-4" /> {saving ? 'Creando orden…' : `Crear orden por ${price.format(CAMPAIGN_PLANS[days].amountPen)}`}</button>}
          </>}
        {notice && <p role="status" className="text-sm">{notice}</p>}
      </section>

      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-xl font-bold">Mis campañas</h2><button disabled={saving} className="min-h-11 text-sm font-semibold underline disabled:opacity-50" onClick={() => setRefresh((n) => n + 1)}>Actualizar estado</button></div>
        {loadError && <p role="alert" className="text-sm text-danger-ink">{loadError}</p>}
        {!ready && !loadError && <p role="status">Consultando campañas…</p>}
        {ready && !campaigns.length && <p className="text-sm text-muted">Todavía no has creado campañas.</p>}
        <ul className="space-y-3">{campaigns.map((campaign) => {
          const status = campaignStatus(campaign);
          const support = supportWhatsApp(`Hola, necesito información para pagar mi campaña de PubliGo. Referencia ${campaign.id}.`);
          return <li key={campaign.id} className="pg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-bold">{ads.find((ad) => ad.id === campaign.adId)?.title ?? 'Aviso de la campaña'}</h3><span className="rounded-lg bg-subtle px-2 py-1 text-xs font-semibold">{status}</span></div>
            <p className="mt-1 text-sm">{campaign.daysDuration} días · {price.format(campaign.amountPen)}</p>
            <p className="mt-1 break-all text-xs text-muted">Referencia {campaign.id}</p>
            {campaign.expiresAt && Number.isFinite(Date.parse(campaign.expiresAt)) && <p className="mt-2 text-sm">Fin de campaña · {shortDate.format(new Date(campaign.expiresAt))}</p>}
            {campaign.paymentStatus === 'pending' && (support ?
              <a href={support} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-success-ink underline">Consultar pago por WhatsApp</a> :
              <p className="mt-2 text-sm text-muted">El cobro en línea aún no está habilitado. Conserva la referencia para consultar con PubliGo.</p>)}
          </li>;
        })}</ul>
      </section>
    </main>
  );
}
