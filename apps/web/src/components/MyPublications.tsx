import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, BarChart3, CircleAlert, Pencil, Plus } from 'lucide-react';
import { AD_CATEGORIES, AYACUCHO_DISTRICTS, updateAdSchema, type AdDTO } from '@anunciaedge/shared';
import { api, type PublicationEvent } from '../lib/api.js';
import { publicAdContact, withPublicWhatsApp } from '../lib/marketplace.js';
import { formatPeruTime, remainingTime, serverNow } from '../lib/publicationTime.js';
import { AdImage } from './AdImage.js';
import { DefaultAdCover } from './DefaultAdCover.js';

const statusLabels: Record<AdDTO['status'], string> = {
  active: 'Activo',
  scheduled: 'Programado',
  pending: 'En revisión',
  paused: 'Pausado',
  rejected: 'Rechazado',
  expired: 'Vencido',
};
const action = 'inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-50';
const statusTones: Record<AdDTO['status'], string> = {
  active: 'bg-success-soft text-success-ink',
  scheduled: 'bg-match-soft text-match-ink',
  pending: 'bg-accent-soft text-accent-ink',
  paused: 'bg-subtle text-muted',
  rejected: 'bg-danger-soft text-danger-ink',
  expired: 'bg-subtle text-muted',
};

const eventLabels: Record<string, string> = {
  created: 'Aviso creado', migrated: 'Vigencia inicial asignada', approved: 'Moderación aprobada',
  rejected: 'Moderación rechazada', scheduled: 'Inicio programado', activated: 'Aviso activado',
  paused: 'Aviso pausado', expired: 'Vigencia finalizada', renewed: 'Vigencia renovada',
  closed: 'Cerrado por el anunciante', sold: 'Marcado como vendido', edited: 'Contenido actualizado',
};

function PublicationHistory({ ad }: { ad: AdDTO }) {
  const [items, setItems] = useState<PublicationEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setItems(null);
    setFailed(false);
    void api.adHistory(ad.id).then(({ data }) => {
      if (current) setItems(data.items);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [ad.id, ad.updatedAt, ad.status, ad.expiresAt]);

  return <div className="mt-3 rounded-xl bg-canvas p-3 text-sm text-muted">
    {failed ? <p role="alert">No se pudo cargar el historial.</p> : !items ? <p role="status">Cargando historial…</p> :
      items.length ? <ol className="space-y-2">{items.map((item) =>
        <li key={item.id}><strong>{eventLabels[item.eventType] ?? statusLabels[item.status]}</strong>
          <span> · {formatPeruTime(item.createdAt)} (Perú)</span>
          {item.eventType === 'renewed' && <p>{item.previousExpiresAt && 'Fin anterior · ' + formatPeruTime(item.previousExpiresAt) + '. '}Nuevo fin · {formatPeruTime(item.expiresAt)}</p>}
        </li>)}</ol> : <p>Aún no hay eventos registrados.</p>}
  </div>;
}

function rejectionReason(ad: AdDTO) {
  return 'rejectionReason' in ad && typeof ad.rejectionReason === 'string' ? ad.rejectionReason.trim() : '';
}

interface MyPublicationsProps {
  ads: AdDTO[];
  status: 'loading' | 'ready' | 'error';
  onBack: () => void;
  onPublish: () => void;
  onRetry: () => void;
  onStats: (ad: AdDTO) => void;
  onUpdated: (ad: AdDTO) => void;
}

export function MyPublications({ ads, status, onBack, onPublish, onRetry, onStats, onUpdated }: MyPublicationsProps) {
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; message: string; error?: boolean } | null>(null);
  const normalizedQuery = query.trim().toLocaleLowerCase('es-PE');
  const visibleAds = ads.filter((ad) =>
    (!filter || (ad.closedByOwner ? 'closed' : ad.status) === filter) &&
    (!normalizedQuery || [ad.title, ad.category, ad.district].some((value) => value.toLocaleLowerCase('es-PE').includes(normalizedQuery))),
  );

  async function update(ad: AdDTO, changes: Parameters<typeof api.updateAd>[1], message: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const { data } = await api.updateAd(ad.id, changes);
      if (!data.ad) throw new Error('La publicación ya no está disponible.');
      onUpdated(data.ad);
      setEditing(null);
      setFeedback({ id: ad.id, message: message + ' Estado: ' + statusLabels[data.ad.status] + '.' });
    } catch (err) {
      setFeedback({ id: ad.id, error: true, message: err instanceof Error ? err.message : 'No se pudo actualizar el aviso.' });
    } finally {
      setBusy(false);
    }
  }

  async function renew(ad: AdDTO) {
    setBusy(true);
    setFeedback(null);
    try {
      const { data } = await api.renewAd(ad, 30);
      onUpdated(data.ad);
      setFeedback({ id: ad.id, message: 'Vigencia renovada hasta ' + formatPeruTime(data.ad.expiresAt) + ' (Perú).' });
    } catch (err) {
      setFeedback({ id: ad.id, error: true, message: err instanceof Error ? err.message : 'No se pudo renovar el aviso.' });
    } finally {
      setBusy(false);
    }
  }

  async function closeListing(ad: AdDTO, sold: boolean) {
    if (busy || !window.confirm(`¿Cerrar «${ad.title}»? Se retirará del catálogo y se cancelarán los pedidos pendientes.`)) return;
    setBusy(true);
    try {
      await api.closeListing(ad.id, sold);
      onUpdated({ ...ad, status: 'expired', closedByOwner: true, sold });
      setEditing(null);
      setFeedback({ id: ad.id, message: 'Aviso cerrado y retirado del catálogo.' });
    } catch (err) {
      setFeedback({ id: ad.id, error: true, message: err instanceof Error ? err.message : 'No se pudo cerrar el aviso.' });
    } finally { setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>, ad: AdDTO) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { whatsapp, description, ...fields } = Object.fromEntries(form);
    const contact = String(whatsapp ?? '');
    const details = publicAdContact(String(description ?? '')).description;
    if (details.length < 15 || (contact && !/^9[0-9]{8}$/.test(contact))) {
      setFeedback({ id: ad.id, error: true, message: 'Revisa la descripción y el celular de WhatsApp.' });
      return;
    }
    const parsed = updateAdSchema.safeParse({ ...fields, description: withPublicWhatsApp(details, contact) });
    if (!parsed.success) {
      setFeedback({ id: ad.id, error: true, message: 'Revisa el título, la descripción y el monto ingresados.' });
      return;
    }
    void update(ad, parsed.data, 'Cambios guardados.');
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft aria-hidden="true" className="size-4" /> Mi cuenta
      </button>
      <header className="flex flex-wrap items-center justify-between gap-4 py-2">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Mis publicaciones</h2>
          <p className="mt-1 text-sm text-muted">Administra las ofertas y avisos que publicaste.</p>
        </div>
        <button type="button" onClick={onPublish} className="pg-primary"><Plus aria-hidden="true" className="size-4" /> Publicar aviso</button>
      </header>

      {status === 'loading' && <p role="status" className="pg-surface p-5 text-sm text-muted">Cargando tus publicaciones…</p>}
      {status === 'error' && <p role="alert" className="pg-surface p-5 text-sm text-muted">No se pudieron cargar tus publicaciones. <button type="button" onClick={onRetry} className="font-bold underline">Reintentar</button></p>}
      {status === 'ready' && ads.length === 0 && <p className="pg-surface p-5 text-sm text-muted">Aún no tienes publicaciones.</p>}
      {status === 'ready' && ads.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold text-ink">
            Buscar publicación
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Título, categoría o distrito" className="pg-field mt-1" />
          </label>
          <label className="block text-sm font-semibold text-ink">
            Filtrar por estado
            <select value={filter} onChange={(event) => setFilter(event.target.value)} className="pg-field mt-1">
              <option value="">Todos los estados</option>
              <option value="closed">Cerrados</option>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          </div>
          <p role="status" className="text-sm text-muted">{visibleAds.length === 1 ? '1 publicación encontrada' : `${visibleAds.length} publicaciones encontradas`}</p>
          {visibleAds.length === 0 && <div className="pg-surface p-5 text-sm text-muted">No encontramos publicaciones con esos filtros. <button type="button" onClick={() => { setFilter(''); setQuery(''); }} className="min-h-10 font-semibold underline">Limpiar filtros</button></div>}
          {visibleAds.map((ad) => (
            <article key={ad.id} className="pg-surface p-4 sm:p-5">
              <div className="flex items-start gap-3 sm:gap-4">
                {ad.mediaUrls[0] ? (
                  <AdImage authenticated src={ad.mediaUrls[0]} alt="" loading="lazy" className="size-16 shrink-0 rounded-xl object-cover sm:size-20" />
                ) : (
                  <DefaultAdCover
                    type={ad.type}
                    category={ad.category}
                    variant="thumb"
                    className="size-16 rounded-xl sm:size-20"
                  />
                )}
                <div className="min-w-0">
                  <p className="flex flex-wrap gap-2 text-xs font-bold text-muted">
                    <span className={ad.type === 'offer' ? 'text-accent-ink' : 'text-success-ink'}>{ad.type === 'offer' ? 'Oferta' : 'Aviso'}</span>
                    <span className={`rounded-full px-2 ${statusTones[ad.status]}`}>{ad.sold ? 'Vendido' : ad.closedByOwner ? (ad.type === 'need' ? 'Aviso cerrado' : 'Oferta cerrada') : statusLabels[ad.status]}</span>
                  </p>
                  <h3 className="mt-1 wrap-anywhere text-lg font-extrabold text-ink">{ad.title}</h3>
                  <p className="mt-1 text-sm text-muted">{ad.district}{ad.pricePen > 0 && ' · S/ ' + ad.pricePen.toFixed(2)}</p>
                  <p className="mt-1 text-sm text-muted">Del {formatPeruTime(ad.startsAt)} al {formatPeruTime(ad.expiresAt)} (Perú)</p>
                  {ad.status === 'active' && <p className="text-sm font-semibold text-accent-ink">{remainingTime(ad.expiresAt, serverNow())}</p>}
                </div>
              </div>
              {ad.status === 'rejected' && (
                <div className="mt-4 rounded-xl border border-danger-line bg-danger-soft p-3 text-sm">
                  <p className="flex items-center gap-2 font-semibold text-danger-ink">
                    <CircleAlert aria-hidden="true" className="size-4 shrink-0" /> Motivo del rechazo
                  </p>
                  <p className="mt-1 wrap-anywhere text-muted">{rejectionReason(ad) || 'El motivo todavía no está disponible para tu cuenta.'}</p>
                  <p className="mt-1 text-xs text-muted">El aviso está fuera del catálogo. Puedes editarlo desde esta pantalla.</p>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {ad.status !== 'expired' && !ad.closedByOwner && <button type="button" disabled={busy} onClick={() => { setEditing(ad.id); setFeedback(null); }} className={action}><Pencil aria-hidden="true" className="size-4" /> Editar</button>}
                {['active', 'scheduled', 'pending', 'paused'].includes(ad.status) && (
                  <button type="button" disabled={busy} className={action} onClick={() => void update(
                    ad,
                    { status: ad.status === 'paused' ? 'active' : 'paused' },
                    ad.status === 'paused' ? 'Publicación reanudada.' : 'Publicación pausada.',
                  )}>{ad.status === 'paused' ? 'Reactivar' : 'Pausar'}</button>
                )}
                {ad.status === 'expired' && ad.moderationStatus === 'approved' && !ad.closedByOwner && (
                  <button type="button" disabled={busy} className={action} onClick={() => void renew(ad)}>Renovar por 30 días</button>
                )}
                <button type="button" className={action} aria-expanded={history === ad.id} onClick={() => setHistory(history === ad.id ? null : ad.id)}>Historial</button>
                {(ad.status === 'active' || ad.status === 'paused') && <>
                  {ad.type === 'offer' && <button type="button" disabled={busy} className={action} onClick={() => void closeListing(ad, true)}>Marcar vendido</button>}
                  <button type="button" disabled={busy} className={action} onClick={() => void closeListing(ad, false)}>{ad.type === 'need' ? 'Ya no lo necesito' : 'Cerrar oferta'}</button>
                </>}
                <button type="button" onClick={() => onStats(ad)} className={action}><BarChart3 aria-hidden="true" className="size-4" /> Estadísticas</button>
                <button type="button" disabled className={action} aria-describedby="delete-availability">Eliminar</button>
              </div>
              {history === ad.id && <PublicationHistory ad={ad} />}
              {editing === ad.id && ad.status !== 'expired' && !ad.closedByOwner && (
                <form onSubmit={(event) => save(event, ad)} className="mt-4 grid gap-3 rounded-2xl bg-canvas p-3 sm:grid-cols-2 sm:p-4">
                  <label className="text-sm font-semibold text-ink sm:col-span-2">Título
                    <input name="title" defaultValue={ad.title} autoFocus required minLength={5} maxLength={120} className="pg-field mt-1" />
                  </label>
                  <label className="text-sm font-semibold text-ink sm:col-span-2">Descripción
                    <textarea name="description" defaultValue={publicAdContact(ad.description).description} required minLength={15} maxLength={2000} rows={4} className="pg-field mt-1" />
                  </label>
                  <label className="text-sm font-semibold text-ink sm:col-span-2">WhatsApp público (opcional, +51)
                    <input name="whatsapp" type="tel" inputMode="numeric" pattern="9[0-9]{8}" maxLength={9} defaultValue={publicAdContact(ad.description).phone} className="pg-field mt-1" />
                    <span className="mt-1 block text-xs font-normal text-muted">Deja este campo vacío para quitar WhatsApp del aviso.</span>
                  </label>
                  <label className="text-sm font-semibold text-ink">Categoría
                    <select name="category" defaultValue={ad.category} className="pg-field mt-1">
                      {AD_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                    </select>
                  </label>
                  <label className="text-sm font-semibold text-ink">Distrito
                    <select name="district" defaultValue={ad.district} className="pg-field mt-1">
                      {AYACUCHO_DISTRICTS.map((district) => <option key={district}>{district}</option>)}
                    </select>
                  </label>
                  <label className="text-sm font-semibold text-ink">{ad.type === 'offer' ? 'Precio (S/)' : 'Presupuesto (S/)'}
                    <input name="pricePen" type="number" defaultValue={ad.pricePen} required min={0} max={1000000} step="0.01" className="pg-field mt-1" />
                  </label>
                  <div className="flex flex-wrap items-end gap-2">
                    <button type="submit" disabled={busy} className="pg-primary">{busy ? 'Guardando…' : 'Guardar cambios'}</button>
                    <button type="button" disabled={busy} onClick={() => { setEditing(null); setFeedback(null); }} className={action}>Cancelar</button>
                  </div>
                </form>
              )}
              {feedback?.id === ad.id && feedback.error && <p role="alert" className="mt-3 text-sm font-semibold text-danger-ink">{feedback.message}</p>}
            </article>
          ))}
          {feedback && !feedback.error && <p role="status" className="rounded-xl bg-success-soft p-3 text-sm font-semibold text-success-ink">{feedback.message}</p>}
          <p id="delete-availability" className="text-sm text-muted">La eliminación definitiva está pendiente de integración. Puedes pausar un aviso activo para retirarlo del catálogo.</p>
        </>
      )}
    </main>
  );
}
