import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X, Building2, User } from 'lucide-react';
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
      <div className="pg-surface max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-5 shadow-2xl sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <User aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-accent-soft p-2.5 text-accent-ink" />
            <h2 className="text-xl font-extrabold tracking-tight text-ink">
              {mode === 'register' ? 'Crear cuenta' : 'Iniciar sesión'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">Perfil</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole('mype')}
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
            <label className="mb-1 block text-xs font-semibold text-muted">Correo</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.pe"
              className="pg-field"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Contraseña</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              className="pg-field"
            />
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
