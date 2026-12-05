import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  KeyRound,
  Megaphone,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  api,
  type AccountAction,
  type AdminAccount,
  type AdminUserActivity,
} from '../lib/api.js';

const roleLabels = { admin: 'Administrador', mype: 'MYPE', client: 'Cliente' };
const actions = {
  suspend: 'Bloquear cuenta',
  reactivate: 'Desbloquear cuenta',
  delete: 'Eliminar cuenta',
  recover: 'Enviar recuperación',
};
const explanations = {
  suspend: 'El usuario perderá el acceso inmediatamente y no podrá iniciar sesión hasta que lo desbloquees.',
  reactivate: 'El usuario podrá volver a iniciar sesión y operar con normalidad.',
  delete: 'Se eliminarán permanentemente la cuenta, sus publicaciones, pedidos y fotos en R2. Esta acción no se puede deshacer.',
  recover: 'Se enviarán instrucciones de recuperación de acceso al correo registrado.',
};
const messages = {
  suspend: 'Cuenta bloqueada correctamente.',
  reactivate: 'Cuenta desbloqueada y activa.',
  delete: 'Cuenta y datos eliminados permanentemente.',
  recover: 'Instrucciones de recuperación enviadas.',
};

const adStatusLabels: Record<string, string> = {
  active: 'Activo',
  scheduled: 'Programado',
  pending: 'En revisión',
  paused: 'Pausado',
  rejected: 'Rechazado',
  expired: 'Vencido',
};

const button =
  'inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-bold text-ink transition hover:bg-subtle disabled:opacity-50';

function initialsOf(name: string) {
  return name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((p) => Array.from(p)[0] ?? '')
    .join('')
    .toLocaleUpperCase('es-PE');
}

export function AdminAccounts({
  currentUserId,
  registered,
  onChanged,
}: {
  currentUserId: string;
  registered?: number;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'suspended'>('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<{ items: AdminAccount[]; total: number } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<{ account: AdminAccount; action: AccountAction } | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const [activityUserId, setActivityUserId] = useState<string | null>(null);
  const [activity, setActivity] = useState<AdminUserActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');

  useEffect(() => {
    let current = true;
    setData(null);
    setError('');
    api
      .adminAccounts(query, page, statusFilter)
      .then((result) => {
        if (!current) return;
        const lastPage = Math.max(1, Math.ceil(result.total / 20));
        if (page > lastPage) setPage(lastPage);
        else setData(result);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        const message = reason instanceof Error ? reason.message : '';
        setError(
          !message || message.includes('Ruta no encontrada') || message === 'Error HTTP 404'
            ? 'El listado y las acciones estarán disponibles cuando se conecte el servicio de cuentas.'
            : message,
        );
      });
    return () => {
      current = false;
    };
  }, [query, page, statusFilter, refresh]);

  async function openActivity(account: AdminAccount) {
    setActivityUserId(account.id);
    setActivity(null);
    setActivityError('');
    setActivityLoading(true);
    try {
      const res = await api.adminAccountActivity(account.id);
      setActivity(res.data);
    } catch (err) {
      setActivityError(err instanceof Error ? err.message : 'No se pudo cargar la actividad del usuario.');
    } finally {
      setActivityLoading(false);
    }
  }

  function selectAction(account: AdminAccount, action: AccountAction) {
    setTarget({ account, action });
    setConfirmation('');
    setNotice('');
  }

  async function apply() {
    if (submitting.current || !target || (target.action === 'delete' && confirmation !== target.account.email)) {
      return;
    }
    submitting.current = true;
    setBusy(true);
    setNotice('');
    try {
      await api.adminAccountAction(target.account.id, target.action);
      setNotice(messages[target.action]);
      if (target.action === 'delete' && activityUserId === target.account.id) {
        setActivityUserId(null);
        setActivity(null);
      } else if (activityUserId === target.account.id) {
        void openActivity(target.account);
      }
      setTarget(null);
      setRefresh((n) => n + 1);
      onChanged();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'No se pudo completar la operación.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="admin-users" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="admin-users" className="text-xl font-extrabold text-ink">
            Control total de cuentas
          </h3>
          <p className="text-xs text-muted">
            Supervisa la actividad de cada usuario, bloquea accesos o elimina cuentas directamente en D1 y R2.
            {registered !== undefined && ` · ${registered} registradas`}
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-subtle p-1 text-xs font-bold">
          {(
            [
              ['', 'Todas'],
              ['active', 'Activas'],
              ['suspended', 'Bloqueadas'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val || 'all'}
              type="button"
              onClick={() => {
                setStatusFilter(val);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 transition ${
                statusFilter === val ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form
        className="pg-surface flex flex-wrap items-end gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setTarget(null);
          setPage(1);
          setQuery(draft.trim());
          setRefresh((n) => n + 1);
        }}
      >
        <label className="min-w-0 flex-1 text-xs font-semibold text-muted">
          Buscar por nombre, correo o distrito
          <input
            disabled={busy}
            value={draft}
            type="search"
            maxLength={120}
            placeholder="Ej. soporte@tecniayacucho.pe o Huamanga"
            onChange={(event) => setDraft(event.target.value)}
            className="pg-field mt-1"
          />
        </label>
        <button disabled={busy} className="pg-primary">
          Buscar
        </button>
      </form>

      {target && (
        <form
          className="pg-surface space-y-3 border-danger-line bg-danger-soft/30 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void apply();
          }}
        >
          <h4 className="text-base font-extrabold text-ink">
            {actions[target.action]} · {target.account.name}
          </h4>
          <p className="break-all text-xs font-semibold text-muted">{target.account.email}</p>
          <p className="text-sm text-ink">{explanations[target.action]}</p>
          {target.action === 'delete' && (
            <label className="block text-xs font-semibold text-ink">
              Escribe el correo exacto de la cuenta para confirmar la eliminación permanente
              <input
                autoFocus
                className="pg-field mt-1"
                autoComplete="off"
                placeholder={target.account.email}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              className="pg-primary"
              disabled={busy || (target.action === 'delete' && confirmation !== target.account.email)}
            >
              {busy ? 'Procesando…' : 'Confirmar acción'}
            </button>
            <button className={button} type="button" disabled={busy} onClick={() => setTarget(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Panel de actividad detallada del usuario seleccionado */}
      {activityUserId && (
        <section className="pg-surface border-accent-line p-5 shadow-sm">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Activity aria-hidden="true" className="size-5 text-accent-ink" />
              <div>
                <h4 className="text-base font-extrabold text-ink">
                  Actividad de {activity?.account.name ?? 'usuario'}
                </h4>
                {activity && (
                  <p className="text-xs text-muted">
                    {activity.account.email} · {activity.account.district} ·{' '}
                    {activity.account.status === 'active' ? 'Cuenta activa' : 'Cuenta bloqueada'}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActivityUserId(null);
                setActivity(null);
              }}
              aria-label="Cerrar actividad"
              className="pg-close"
            >
              <X className="size-4" />
            </button>
          </div>

          {activityLoading && <p role="status" className="text-sm text-muted">Cargando historial de actividad…</p>}
          {activityError && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-xs text-danger-ink">{activityError}</p>}

          {activity && (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  ['Publicaciones', activity.summary.adsTotal],
                  ['Activas', activity.summary.activeAds],
                  ['Rechazadas', activity.summary.rejectedAds],
                  ['Pedidos', activity.summary.ordersTotal],
                  ['Campañas', activity.summary.campaignsTotal],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-xl bg-canvas p-3 text-center">
                    <dd className="text-xl font-extrabold text-ink">{val}</dd>
                    <dt className="text-[11px] font-semibold text-muted">{label}</dt>
                  </div>
                ))}
              </dl>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-line bg-canvas p-3.5">
                  <h5 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-muted">
                    <Megaphone className="size-3.5 text-accent-ink" /> Publicaciones recientes ({activity.ads.length})
                  </h5>
                  {activity.ads.length === 0 ? (
                    <p className="text-xs text-quiet">Aún no ha publicado avisos ni ofertas.</p>
                  ) : (
                    <ul className="max-h-56 space-y-2 overflow-y-auto">
                      {activity.ads.map((ad) => (
                        <li key={ad.id} className="rounded-xl bg-surface p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-ink">{ad.title}</span>
                            <span className="shrink-0 rounded-full bg-subtle px-2 py-0.5 text-[10px] font-bold text-muted">
                              {adStatusLabels[ad.status] ?? ad.status}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted">
                            {ad.type === 'offer' ? 'Oferta' : 'Aviso'} · {ad.district} · {ad.category}
                            {ad.pricePen > 0 ? ` · S/ ${ad.pricePen.toFixed(2)}` : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="rounded-2xl border border-line bg-canvas p-3.5">
                    <h5 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-muted">
                      <ShoppingBag className="size-3.5 text-accent-ink" /> Pedidos ({activity.orders.length})
                    </h5>
                    {activity.orders.length === 0 ? (
                      <p className="text-xs text-quiet">Sin pedidos registrados.</p>
                    ) : (
                      <ul className="max-h-28 space-y-1.5 overflow-y-auto text-xs">
                        {activity.orders.map((o) => (
                          <li key={o.id} className="rounded-lg bg-surface p-2">
                            <p className="font-semibold text-ink">{o.adTitle}</p>
                            <p className="text-[11px] text-muted">
                              {o.roleInOrder === 'seller' ? 'Vendedor' : 'Comprador'} · S/ {o.amountPen.toFixed(2)} · {o.status}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-2xl border border-line bg-canvas p-3.5">
                    <h5 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-muted">
                      <ShieldAlert className="size-3.5 text-accent-ink" /> Moderación ({activity.moderationLogs.length})
                    </h5>
                    {activity.moderationLogs.length === 0 ? (
                      <p className="text-xs text-quiet">Sin eventos de moderación registrados.</p>
                    ) : (
                      <ul className="max-h-28 space-y-1.5 overflow-y-auto text-xs">
                        {activity.moderationLogs.map((m) => (
                          <li key={m.id} className="rounded-lg bg-surface p-2">
                            <p className="font-semibold text-ink">
                              {m.adTitle} · <span className="uppercase">{m.verdict}</span>
                            </p>
                            <p className="text-[11px] text-muted">{m.reason}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {notice && (
        <p role="status" className="rounded-xl bg-accent-soft px-3.5 py-2.5 text-xs font-bold text-accent-ink">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="pg-surface p-4 text-sm text-danger-ink">
          {error}{' '}
          <button type="button" className="font-semibold underline" onClick={() => setRefresh((n) => n + 1)}>
            Reintentar
          </button>
        </p>
      )}
      {!data && !error && <p role="status" className="text-sm text-muted">Cargando cuentas…</p>}

      {data && (
        <>
          <p className="text-xs font-semibold text-muted">
            {data.total === 1 ? '1 cuenta encontrada' : `${data.total} cuentas encontradas`}
          </p>
          <ul className="space-y-2.5">
            {data.items.map((account) => (
              <li
                key={account.id}
                className={`pg-surface flex flex-wrap items-center justify-between gap-3 p-4 ${
                  account.status === 'suspended' ? 'border-danger-line bg-danger-soft/20' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {account.avatarUrl ? (
                    <img
                      src={account.avatarUrl}
                      alt={account.name}
                      className="size-11 shrink-0 rounded-xl object-cover ring-1 ring-line"
                    />
                  ) : (
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-subtle text-xs font-extrabold text-ink">
                      {initialsOf(account.name)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-extrabold text-ink">{account.name}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          account.status === 'active'
                            ? 'bg-success-soft text-success-ink'
                            : 'bg-danger-soft text-danger-ink'
                        }`}
                      >
                        {account.status === 'active' ? 'Activa' : 'Bloqueada'}
                      </span>
                      <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold text-muted">
                        {roleLabels[account.role]}
                      </span>
                    </div>
                    <p className="break-all text-xs text-muted">{account.email}</p>
                    <p className="mt-1 text-[11px] text-quiet">
                      {account.district} · {account.adsTotal ?? 0} publicaciones ({account.activeAds ?? 0} activas) ·{' '}
                      {account.ordersTotal ?? 0} pedidos
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => void openActivity(account)}
                  >
                    <Activity aria-hidden="true" className="size-3.5 text-accent-ink" />
                    Ver actividad
                  </button>

                  {account.id === currentUserId ? (
                    <span className="rounded-lg bg-subtle px-2.5 py-1.5 text-xs font-semibold text-muted">
                      Tu cuenta
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        className={button}
                        onClick={() =>
                          selectAction(account, account.status === 'active' ? 'suspend' : 'reactivate')
                        }
                      >
                        {account.status === 'active' ? (
                          <>
                            <Ban aria-hidden="true" className="size-3.5 text-danger-ink" /> Bloquear
                          </>
                        ) : (
                          <>
                            <CheckCircle2 aria-hidden="true" className="size-3.5 text-success-ink" /> Desbloquear
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={busy || account.status !== 'active'}
                        className={button}
                        onClick={() => selectAction(account, 'recover')}
                      >
                        <KeyRound aria-hidden="true" className="size-3.5" /> Recuperar
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        className={`${button} border-danger-line text-danger-ink hover:bg-danger-soft`}
                        onClick={() => selectAction(account, 'delete')}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" /> Eliminar
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {data.total > 20 && (
            <nav aria-label="Páginas de cuentas" className="flex items-center justify-between gap-2 text-sm">
              <button
                type="button"
                className={button}
                disabled={busy || page === 1}
                onClick={() => {
                  setTarget(null);
                  setPage(page - 1);
                }}
              >
                Anterior
              </button>
              <span className="text-xs text-muted">
                Página {page} de {Math.ceil(data.total / 20)}
              </span>
              <button
                type="button"
                className={button}
                disabled={busy || page * 20 >= data.total}
                onClick={() => {
                  setTarget(null);
                  setPage(page + 1);
                }}
              >
                Siguiente
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
