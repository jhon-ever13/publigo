import { Lock, MessageCircle } from 'lucide-react';
import type { AdDTO } from '@anunciaedge/shared';
import { api } from '../lib/api.js';
import { whatsAppUrl } from '../lib/marketplace.js';
import { isPublicAd } from '../lib/publicationTime.js';

export function WhatsAppContact({
  ad,
  authenticated = true,
  onRequireAuth,
}: {
  ad: AdDTO;
  authenticated?: boolean;
  onRequireAuth?: () => void;
}) {
  const url = whatsAppUrl(ad);
  if (!url || !isPublicAd(ad)) return null;

  if (!authenticated) {
    return (
      <button
        type="button"
        onClick={onRequireAuth}
        aria-label={`Inicia sesión para ver el WhatsApp de ${ad.title}`}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 text-xs font-bold text-muted transition hover:bg-raised hover:text-ink"
      >
        <Lock aria-hidden="true" className="size-3.5" /> WhatsApp
      </button>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Contactar por WhatsApp sobre ${ad.title}`}
      onClick={(event) => {
        if (!isPublicAd(ad)) {
          event.preventDefault();
          return;
        }
        void api.recordEvent(ad.id, 'contact', ad.district).catch(() => undefined);
      }}
      className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-success-line bg-success-soft px-3 text-xs font-bold text-success-ink transition hover:opacity-90"
    >
      <MessageCircle aria-hidden="true" className="size-4" /> WhatsApp
    </a>
  );
}
