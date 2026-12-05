import { useEffect, useState } from 'react';
import { ArrowLeft, Lock, MessageCircle, RefreshCw } from 'lucide-react';
import type { ChatThreadDTO } from '@anunciaedge/shared';
import { api } from '../lib/api.js';

interface ChatsPageProps {
  onBack: () => void;
  onOpenThread: (thread: ChatThreadDTO) => void;
}

export function ChatsPage({ onBack, onOpenThread }: ChatsPageProps) {
  const [threads, setThreads] = useState<ChatThreadDTO[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setThreads(null);
    setError('');
    api
      .chatThreads()
      .then(({ data }) => {
        if (current) setThreads(data.threads);
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : 'No se pudieron cargar tus mensajes.');
      });
    return () => {
      current = false;
    };
  }, [reload]);

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 pb-12 pt-5 sm:px-6 sm:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-muted transition hover:bg-subtle hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> Volver a explorar
        </button>
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="pg-secondary min-h-10 px-3 text-xs"
        >
          <RefreshCw aria-hidden="true" className="size-3.5" /> Actualizar
        </button>
      </div>

      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Mensajes</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
          <Lock aria-hidden="true" className="size-3.5 text-success-ink" />
          Conversaciones privadas 1-a-1 aisladas por participante (Durable Objects).
        </p>
      </header>

      {error && (
        <div role="alert" className="pg-surface p-4 text-sm text-danger-ink">
          {error}{' '}
          <button type="button" onClick={() => setReload((n) => n + 1)} className="font-bold underline">
            Reintentar
          </button>
        </div>
      )}

      {!threads && !error && <p role="status" className="text-sm text-muted">Cargando tus conversaciones…</p>}

      {threads && threads.length === 0 && (
        <div className="pg-surface border-dashed p-8 text-center">
          <MessageCircle aria-hidden="true" className="mx-auto mb-2 size-8 text-quiet" />
          <p className="text-base font-bold text-ink">Aún no tienes conversaciones privadas.</p>
          <p className="mt-1 text-sm text-muted">
            Cuando escribas a un anunciante o alguien consulte por tus publicaciones, el chat aparecerá aquí.
          </p>
        </div>
      )}

      {threads && threads.length > 0 && (
        <ul className="space-y-2.5">
          {threads.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => onOpenThread(thread)}
                className="pg-card flex w-full items-center justify-between gap-3 p-4 text-left"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                    <MessageCircle aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-ink">{thread.peerName}</p>
                    <p className="truncate text-xs font-semibold text-muted">{thread.adTitle}</p>
                    <p className="mt-0.5 text-[11px] text-quiet">
                      {thread.adDistrict}
                      {thread.adPricePen > 0 ? ` · S/ ${thread.adPricePen.toFixed(2)}` : ''}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-xl bg-subtle px-3 py-1.5 text-xs font-bold text-ink">
                  Abrir chat
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
