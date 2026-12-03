import { useEffect, useRef, useState } from 'react';
import type { MarketOrder } from '@anunciaedge/shared';
import { api } from '../lib/api.js';

const methods = { agency: 'Envío por agencia', meet: 'Punto de encuentro', service: 'Lugar o modalidad del servicio' };
const states = {
  pending: 'Esperando confirmación', unpaid: 'Pago no recibido', accepted: 'Pago confirmado · Aceptado',
  cancelled: 'Cancelado', completed: 'Finalizado', rejected: 'Rechazado',
};
const actionClass = 'min-h-11 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-subtle disabled:opacity-50';

export function RequestOrder({ adId, onSent }: { adId: string; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MarketOrder['kind']>('purchase');
  const [method, setMethod] = useState<MarketOrder['method']>('meet');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (!open) return <button type="button" className="pg-primary mb-4" onClick={() => setOpen(true)}>Solicitar compra o servicio</button>;
  return <form className="pg-surface mb-5 space-y-3 p-4" onSubmit={async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.sendOrder({ adId, kind, method, details: details.trim() });
      if (mounted.current) onSent();
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'No se pudo enviar el pedido.');
    } finally { if (mounted.current) setBusy(false); }
  }}>
    <h3 className="font-bold">Enviar pedido al anunciante</h3>
    <label className="block text-sm">Quiero
      <select className="pg-field mt-1" value={kind} onChange={(e) => {
        const next = e.target.value as MarketOrder['kind'];
        setKind(next); setMethod(next === 'service' ? 'service' : 'meet'); setDetails('');
      }}><option value="purchase">Comprar el producto</option><option value="service">Contratar el servicio</option></select>
    </label>
    <label className="block text-sm">Cómo lo recibirás
      <select className="pg-field mt-1" value={method} onChange={(e) => { setMethod(e.target.value as MarketOrder['method']); setDetails(''); }}>
        <option value="meet">{methods.meet}</option>
        {kind === 'purchase' ? <option value="agency">{methods.agency}</option> : <option value="service">{methods.service}</option>}
      </select>
    </label>
    <label className="block text-sm">{method === 'agency' ? 'Agencia y sede de destino' : method === 'meet' ? 'Punto y horario propuestos' : 'Modalidad, lugar y horario propuestos'}
      <textarea className="pg-field mt-1" required minLength={3} maxLength={400} value={details} onChange={(e) => setDetails(e.target.value)}
        placeholder={method === 'agency' ? 'Ej. Shalom, sede de Ayacucho' : undefined} />
    </label>
    <p className="text-xs text-muted">El vendedor verá tu propuesta y confirmará el pago cuando lo reciba.</p>
    {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
    <div className="flex gap-2"><button disabled={busy} className="pg-primary">{busy ? 'Enviando…' : 'Enviar pedido'}</button>
      <button type="button" disabled={busy} className={actionClass} onClick={() => setOpen(false)}>Cancelar</button></div>
  </form>;
}

export function OrdersPage({ userId, onChange }: { userId: string; onChange: () => void }) {
  const [items, setItems] = useState<MarketOrder[]>([]);
  const [filter, setFilter] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    const tick = () => { if (!document.hidden) setRefresh((n) => n + 1); };
    const timer = window.setTimeout(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    api.orders().then(({ data }) => {
      if (current) { setItems(data.items); setLoaded(true); setError(''); }
    }).catch(() => { if (current) setError('No se pudieron cargar los pedidos.'); });
    return () => { current = false; clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [refresh, userId]);
  async function change(order: MarketOrder, status: MarketOrder['status']) {
    if (busy) return;
    if (status === 'accepted' && !window.confirm(`¿Confirmas que recibiste el pago de ${order.buyer} y aceptas el pedido de «${order.title}»?`)) return;
    if (status === 'completed' && !window.confirm(order.kind === 'purchase' ? '¿Entregaste el producto? El aviso se marcará como vendido y se cerrarán sus pedidos pendientes.' : '¿Confirmas que prestaste el servicio?')) return;
    setBusy(true); setNotice('');
    try {
      await api.changeOrder(order.id, status);
      setItems((rows) => rows.map((row) => row.id === order.id ? { ...row, status } : row));
      setNotice('Pedido actualizado.'); onChange();
    } catch (err) { setNotice(err instanceof Error ? err.message : 'No se pudo actualizar.'); }
    finally { setBusy(false); setRefresh((n) => n + 1); }
  }
  const visible = items.filter((o) => filter === 'all' || (filter === 'incoming') === (userId === o.sellerId));
  return <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-bold">Mis pedidos</h1>
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Mostrar pedidos" className="pg-field max-w-xs" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
        <option value="all">Todos mis pedidos</option><option value="incoming">Recibidos</option><option value="outgoing">Enviados</option>
      </select><button className={actionClass} onClick={() => setRefresh((n) => n + 1)}>Actualizar</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!error && !loaded && <p role="status">Cargando pedidos…</p>}
    {loaded && !visible.length && <p className="pg-surface p-4 text-muted">Todavía no hay pedidos en esta vista.</p>}
    {visible.map((order) => {
      const seller = order.sellerId === userId;
      const pending = order.status === 'pending' || order.status === 'unpaid';
      return <article key={order.id} className="pg-surface space-y-2 p-4">
        <p className="text-xs font-semibold text-muted">{seller ? 'Recibido' : 'Enviado'} · {order.kind === 'service' ? 'Servicio' : 'Compra'}</p>
        <h2 className="font-bold">{order.title}</h2><p className="text-sm">{seller ? 'Solicitante' : 'Anunciante'} · {seller ? order.buyer : order.seller}</p>
        <p className="text-sm">Importe del aviso · S/ {order.amountPen.toFixed(2)}</p>
        <p className="text-sm text-muted">{methods[order.method]} · <span className="whitespace-pre-wrap wrap-anywhere">{order.details}</span></p>
        <p className="text-sm font-semibold">{states[order.status]}</p>
        {order.deliveryNote && <p className="whitespace-pre-wrap wrap-anywhere rounded-lg bg-subtle p-3 text-sm">Indicaciones del vendedor · {order.deliveryNote}</p>}
        {seller && order.status === 'accepted' && <details>
          <summary className="cursor-pointer py-2 text-sm font-semibold">Coordinar entrega</summary>
          <form className="space-y-2" onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const note = String(new FormData(event.currentTarget).get('note') ?? '').trim();
            setBusy(true); setNotice('');
            try {
              await api.updateDelivery(order.id, note);
              setNotice('Indicaciones guardadas. El comprador puede consultarlas en su pedido.');
              setRefresh((n) => n + 1);
            } catch (err) { setNotice(err instanceof Error ? err.message : 'No se pudo guardar la entrega.'); }
            finally { setBusy(false); }
          }}>
            <label className="block text-sm">{order.method === 'agency' ? 'Agencia, sede y número de guía' : 'Lugar, fecha y horario acordados'}
              <textarea className="pg-field mt-1" name="note" defaultValue={order.deliveryNote} minLength={3} maxLength={400} required />
            </label>
            <button className={actionClass} disabled={busy}>Guardar indicaciones</button>
          </form>
        </details>}
        <div className="flex flex-wrap gap-2">
          {seller && pending && <>
            <button disabled={busy} className="pg-primary" onClick={() => void change(order, 'accepted')}>Recibí el pago · Aceptar</button>
            {order.status === 'pending' && <button disabled={busy} className={actionClass} onClick={() => void change(order, 'unpaid')}>Aún no recibí el pago</button>}
            <button disabled={busy} className={actionClass} onClick={() => void change(order, 'rejected')}>Rechazar</button>
          </>}
          {!seller && pending && <button disabled={busy} className={actionClass} onClick={() => void change(order, 'cancelled')}>Cancelar pedido</button>}
          {seller && order.status === 'accepted' && <button disabled={busy} className="pg-primary" onClick={() => void change(order, 'completed')}>{order.kind === 'purchase' ? 'Confirmar entrega y marcar vendido' : 'Marcar servicio realizado'}</button>}
        </div>
      </article>;
    })}
  </main>;
}
