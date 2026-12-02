import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock, Send, Wifi, X } from 'lucide-react';
import type { AdDTO, ChatMessageDTO, UserDTO } from '@anunciaedge/shared';
import { buildWsUrl } from '../lib/api.js';

interface ChatModalProps {
  ad: AdDTO | null;
  currentUser: UserDTO | null;
  onClose: () => void;
}

export function ChatModal({ ad, currentUser, onClose }: ChatModalProps) {
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const wsRef = useRef<WebSocket | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ad || !currentUser) return;

    setMessages([]);
    setStatus('connecting');
    const ws = new WebSocket(buildWsUrl(`/api/chat/${encodeURIComponent(ad.id)}/ws`));
    wsRef.current = ws;

    ws.onopen = () => setStatus('connected');
    ws.onclose = () => setStatus('disconnected');
    ws.onerror = () => setStatus('disconnected');

    ws.onmessage = (evt) => {
      try {
        const frame = JSON.parse(String(evt.data)) as
          | { type: 'history'; messages: ChatMessageDTO[] }
          | { type: 'message'; message: ChatMessageDTO };

        if (frame.type === 'history') {
          setMessages(frame.messages);
        } else if (frame.type === 'message') {
          setMessages((prev) => [...prev, frame.message]);
        }
      } catch {
        // Ignorar frames no JSON
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [ad, currentUser]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (!ad) return null;

  function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ body: text }));
    setInput('');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4">
      <div className="flex h-[82vh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl sm:h-[620px] sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900">{ad.title}</p>
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <Lock className="h-3 w-3" /> Chat privado sin exponer teléfono
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Wifi className="h-3 w-3" />
                {status === 'connected' ? 'Durable Object activo' : status}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50 p-4">
          {messages.length === 0 ? (
            <div className="rounded-xl bg-white p-4 text-center text-xs text-slate-500 shadow-2xs">
              Inicia la negociación directamente aquí. Los mensajes se guardan en el SQLite
              embebido del Durable Object de este anuncio.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === currentUser?.id;
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-2xs ${
                      mine
                        ? 'rounded-br-sm bg-slate-900 text-white'
                        : 'rounded-bl-sm bg-white text-slate-800'
                    }`}
                  >
                    {!mine && (
                      <p className="mb-0.5 text-[10px] font-bold text-amber-700">{m.senderName}</p>
                    )}
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleSend} className="flex gap-2 border-t border-slate-100 p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Escribe tu oferta o consulta..."
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={status !== 'connected' || !input.trim()}
            className="inline-flex items-center justify-center rounded-xl bg-amber-600 px-4 text-white transition hover:bg-amber-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
