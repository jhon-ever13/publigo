import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { TURNSTILE_TEST_SITE_KEY } from '@anunciaedge/shared';
import { api } from '../lib/api.js';

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: string | HTMLElement,
        opts: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        },
      ) => string;
      remove?: (widgetId: string) => void;
    };
  }
}

let cachedSiteKey: string | null = null;
let siteKeyPromise: Promise<string> | null = null;

async function resolveTurnstileSiteKey(): Promise<string> {
  const envKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim();
  if (envKey && envKey !== TURNSTILE_TEST_SITE_KEY) return envKey;
  if (cachedSiteKey) return cachedSiteKey;

  if (!siteKeyPromise) {
    siteKeyPromise = api
      .authProviders()
      .then((res) => {
        const key = res.data.turnstile?.siteKey?.trim() || envKey || TURNSTILE_TEST_SITE_KEY;
        cachedSiteKey = key;
        return key;
      })
      .catch(() => envKey || TURNSTILE_TEST_SITE_KEY)
      .finally(() => {
        siteKeyPromise = null;
      });
  }
  return siteKeyPromise;
}

export function TurnstileWidget({ onVerify }: TurnstileWidgetProps) {
  const [siteKey, setSiteKey] = useState<string | null>(cachedSiteKey);
  const [verified, setVerified] = useState(false);
  const [widgetError, setWidgetError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const onVerifyRef = useRef(onVerify);
  onVerifyRef.current = onVerify;

  useEffect(() => {
    let active = true;
    resolveTurnstileSiteKey().then((key) => {
      if (active) setSiteKey(key);
    });
    return () => {
      active = false;
    };
  }, []);

  const isDevTestKey = siteKey === TURNSTILE_TEST_SITE_KEY;

  useEffect(() => {
    if (!siteKey) return;

    if (isDevTestKey) {
      setVerified(true);
      onVerifyRef.current('test-turnstile-ok');
      return;
    }

    setVerified(false);
    setWidgetError(false);

    const scriptId = 'cf-turnstile-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    let widgetId: string | null = null;
    const isDark = document.documentElement.dataset.theme === 'dark';

    const renderWidget = () => {
      const el = containerRef.current;
      if (!window.turnstile || !el || widgetId) return false;
      el.innerHTML = '';
      widgetId = window.turnstile.render(el, {
        sitekey: siteKey,
        theme: isDark ? 'dark' : 'light',
        callback: (token: string) => {
          setVerified(true);
          setWidgetError(false);
          onVerifyRef.current(token);
        },
        'expired-callback': () => {
          setVerified(false);
          onVerifyRef.current('');
        },
        'error-callback': () => {
          setVerified(false);
          setWidgetError(true);
          onVerifyRef.current('');
        },
      });
      return true;
    };

    if (!renderWidget()) {
      const timer = window.setInterval(() => {
        if (renderWidget()) {
          window.clearInterval(timer);
        }
      }, 250);
      return () => {
        window.clearInterval(timer);
        if (widgetId && window.turnstile?.remove) {
          try {
            window.turnstile.remove(widgetId);
          } catch {
            // Ignorar
          }
        }
      };
    }

    return () => {
      if (widgetId && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // Ignorar
        }
      }
    };
  }, [isDevTestKey, siteKey]);

  if (!siteKey) {
    return (
      <div className="flex min-h-[65px] items-center justify-center rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-muted">
        Cargando verificación de seguridad…
      </div>
    );
  }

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

  return (
    <div className="space-y-1.5">
      <div ref={containerRef} className="min-h-[65px]" />
      {widgetError && (
        <p className="text-xs text-danger-ink">
          No se pudo cargar Turnstile. Verifica que este dominio esté autorizado en Cloudflare Turnstile.
        </p>
      )}
    </div>
  );
}
