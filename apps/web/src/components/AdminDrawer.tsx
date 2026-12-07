import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, ClipboardList, Flag, LayoutDashboard, Megaphone, RefreshCw, Shield, Users, X } from 'lucide-react';
import {
  AD_CATEGORIES,
  AD_STATUSES,
  AYACUCHO_DISTRICTS,
  type AdCategory,
  type AdDTO,
  type AdType,
  type AyacuchoDistrict,
  type ModerationLogDTO,
} from '@anunciaedge/shared';
import { api } from '../lib/api.js';

import { AdminAccounts } from './AdminAccounts.js';
import { AdminReports } from './AdminReports.js';

interface AdminDrawerProps {
  currentUserId: string;
  initialSection?: (typeof sections)[number]['id'];
  onClose: () => void;
  onReviewed: () => void;
}

const sections = [
  { id: 'overview', label: 'Resumen', icon: LayoutDashboard },
  { id: 'users', label: 'Usuarios', icon: Users },
  { id: 'publications', label: 'Publicaciones', icon: Megaphone },
  { id: 'moderation', label: 'Moderación', icon: Shield },
  { id: 'reports', label: 'Reportes', icon: Flag },
] as const;

const statusLabels: Record<AdDTO['status'], string> = {
  active: 'Activos',
  scheduled: 'Programados',
  pending: 'En revisión',
  paused: 'Pausados',
  rejected: 'Rechazados',
  expired: 'Vencidos',
};

const verdictLabels = { approved: 'Aprobado', flagged: 'Por aprobar', rejected: 'Rechazado' };
const numberFormat = new Intl.NumberFormat('es-PE');
const emptyFilters = {
  q: '',
  type: '' as AdType | '',
  district: '' as AyacuchoDistrict | '',
  category: '' as AdCategory | '',
};

type Overview = Awaited<ReturnType<typeof api.adminOverview>>['data'];
type PublicationFilters = typeof emptyFilters;

function AdminPublications() {
  const [draft, setDraft] = useState<PublicationFilters>(emptyFilters);
  const [filters, setFilters] = useState<PublicationFilters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ items: AdDTO[]; total: number } | null>(null);
  const [error, setError] = useState('');
  const pageSize = 12;

  useEffect(() => {
    let current = true;
    setResult(null);
    setError('');
    void api.listAds({
      q: filters.q || undefined,
      type: filters.type || undefined,
      district: filters.district || undefined,
      category: filters.category || undefined,
      page,
      limit: pageSize,
    }).then(({ data }) => {
      if (!current) return;
      const lastPage = Math.max(1, Math.ceil(data.pagination.total / pageSize));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setResult({ items: data.items, total: data.pagination.total });
    }).catch((err: unknown) => {
      if (current) setError(err instanceof Error ? err.message : 'No se pudieron cargar las publicaciones.');
    });
    return () => { current = false; };
  }, [filters, page, reload]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters({ ...draft, q: draft.q.trim() });
  }

  return (
    <section className="space-y-4" aria-labelledby="admin-active-publications">
      <div>
        <h4 id="admin-active-publications" className="text-base font-bold text-ink">Publicaciones activas</h4>
        <p className="mt-1 text-sm text-muted">Consulta los avisos visibles en el catálogo. Las decisiones de revisión están en Moderación.</p>
      </div>
      <form onSubmit={applyFilters} className="pg-surface grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-semibold text-ink">
          Buscar aviso
          <input className="pg-field mt-1" value={draft.q} maxLength={120} onChange={(event) => setDraft({ ...draft, q: event.target.value })} placeholder="Título o palabra clave" />
        </label>
        <label className="text-sm font-semibold text-ink">
          Tipo
          <select className="pg-field mt-1" value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value as PublicationFilters['type'] })}>
            <option value="">Todos</option>
            <option value="offer">Ofertas</option>
            <option value="need">Avisos</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-ink">
          Distrito
          <select className="pg-field mt-1" value={draft.district} onChange={(event) => setDraft({ ...draft, district: event.target.value as PublicationFilters['district'] })}>
            <option value="">Todos</option>
            {AYACUCHO_DISTRICTS.map((district) => <option key={district}>{district}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold text-ink">
          Categoría
          <select className="pg-field mt-1" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as PublicationFilters['category'] })}>
            <option value="">Todas</option>
            {AD_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
          <button type="submit" className="pg-primary">Aplicar filtros</button>
          <button type="button" onClick={() => {
            setDraft(emptyFilters);
            setFilters(emptyFilters);
            setPage(1);
          }} className="min-h-11 rounded-xl px-3 text-sm font-bold text-muted hover:bg-subtle">Limpiar</button>
        </div>
      </form>
      {error ? (
        <div role="alert" className="rounded-xl bg-danger-soft p-4 text-sm text-danger-ink">
          {error} <button type="button" className="font-bold underline" onClick={() => setReload((value) => value + 1)}>Reintentar</button>
        </div>
      ) : !result ? (
        <p role="status" className="text-sm text-muted">Cargando publicaciones…</p>
      ) : result.items.length === 0 ? (
        <p className="pg-surface p-5 text-sm text-muted">No hay publicaciones activas con estos filtros.</p>
      ) : (
        <>
          <p role="status" className="text-sm font-semibold text-muted">{numberFormat.format(result.total)} publicaciones encontradas</p>
          <ul className="grid gap-3 lg:grid-cols-2">
            {result.items.map((ad) => (
              <li key={ad.id} className="pg-surface min-w-0 p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${ad.type === 'offer' ? 'bg-accent-soft text-accent-ink' : 'bg-success-soft text-success-ink'}`}>
                    {ad.type === 'offer' ? 'Oferta' : 'Aviso'}
                  </span>
                  {ad.isFeatured && <span className="text-xs font-bold text-accent-ink">Destacado</span>}
                </div>
                <h4 className="wrap-anywhere text-base font-extrabold text-ink">{ad.title}</h4>
                <p className="mt-2 text-xs text-muted">{ad.district} · {ad.category}</p>
                <p className="mt-1 text-sm font-bold text-ink">S/ {ad.pricePen.toFixed(2)}</p>
                {ad.authorName && <p className="mt-1 wrap-anywhere text-xs text-muted">Publicado por {ad.authorName}</p>}
                <details className="mt-3 border-t border-line pt-2 text-sm text-muted">
                  <summary className="cursor-pointer font-semibold">Ver descripción</summary>
                  <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{ad.description}</p>
                </details>
              </li>
            ))}
          </ul>
          {(page > 1 || page * pageSize < result.total) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold disabled:opacity-50">Anterior</button>
              <span className="text-sm text-muted">Página {page} de {Math.ceil(result.total / pageSize)}</span>
              <button type="button" disabled={page * pageSize >= result.total} onClick={() => setPage(page + 1)} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold disabled:opacity-50">Siguiente</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function AdminDrawer({ currentUserId, initialSection = 'overview', onClose, onReviewed }: AdminDrawerProps) {
  const [section, setSection] = useState<(typeof sections)[number]['id']>(initialSection);
  const [logs, setLogs] = useState<ModerationLogDTO[]>([]);
  const [publicationStatus, setPublicationStatus] = useState<AdDTO['status']>('active');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [verdict, setVerdict] = useState('');
  const [review, setReview] = useState<{ log: ModerationLogDTO; decision: 'approve' | 'reject' } | null>(null);
  const [reason, setReason] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    const [summary, moderation] = await Promise.allSettled([api.adminOverview(), api.adminModerationLogs()]);
    if (summary.status === 'fulfilled') setOverview(summary.value.data);
    if (moderation.status === 'fulfilled') setLogs(moderation.value.data.logs);
    const failed = summary.status === 'rejected' ? summary : moderation;
    if (failed.status === 'rejected') {
      setError(failed.reason instanceof Error ? failed.reason.message : 'No se pudieron cargar todos los datos de administración.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const latestLogs = new Map<string, ModerationLogDTO>();
  for (const log of logs) {
    if (!latestLogs.has(log.adId)) latestLogs.set(log.adId, log);
  }
  const pendingReviewCount = logs.filter(
    (log) => !log.reviewedBy && log.verdict !== 'approved' && latestLogs.get(log.adId)?.id === log.id,
  ).length;

  const normalizedQuery = query.trim().toLocaleLowerCase('es-PE');
  const filteredLogs = logs.filter((log) =>
    (!verdict || log.verdict === verdict) &&
    (!normalizedQuery || [log.adTitle, log.adDistrict, log.reason, log.adId].some((value) =>
      value?.toLocaleLowerCase('es-PE').includes(normalizedQuery))),
  );

  function beginReview(log: ModerationLogDTO, decision: 'approve' | 'reject') {
    setReason('');
    setReviewError('');
    setNotice('');
    setReview({ log, decision });
  }

  async function confirmReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review || saving) return;
    const comment = reason.trim();
    if ((review.decision === 'reject' || comment) && comment.length < 3) {
      setReviewError('Escribe un motivo de al menos 3 caracteres.');
      return;
    }
    setSaving(true);
    setReviewError('');
    try {
      await api.adminReview(review.log.adId, review.decision, review.log.revision, comment || undefined);
      setNotice(review.decision === 'approve' ? 'Aviso aprobado.' : 'Aviso rechazado.');
      setReview(null);
      onReviewed();
      await loadData();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'No se pudo guardar la revisión.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        className="flex h-full w-full max-w-6xl flex-col bg-canvas shadow-2xl"
      >
        <header className="pg-hero flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Shield aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-accent-soft p-2.5 text-ink" />
            <h2 id="admin-title" className="text-xl font-extrabold tracking-tight sm:text-2xl">Administración</h2>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Cerrar administración" className="pg-close"><X aria-hidden="true" className="size-5" /></button>
        </header>

        <nav aria-label="Secciones de administración" className="grid grid-cols-2 gap-2 border-b border-line bg-surface p-3 sm:grid-cols-3 sm:px-6 lg:grid-cols-5">
          {sections.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 text-sm font-bold ${section === id ? 'bg-accent-soft text-accent-ink' : 'text-muted hover:bg-subtle'}`}>
              <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
              {id === 'moderation' && pendingReviewCount > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-extrabold leading-none text-slate-950">
                  {pendingReviewCount}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {section !== 'reports' && section !== 'users' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              {loading && <span role="status" className="text-sm text-muted">Actualizando panel…</span>}
              {!loading && error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p>}
              <button type="button" onClick={() => void loadData()} disabled={loading || saving} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold text-ink disabled:opacity-50">
                <RefreshCw aria-hidden="true" className="size-4" /> Actualizar
              </button>
            </div>
          )}

          {section === 'overview' && (
            <section aria-labelledby="admin-overview">
              <h3 id="admin-overview" className="mb-3 text-xl font-extrabold text-ink">Resumen del marketplace</h3>
              {overview && (
                <>
                  {pendingReviewCount > 0 && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-line bg-accent-soft p-4">
                      <div>
                        <p className="text-sm font-extrabold text-accent-ink">
                          {pendingReviewCount === 1
                            ? 'Hay 1 oferta pendiente de aprobación'
                            : `Hay ${pendingReviewCount} ofertas pendientes de aprobación`}
                        </p>
                        <p className="text-xs text-muted">
                          Revísalas en Moderación para aceptarlas o rechazarlas.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setVerdict('flagged');
                          setSection('moderation');
                        }}
                        className="pg-primary"
                      >
                        Revisar ahora
                      </button>
                    </div>
                  )}
                  <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {[
                      ['Usuarios', overview.usersTotal],
                      ['Publicaciones', overview.adsByStatus.reduce((total, item) => total + item.total, 0)],
                      ['Casos sin revisión', overview.pendingEscalations],
                      ['Campañas pagadas', overview.paidCampaignsTotal],
                    ].map(([label, value]) => (
                      <div key={label} className="pg-surface p-4">
                        <dt className="text-sm font-semibold text-muted">{label}</dt>
                        <dd className="mt-1 text-2xl font-extrabold text-ink">{numberFormat.format(Number(value))}</dd>
                      </div>
                    ))}
                  </dl>
                  <section className="pg-surface mt-4 p-4">
                    <h4 className="mb-3 text-base font-extrabold text-ink">Publicaciones por estado</h4>
                    <dl className="divide-y divide-line">
                      {AD_STATUSES.map((status) => (
                        <div key={status} className="flex justify-between gap-3 py-2 text-sm text-muted">
                          <dt><button type="button" onClick={() => {
                            if (status === 'pending') {
                              setQuery('');
                              setVerdict('flagged');
                              setSection('moderation');
                            } else {
                              setPublicationStatus(status);
                              setSection('publications');
                            }
                          }} className="min-h-10 font-semibold text-ink hover:underline">{statusLabels[status]}</button></dt>
                          <dd className="font-bold text-ink">{numberFormat.format(overview.adsByStatus.find((item) => item.status === status)?.total ?? 0)}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                </>
              )}
            </section>
          )}

          {section === 'users' && <AdminAccounts currentUserId={currentUserId} registered={overview?.usersTotal} onChanged={() => { void loadData(); onReviewed(); }} />}

          {section === 'publications' && (
            <section aria-labelledby="admin-publications" className="space-y-4">
              <h3 id="admin-publications" className="text-xl font-extrabold text-ink">Publicaciones</h3>
              <div role="group" aria-label="Estado de la publicación" className="flex flex-wrap gap-2">
                {AD_STATUSES.map((status) => (
                  <button key={status} type="button" onClick={() => setPublicationStatus(status)} aria-pressed={publicationStatus === status}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-muted hover:bg-subtle aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-accent-ink">
                    {statusLabels[status]}
                    {overview && <span className="tabular-nums">{numberFormat.format(overview.adsByStatus.find((item) => item.status === status)?.total ?? 0)}</span>}
                  </button>
                ))}
              </div>
              {publicationStatus === 'active' ? <AdminPublications /> : (
                <div className="pg-surface space-y-2 p-4">
                  <h4 className="font-bold text-ink">{statusLabels[publicationStatus]}</h4>
                  <p className="text-sm text-muted">El resumen muestra el total en este estado. El listado individual está pendiente de integración.</p>
                  {(publicationStatus === 'pending' || publicationStatus === 'rejected') && (
                    <button type="button" onClick={() => {
                      setQuery('');
                      setVerdict(publicationStatus === 'rejected' ? 'rejected' : '');
                      setSection('moderation');
                    }} className="min-h-10 text-sm font-semibold text-accent-ink underline">Ver historial de moderación</button>
                  )}
                </div>
              )}
            </section>
          )}

          {section === 'reports' && (
            <AdminReports
              onResolved={() => {
                onReviewed();
                void loadData();
              }}
            />
          )}

          {section === 'moderation' && (
            <section aria-labelledby="admin-moderation" className="space-y-4">
              <div>
                <h3 id="admin-moderation" className="text-xl font-extrabold text-ink">Moderación y aprobación de ofertas</h3>
                <p className="mt-1 text-sm text-muted">Aprueba o rechaza las ofertas pendientes antes de que aparezcan en el catálogo público.</p>
              </div>
              <div className="pg-surface grid gap-3 p-4 sm:grid-cols-2">
                <label className="text-sm font-semibold text-ink">
                  Buscar caso
                  <input value={query} onChange={(event) => setQuery(event.target.value)} className="pg-field mt-1" placeholder="Aviso, distrito o motivo" />
                </label>
                <label className="text-sm font-semibold text-ink">
                  Resultado
                  <select value={verdict} onChange={(event) => setVerdict(event.target.value)} className="pg-field mt-1">
                    <option value="">Todos</option>
                    {Object.entries(verdictLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>

              {notice && <p role="status" className="rounded-xl bg-success-soft p-3 text-sm text-success-ink">{notice}</p>}

              {review && (
                <form onSubmit={confirmReview} className="pg-surface space-y-3 border-accent-line p-4">
                  <h4 className="wrap-anywhere text-base font-extrabold text-ink">{review.decision === 'approve' ? 'Aprobar' : 'Rechazar'} {review.log.adTitle ?? review.log.adId}</h4>
                  <label className="block text-sm font-semibold text-ink">
                    Motivo{review.decision === 'approve' ? ' (opcional)' : ''}
                    <textarea autoFocus value={reason} onChange={(event) => setReason(event.target.value)} required={review.decision === 'reject'} maxLength={500} disabled={saving} className="pg-field mt-1" rows={3} />
                  </label>
                  {reviewError && <p role="alert" className="text-sm text-danger-ink">{reviewError}</p>}
                  <div className="flex gap-2">
                    <button type="submit" disabled={saving} className="pg-primary">{saving ? 'Guardando…' : 'Confirmar decisión'}</button>
                    <button type="button" disabled={saving} onClick={() => setReview(null)} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-subtle">Cancelar</button>
                  </div>
                </form>
              )}

              {!loading && !error && filteredLogs.length === 0 && (
                <p className="pg-surface flex items-center gap-2 p-4 text-sm text-muted"><ClipboardList aria-hidden="true" className="size-5" /> No hay casos que coincidan con los filtros.</p>
              )}
              <ul className="space-y-3">
                {filteredLogs.map((log) => (
                  <li key={log.id} className="pg-surface p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="min-w-0 wrap-anywhere text-base font-extrabold text-ink">{log.adTitle ?? log.adId}</h4>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${log.verdict === 'approved' ? 'bg-success-soft text-success-ink' : log.verdict === 'flagged' ? 'bg-accent-soft text-accent-ink' : 'bg-danger-soft text-danger-ink'}`}>
                        {verdictLabels[log.verdict]}
                      </span>
                    </div>
                    <p className="mt-1 wrap-anywhere text-sm text-muted">{log.reason}</p>
                    <p className="mt-2 text-xs text-muted">
                      {[log.adDistrict, log.reviewedBy ? 'Revisión manual' : `Confianza de IA: ${Math.round(log.aiConfidence * 100)}%`].filter(Boolean).join(' · ')}
                      {' · '}<time dateTime={log.createdAt.slice(0, 10)}>{log.createdAt.slice(0, 10)}</time>
                    </p>
                    {log.adDescription && <details className="mt-2 text-sm text-muted"><summary className="cursor-pointer font-semibold">Ver contenido del aviso</summary><p className="mt-2 whitespace-pre-wrap wrap-anywhere">{log.adDescription}</p></details>}
                    {!log.reviewedBy && log.verdict !== 'approved' && latestLogs.get(log.adId)?.id === log.id && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => beginReview(log, 'approve')} disabled={saving || loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-success-soft px-3 text-sm font-bold text-success-ink hover:bg-success-soft disabled:opacity-50"><CheckCircle2 aria-hidden="true" className="size-4" /> Aprobar</button>
                        <button type="button" onClick={() => beginReview(log, 'reject')} disabled={saving || loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-danger-soft px-3 text-sm font-bold text-danger-ink hover:bg-danger-soft disabled:opacity-50"><X aria-hidden="true" className="size-4" /> Rechazar</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
