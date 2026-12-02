import { useState, type FormEvent } from 'react';
import { ArrowLeft, BarChart3, Pencil, Plus } from 'lucide-react';
import { AD_CATEGORIES, AYACUCHO_DISTRICTS, updateAdSchema, type AdDTO } from '@anunciaedge/shared';
import { api } from '../lib/api.js';

const statusLabels: Record<AdDTO['status'], string> = {
  active: 'Activo',
  pending: 'En revisión',
  paused: 'Pausado',
  rejected: 'Rechazado',
  expired: 'Vencido',
};
const action = 'inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';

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
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ id: string; message: string; error?: boolean } | null>(null);
  const visibleAds = filter ? ads.filter((ad) => ad.status === filter) : ads;

  async function update(ad: AdDTO, changes: Parameters<typeof api.updateAd>[1], message: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const { data } = await api.updateAd(ad.id, changes);
      if (!data.ad) throw new Error('La publicación ya no está disponible.');
      if (changes.status && data.ad.status !== changes.status) {
        throw new Error('El estado del aviso cambió. Actualiza tus publicaciones e inténtalo de nuevo.');
      }
      onUpdated(data.ad);
      setEditing(null);
      setFeedback({ id: ad.id, message });
    } catch (err) {
      setFeedback({ id: ad.id, error: true, message: err instanceof Error ? err.message : 'No se pudo actualizar el aviso.' });
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>, ad: AdDTO) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = updateAdSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) {
      setFeedback({ id: ad.id, error: true, message: 'Revisa el título, la descripción y el monto ingresados.' });
      return;
    }
    void update(ad, parsed.data, 'Cambios guardados.');
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-950">
        <ArrowLeft aria-hidden="true" className="size-4" /> Mi cuenta
      </button>
      <header className="pg-hero flex flex-wrap items-center justify-between gap-4 rounded-3xl p-5 sm:p-7">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Mis publicaciones</h2>
          <p className="mt-1 text-sm text-slate-200">Administra las ofertas y solicitudes que publicaste.</p>
        </div>
        <button type="button" onClick={onPublish} className="pg-primary"><Plus aria-hidden="true" className="size-4" /> Publicar aviso</button>
      </header>

      {status === 'loading' && <p role="status" className="pg-surface p-5 text-sm text-slate-700">Cargando tus publicaciones…</p>}
      {status === 'error' && <p role="alert" className="pg-surface p-5 text-sm text-slate-700">No se pudieron cargar tus publicaciones. <button type="button" onClick={onRetry} className="font-bold underline">Reintentar</button></p>}
      {status === 'ready' && ads.length === 0 && <p className="pg-surface p-5 text-sm text-slate-700">Aún no tienes publicaciones.</p>}
      {status === 'ready' && ads.length > 0 && (
        <>
          <label className="block w-full max-w-xs text-sm font-semibold text-slate-800">
            Filtrar por estado
            <select value={filter} onChange={(event) => setFilter(event.target.value)} className="pg-field mt-1">
              <option value="">Todos los estados</option>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {visibleAds.length === 0 && <p className="pg-surface p-5 text-sm text-slate-700">No tienes publicaciones en este estado.</p>}
          {visibleAds.map((ad) => (
            <article key={ad.id} className="pg-surface p-4 sm:p-5">
              <div className="flex items-start gap-3 sm:gap-4">
                {ad.mediaUrls[0] && <img src={ad.mediaUrls[0]} alt="" loading="lazy" className="size-16 shrink-0 rounded-xl object-cover sm:size-20" />}
                <div className="min-w-0">
                  <p className="flex flex-wrap gap-2 text-xs font-bold text-slate-700">
                    <span className={ad.type === 'offer' ? 'text-amber-800' : 'text-emerald-800'}>{ad.type === 'offer' ? 'Oferta' : 'Solicitud'}</span>
                    <span className="rounded-full bg-slate-100 px-2">{statusLabels[ad.status]}</span>
                  </p>
                  <h3 className="mt-1 wrap-anywhere text-lg font-extrabold text-slate-950">{ad.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{ad.district} · S/ {ad.pricePen.toFixed(2)}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => { setEditing(ad.id); setFeedback(null); }} className={action}><Pencil aria-hidden="true" className="size-4" /> Editar</button>
                {(ad.status === 'active' || ad.status === 'paused') && (
                  <button type="button" disabled={busy} className={action} onClick={() => void update(
                    ad,
                    { status: ad.status === 'active' ? 'paused' : 'active' },
                    ad.status === 'active' ? 'Publicación pausada.' : 'Publicación reactivada.',
                  )}>{ad.status === 'active' ? 'Pausar' : 'Reactivar'}</button>
                )}
                <button type="button" onClick={() => onStats(ad)} className={action}><BarChart3 aria-hidden="true" className="size-4" /> Estadísticas</button>
                <button type="button" disabled className={action} aria-describedby="delete-availability">Eliminar</button>
              </div>
              {editing === ad.id && (
                <form onSubmit={(event) => save(event, ad)} className="mt-4 grid gap-3 rounded-2xl bg-slate-50 p-3 sm:grid-cols-2 sm:p-4">
                  <label className="text-sm font-semibold text-slate-800 sm:col-span-2">Título
                    <input name="title" defaultValue={ad.title} autoFocus required minLength={5} maxLength={120} className="pg-field mt-1" />
                  </label>
                  <label className="text-sm font-semibold text-slate-800 sm:col-span-2">Descripción
                    <textarea name="description" defaultValue={ad.description} required minLength={15} maxLength={2000} rows={4} className="pg-field mt-1" />
                  </label>
                  <label className="text-sm font-semibold text-slate-800">Categoría
                    <select name="category" defaultValue={ad.category} className="pg-field mt-1">
                      {AD_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                    </select>
                  </label>
                  <label className="text-sm font-semibold text-slate-800">Distrito
                    <select name="district" defaultValue={ad.district} className="pg-field mt-1">
                      {AYACUCHO_DISTRICTS.map((district) => <option key={district}>{district}</option>)}
                    </select>
                  </label>
                  <label className="text-sm font-semibold text-slate-800">{ad.type === 'offer' ? 'Precio (S/)' : 'Presupuesto (S/)'}
                    <input name="pricePen" type="number" defaultValue={ad.pricePen} required min={0} max={1000000} step="0.01" className="pg-field mt-1" />
                  </label>
                  <div className="flex flex-wrap items-end gap-2">
                    <button type="submit" disabled={busy} className="pg-primary">{busy ? 'Guardando…' : 'Guardar cambios'}</button>
                    <button type="button" disabled={busy} onClick={() => { setEditing(null); setFeedback(null); }} className={action}>Cancelar</button>
                  </div>
                </form>
              )}
              {feedback?.id === ad.id && feedback.error && <p role="alert" className="mt-3 text-sm font-semibold text-rose-800">{feedback.message}</p>}
            </article>
          ))}
          {feedback && !feedback.error && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">{feedback.message}</p>}
          <p id="delete-availability" className="text-sm text-slate-600">La eliminación definitiva está pendiente de integración. Puedes pausar un aviso activo para retirarlo del catálogo.</p>
        </>
      )}
    </main>
  );
}
