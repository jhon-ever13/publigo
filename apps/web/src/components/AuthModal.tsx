import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X, Building2, User, Eye, EyeOff } from 'lucide-react';
import { AYACUCHO_DISTRICTS, type AyacuchoDistrict, type UserDTO } from '@anunciaedge/shared';
import { api, setStoredToken } from '../lib/api.js';
import { TurnstileWidget } from './TurnstileWidget.js';
import { PhoneField } from './PhoneField.js';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: UserDTO, phone: string) => void;
}

export function AuthModal({ open, initialMode = 'register', onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'client' | 'mype'>('mype');
  const [district, setDistrict] = useState<AyacuchoDistrict>('Huamanga');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const attempt = useRef(0);

  useEffect(() => () => { attempt.current++; }, []);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    const current = ++attempt.current;
    setError(null);
    setLoading(true);
    try {
      const result =
        mode === 'register'
          ? await api.register({ name, email, password, role, district, turnstileToken })
          : await api.login({ email, password });

      if (current !== attempt.current) return;
      if (!result.data.user?.id || !result.data.token) throw new Error('No se pudo confirmar el inicio de sesión.');
      setStoredToken(result.data.token);
      onAuthenticated(result.data.user, mode === 'register' ? phone : '');
      setName('');
      setEmail('');
      setPassword('');
      setPhone('');
      setError(null);
      onClose();
    } catch (err) {
      if (current === attempt.current) setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      if (current === attempt.current) setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-labelledby="auth-title" onKeyDown={(event) => {
        if (event.key === 'Escape') { attempt.current++; onClose(); }
      }} className="pg-surface relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-extrabold tracking-tight text-ink">PubliGo<span className="text-accent-ink">.</span></p>
            <p className="mt-0.5 text-xs font-medium text-muted">Ayacucho</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            autoFocus
            onClick={() => {
              attempt.current++;
              setLoading(false);
              setPhone('');
              onClose();
            }}
            className="pg-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-5">
          <h2 id="auth-title" className="text-2xl font-extrabold tracking-tight text-ink">{mode === 'register' ? 'Crea tu cuenta' : 'Qué gusto verte de nuevo'}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{mode === 'register' ? 'Únete para publicar avisos y conectar con personas de Ayacucho.' : 'Ingresa para gestionar tus avisos y conversar con otras personas.'}</p>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-subtle p-1 text-sm font-medium">
          <button
            type="button"
            disabled={loading}
            onClick={() => setMode('register')}
            className={`rounded-lg py-2 transition ${mode === 'register' ? 'bg-surface text-ink shadow-xs' : 'text-muted'}`}
          >
            Registrarme
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => setMode('login')}
            className={`rounded-lg py-2 transition ${mode === 'login' ? 'bg-surface text-ink shadow-xs' : 'text-muted'}`}
          >
            Ya tengo cuenta
          </button>
        </div>

        <button type="button" disabled aria-describedby="google-availability" className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60">
          <span aria-hidden="true" className="grid size-6 place-items-center rounded-full bg-subtle text-base font-extrabold">G</span>
          Continuar con Google
        </button>
        <p id="google-availability" className="mt-2 text-center text-xs text-muted">Próximamente disponible</p>
        <div className="my-5 flex items-center gap-3 text-xs text-quiet"><span className="h-px flex-1 bg-line" /> o continúa con tu correo <span className="h-px flex-1 bg-line" /></div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">Perfil</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole('mype')}
                    aria-pressed={role === 'mype'}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      role === 'mype'
                        ? 'border-amber-500 bg-accent-soft text-accent-ink'
                        : 'border-line text-muted'
                    }`}
                  >
                    <Building2 className="h-4 w-4" />
                    Anunciante / MYPE
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('client')}
                    aria-pressed={role === 'client'}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      role === 'client'
                        ? 'border-amber-500 bg-accent-soft text-accent-ink'
                        : 'border-line text-muted'
                    }`}
                  >
                    <User className="h-4 w-4" />
                    Cliente / UNSCH
                  </button>
                </div>

              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">
                  Nombre o negocio
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Taller Huamanga Tech"
                  className="pg-field"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">
                  Distrito en Ayacucho
                </label>
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value as AyacuchoDistrict)}
                  className="pg-field"
                >
                  {AYACUCHO_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <PhoneField value={phone} onChange={setPhone} required />
                <p className="mt-1 text-xs text-muted">Se guarda en este navegador para tus próximos avisos. Tú eliges cuándo compartirlo.</p>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-muted">Correo</label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.pe"
              className="pg-field"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-semibold text-muted">Contraseña</label>
            <div className="relative">
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              className="pg-field pr-12"
            />
            <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={showPassword} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted">
              {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            </button>
            </div>
          </div>

          {mode === 'register' && <TurnstileWidget onVerify={setTurnstileToken} />}

          {error && (
            <p className="rounded-xl bg-danger-soft px-3 py-2 text-xs font-medium text-danger-ink">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="pg-primary w-full"
          >
            {loading
              ? 'Un momento…'
              : mode === 'register'
                ? 'Crear cuenta'
                : 'Ingresar'}
          </button>
        </form>
      </div>
    </div>
  );
}
