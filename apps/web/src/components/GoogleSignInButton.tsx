import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleIdApi {
  initialize(config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      type?: 'standard' | 'icon';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      width?: number;
      locale?: string;
    },
  ): void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleIdApi;
      };
    };
  }
}

let gsiScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('No se pudo cargar Google Sign-In')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiScriptPromise = null;
      reject(new Error('No se pudo cargar el script oficial de Google'));
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

function GoogleLogoSvg() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.25 14.27a7.2 7.2 0 0 1 0-4.54V6.64H1.25a12 12 0 0 0 0 10.72l4-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.64l4 3.09C6.2 6.88 8.86 4.76 12 4.76Z"
      />
    </svg>
  );
}

interface GoogleSignInButtonProps {
  mode: 'login' | 'register';
  disabled?: boolean;
  onCredential: (credential: string) => void;
  onError: (message: string) => void;
}

export function GoogleSignInButton({
  mode,
  disabled = false,
  onCredential,
  onError,
}: GoogleSignInButtonProps) {
  const envClientId =
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || null;
  const [clientId, setClientId] = useState<string | null>(envClientId);
  const [checking, setChecking] = useState(!envClientId);
  const [gsiReady, setGsiReady] = useState(false);
  const [setupHint, setSetupHint] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  useEffect(() => {
    if (envClientId) return;
    let active = true;
    api
      .authProviders()
      .then((res) => {
        if (!active) return;
        if (res.data.google.enabled && res.data.google.clientId) {
          setClientId(res.data.google.clientId);
        }
      })
      .catch(() => {
        // Silencioso: si falla la consulta mostramos el botón con aviso de configuración
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [envClientId]);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;

    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        const gsi = window.google?.accounts?.id;
        const host = containerRef.current;
        if (!gsi || !host) return;

        const isDark = document.documentElement.dataset.theme === 'dark';
        const width = Math.min(Math.max(Math.floor(host.clientWidth || 360), 240), 400);

        host.innerHTML = '';
        gsi.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) {
              onCredentialRef.current(response.credential);
            } else {
              onErrorRef.current('Google no devolvió una credencial válida. Intenta nuevamente.');
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        gsi.renderButton(host, {
          theme: isDark ? 'filled_black' : 'outline',
          size: 'large',
          type: 'standard',
          text: mode === 'register' ? 'signup_with' : 'continue_with',
          shape: 'rectangular',
          width,
          locale: 'es',
        });
        setGsiReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          onErrorRef.current(
            err instanceof Error ? err.message : 'No se pudo inicializar el botón de Google.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, mode]);

  if (clientId) {
    return (
      <div className={disabled ? 'pointer-events-none opacity-60' : ''}>
        <div
          ref={containerRef}
          className="flex min-h-11 w-full items-center justify-center overflow-hidden rounded-xl"
        />
        {!gsiReady && (
          <div className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-muted">
            <GoogleLogoSvg /> Cargando acceso con Google…
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        disabled={disabled || checking}
        onClick={() => setSetupHint(true)}
        className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink transition hover:bg-subtle active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <GoogleLogoSvg />
        {mode === 'register' ? 'Registrarse con Google' : 'Continuar con Google'}
      </button>
      {setupHint && (
        <p className="mt-2 rounded-xl border border-accent-line bg-accent-soft px-3 py-2 text-xs text-accent-ink">
          Falta configurar <code className="font-mono font-bold">GOOGLE_CLIENT_ID</code> en{' '}
          <code className="font-mono">apps/api/.dev.vars</code> y reiniciar el servidor API para
          activar el acceso real con Google.
        </p>
      )}
    </div>
  );
}
