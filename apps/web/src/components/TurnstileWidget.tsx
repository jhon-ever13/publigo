import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { TURNSTILE_TEST_SITE_KEY } from '@anunciaedge/shared';

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: string | HTMLElement,
        opts: { sitekey: string; callback: (token: string) => void },
      ) => string;
    };
  }
}

export function TurnstileWidget({ onVerify }: TurnstileWidgetProps) {
  const siteKey =
    (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? TURNSTILE_TEST_SITE_KEY;
  const isDevTestKey = siteKey === TURNSTILE_TEST_SITE_KEY;
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (isDevTestKey) {
      setVerified(true);
      onVerify('test-turnstile-ok');
      return;
    }

    const scriptId = 'cf-turnstile-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const timer = window.setInterval(() => {
      const el = document.getElementById('cf-turnstile-container');
      if (window.turnstile && el && el.childElementCount === 0) {
        window.turnstile.render(el, {
          sitekey: siteKey,
          callback: (token: string) => {
            setVerified(true);
            onVerify(token);
          },
        });
        window.clearInterval(timer);
      }
    }, 300);

    return () => window.clearInterval(timer);
  }, [isDevTestKey, onVerify, siteKey]);

  if (isDevTestKey) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-success-line bg-success-soft/70 px-3 py-2 text-xs text-success-ink">
        <span className="flex items-center gap-2 font-medium">
          <ShieldCheck className="h-4 w-4 text-success-ink" />
          Cloudflare Turnstile activo (modo desarrollo local)
        </span>
        <span className="rounded-md border border-success-line px-2 py-0.5 text-[10px] font-semibold text-success-ink">
          {verified ? 'VERIFICADO' : 'PENDIENTE'}
        </span>
      </div>
    );
  }

  return <div id="cf-turnstile-container" className="min-h-[65px]" />;
}
