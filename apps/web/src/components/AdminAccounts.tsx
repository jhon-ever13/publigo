import { useEffect, useRef, useState } from 'react';
import { api, type AccountAction, type AdminAccount } from '../lib/api.js';

const roleLabels = { admin: 'Administrador', mype: 'MYPE', client: 'Cliente' };
const actions = { suspend: 'Suspender', reactivate: 'Reactivar', delete: 'Eliminar', recover: 'Enviar recuperación' };
const explanations = {
  suspend: 'La persona perderá el acceso a su cuenta hasta que la reactives.',
  reactivate: 'La persona podrá volver a iniciar sesión.',
  delete: 'Se eliminarán la cuenta y sus publicaciones. Esta acción es permanente.',
  recover: 'La persona recibirá instrucciones en el correo registrado para elegir una contraseña nueva.',
};
const messages = { suspend: 'Cuenta suspendida.', reactivate: 'Cuenta reactivada.', delete: 'Cuenta eliminada.', recover: 'Instrucciones de recuperación enviadas.' };
const button = 'min-h-11 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-subtle disabled:opacity-50';

export function AdminAccounts({ currentUserId, registered, onChanged }: { currentUserId: string; registered?: number; onChanged: () => void }) {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<{ items: AdminAccount[]; total: number } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<{ account: AdminAccount; action: AccountAction } | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    let current = true;
    setData(null);
    setError('');
    api.adminAccounts(query, page).then((result) => {
      if (!current) return;
      const lastPage = Math.max(1, Math.ceil(result.total / 20));
      if (page > lastPage) setPage(lastPage);
      else setData(result);
    }).catch((reason: unknown) => {
      if (!current) return;
      const message = reason instanceof Error ? reason.message : '';
      setError(!message || message.includes('Ruta no encontrada') || message === 'Error HTTP 404'
        ? 'El listado y las acciones estarán disponibles cuando se conecte el servicio de cuentas.'
        : message);
    });
    return () => { current = false; };
  }, [query, page, refresh]);

  function selectAction(account: AdminAccount, action: AccountAction) {
    setTarget({ account, action });
    setConfirmation('');
    setNotice('');
  }

  async function apply() {
    if (submitting.current || !target || (target.action === 'delete' && confirmation !== target.account.email)) return;
    submitting.current = true;
    setBusy(true);
    setNotice('');
    try {
      await api.adminAccountAction(target.account.id, target.action);
      setNotice(messages[target.action]);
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

  return <section aria-labelledby="admin-users" className="space-y-4">
    <h3 id="admin-users" className="text-xl font-bold">Cuentas de PubliGo</h3>
    {registered !== undefined && <p className="text-sm text-muted">Cuentas registradas · {registered}</p>}
    <form className="pg-surface flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => {
      event.preventDefault(); setTarget(null); setPage(1); setQuery(draft.trim()); setRefresh((n) => n + 1);
    }}>
      <label className="min-w-0 flex-1 text-sm font-semibold">Buscar por nombre o correo
        <input disabled={busy} value={draft} type="search" maxLength={120} onChange={(event) => setDraft(event.target.value)} className="pg-field mt-1" />
      </label>
      <button disabled={busy} className="pg-primary">Buscar</button>
    </form>
    {target && <form className="pg-surface space-y-3 border-accent-line p-4" onSubmit={(event) => { event.preventDefault(); void apply(); }}>
      <h4 className="font-bold">{actions[target.action]} · {target.account.name}</h4>
      <p className="break-all text-sm text-muted">{target.account.email}</p>
      <p className="text-sm">{explanations[target.action]}</p>
      {target.action === 'delete' && <label className="block text-sm">Escribe el correo de la cuenta para confirmar
        <input autoFocus className="pg-field mt-1" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
      </label>}
      <div className="flex gap-2"><button className="pg-primary" disabled={busy || (target.action === 'delete' && confirmation !== target.account.email)}>{busy ? 'Procesando…' : 'Confirmar'}</button>
        <button className={button} type="button" disabled={busy} onClick={() => setTarget(null)}>Cancelar</button></div>
    </form>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {error && <p role="alert" className="pg-surface p-4 text-sm">{error} <button className="font-semibold underline" onClick={() => setRefresh((n) => n + 1)}>Reintentar</button></p>}
    {!data && !error && <p role="status">Cargando cuentas…</p>}
    {data && <>
      <p className="text-sm text-muted">{data.total === 1 ? '1 cuenta' : `${data.total} cuentas`}</p>
      <ul className="space-y-2">{data.items.map((account) => <li key={account.id} className="pg-surface flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0"><p className="font-bold">{account.name}</p><p className="break-all text-sm">{account.email}</p>
          <p className="mt-1 text-xs text-muted">{roleLabels[account.role]} · {account.district} · {account.status === 'active' ? 'Activa' : 'Suspendida'}</p></div>
        {account.id === currentUserId ? <span className="text-sm text-muted">Tu cuenta</span> :
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className={button} onClick={() => selectAction(account, account.status === 'active' ? 'suspend' : 'reactivate')}>{account.status === 'active' ? 'Suspender' : 'Reactivar'}</button>
            <button disabled={busy || account.status !== 'active'} className={button} onClick={() => selectAction(account, 'recover')}>Recuperar acceso</button>
            <button disabled={busy} className={button + ' text-danger-ink'} onClick={() => selectAction(account, 'delete')}>Eliminar</button>
          </div>}
      </li>)}</ul>
      {data.total > 20 && <nav aria-label="Páginas de cuentas" className="flex items-center justify-between gap-2 text-sm">
        <button className={button} disabled={busy || page === 1} onClick={() => { setTarget(null); setPage(page - 1); }}>Anterior</button>
        Página {page} de {Math.ceil(data.total / 20)}
        <button className={button} disabled={busy || page * 20 >= data.total} onClick={() => { setTarget(null); setPage(page + 1); }}>Siguiente</button>
      </nav>}
    </>}
  </section>;
}
