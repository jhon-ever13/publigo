import { MessageCircle } from 'lucide-react';
import type { AdDTO } from '@anunciaedge/shared';
import { api } from '../lib/api.js';
import { whatsAppUrl } from '../lib/marketplace.js';
import { isPublicAd } from '../lib/publicationTime.js';

export function WhatsAppContact({ ad }: { ad: AdDTO }) {
  const url = whatsAppUrl(ad);
  if (!url || !isPublicAd(ad)) return null;

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Contactar por WhatsApp sobre ${ad.title}`}
      onClick={(event) => {
        if (!isPublicAd(ad)) { event.preventDefault(); return; }
        void api.recordEvent(ad.id, 'contact', ad.district).catch(() => undefined);
      }}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-success-line bg-success-soft px-3 text-sm font-semibold text-success-ink hover:underline">
      <MessageCircle aria-hidden="true" className="size-4" /> WhatsApp
    </a>
  );
}
