import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock, Send, Wifi, X } from 'lucide-react';
import type { AdDTO, ChatMessageDTO, UserDTO } from '@anunciaedge/shared';
import { buildWsUrl } from '../lib/api.js';
import { WhatsAppContact } from './WhatsAppContact.js';

interface ChatModalProps {
  ad: Pick<AdDTO, 'id' | 'title' | 'description' | 'userId'> | null;
  currentUser: UserDTO | null;
  peerId?: string;
  peerName?: string;
  onClose: () => void;
}

export function ChatModal({ ad, currentUser, peerId, peerName, onClose }: ChatModalProps) {
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const wsRef = useRef<WebSocket | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const effectivePeer = peerId ?? (ad && currentUser && currentUser.id !== ad.userId ? currentUser.id : undefined);

  useEffect(() => {
    if (!ad || !currentUser) return;

    setMessages([]);
    setStatus('connecting');
    const peerQuery = effectivePeer ? `?peer=${encodeURIComponent(effectivePeer)}` : '';
    const ws = new WebSocket(buildWsUrl(`/api/chat/${encodeURIComponent(ad.id)}/ws${peerQuery}`));
    wsRef.current = ws;

    let current = true;
    ws.onopen = () => { if (current) setStatus('connected'); };
    ws.onclose = () => { if (current) setStatus('disconnected'); };
    ws.onerror = () => { if (current) setStatus('disconnected'); };

    ws.onmessage = (evt) => {
      if (!current) return;
      try {
        const frame = JSON.parse(String(evt.data)) as
          | { type: 'history'; messages: ChatMessageDTO[] }
          | { type: 'message'; message: ChatMessageDTO };

        if (frame.type === 'history') {
          setMessages(Array.from(new Map(frame.messages.map((message) => [message.id, message])).values()));
        } else if (frame.type === 'message') {
          setMessages((prev) => [...prev.filter((message) => message.id !== frame.message.id), frame.message]);
        }
      } catch {
        // Ignorar frames no JSON
      }
    };

    return () => {
      current = false;
      ws.close();
      wsRef.current = null;
    };
  }, [ad, currentUser, effectivePeer]);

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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4">
      <div className="pg-surface flex h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-b-none shadow-2xl sm:h-[min(620px,90dvh)] sm:rounded-b-3xl">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-base font-extrabold text-ink">
              {peerName ? `${peerName} · ${ad.title}` : ad.title}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
              <span className="inline-flex items-center gap-1 text-success-ink">
                <Lock className="h-3 w-3" /> Chat privado 1-a-1
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Wifi className="h-3 w-3" />
                {status === 'connected' ? 'En línea' : status === 'connecting' ? 'Conectando…' : 'Sin conexión'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar chat"
            className="pg-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {currentUser?.id !== ad.userId && 'expiresAt' in ad && (
          <div className="px-4 [&:has(a)]:py-2"><WhatsAppContact ad={ad as AdDTO} /></div>
        )}
        <div className="flex-1 space-y-2.5 overflow-y-auto bg-canvas p-4">
          {messages.length === 0 ? (
            <div className="rounded-xl bg-surface p-4 text-center text-xs text-quiet shadow-2xs">
              Escribe tu primera consulta sobre este aviso.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === currentUser?.id;
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-2xs ${
                      mine
                        ? 'rounded-br-sm bg-strong text-on-strong'
                        : 'rounded-bl-sm bg-surface text-ink'
                    }`}
                  >
                    {!mine && (
                      <p className="mb-0.5 text-[10px] font-bold text-accent-ink">{m.senderName}</p>
                    )}
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleSend} className="flex gap-2 border-t border-line p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Escribe tu oferta o consulta..."
            className="pg-field min-w-0 flex-1"
          />
          <button
            type="submit"
            disabled={status !== 'connected' || !input.trim()}
            aria-label="Enviar mensaje"
            className="pg-primary shrink-0"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
