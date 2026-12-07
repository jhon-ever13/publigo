import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, Check, Eye, EyeOff, Lock, Mail, MapPin, User, X } from 'lucide-react';
import { AYACUCHO_DISTRICTS, type AyacuchoDistrict, type UserDTO } from '@anunciaedge/shared';
import { api, setStoredToken } from '../lib/api.js';
import { TurnstileWidget } from './TurnstileWidget.js';
import { PhoneField } from './PhoneField.js';
import { GoogleSignInButton } from './GoogleSignInButton.js';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: UserDTO, phone: string) => void;
}

const ROLE_OPTIONS = [
  {
    id: 'mype' as const,
    title: 'Anunciante / MYPE',
    subtitle: 'Negocios, tiendas, técnicos y emprendedores',
    perks: 'Publica ofertas, gestiona clientes y mide tus avisos.',
    icon: Building2,
  },
  {
    id: 'client' as const,
    title: 'Cliente / Visitante',
    subtitle: 'Personas, familias y estudiantes en Ayacucho',
    perks: 'Guarda favoritos, chatea en privado y publica avisos.',
    icon: User,
  },
];

export function AuthModal({ open, initialMode = 'register', onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      if (!result.data.user?.id || !result.data.token) {
        throw new Error('No se pudo confirmar el inicio de sesión.');
      }
      setStoredToken(result.data.token);
      onAuthenticated(result.data.user, mode === 'register' ? phone : '');
      setName('');
      setEmail('');
      setPassword('');
      setPhone('');
      setError(null);
      onClose();
    } catch (err) {
      if (current === attempt.current) {
        setError(err instanceof Error ? err.message : 'Error de autenticación');
      }
    } finally {
      if (current === attempt.current) setLoading(false);
    }
  }

  async function handleGoogleCredential(credential: string) {
    if (loading) return;
    const current = ++attempt.current;
    setError(null);
    setLoading(true);
    try {
      const result = await api.googleAuth({
        credential,
        role,
        district,
      });
      if (current !== attempt.current) return;
      setStoredToken(result.data.token);
      onAuthenticated(result.data.user, phone.trim());
      setPhone('');
      setError(null);
      onClose();
    } catch (err) {
      if (current === attempt.current) {
        setError(err instanceof Error ? err.message : 'Error al autenticar con Google');
      }
    } finally {
      if (current === attempt.current) setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div className="pg-surface max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto p-5 shadow-2xl sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Logo PubliGo"
              className="size-14 shrink-0 object-contain drop-shadow-xs"
            />
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-ink">
                {mode === 'register' ? 'Crea tu cuenta en Publi' : 'Bienvenido a Publi'}
                <span className="pg-brand-go text-[1.12em]">Go</span>
              </h2>
              <p className="text-xs text-muted">
                {mode === 'register'
                  ? 'Elige tu tipo de perfil para empezar en Ayacucho.'
                  : 'Inicia sesión para chatear, guardar avisos y publicar.'}
              </p>
            </div>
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

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-subtle p-1 text-sm font-bold">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-10 rounded-lg transition-all ${
              mode === 'login' ? 'bg-surface text-ink shadow-xs ring-1 ring-line' : 'text-muted hover:text-ink'
            }`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`min-h-10 rounded-lg transition-all ${
              mode === 'register' ? 'bg-surface text-ink shadow-xs ring-1 ring-line' : 'text-muted hover:text-ink'
            }`}
          >
            Registrarme
          </button>
        </div>

        <div className="mb-4">
          <GoogleSignInButton
            mode={mode}
            disabled={loading}
            onCredential={handleGoogleCredential}
            onError={setError}
          />
          {mode === 'register' && (
            <p className="mt-1.5 text-center text-[11px] text-quiet">
              Al registrarte con Google se usará el tipo de cuenta y distrito seleccionados abajo.
            </p>
          )}
          <div className="my-4 flex items-center gap-3 text-xs text-quiet">
            <span className="h-px flex-1 bg-line" />
            <span>o continúa con tu correo</span>
            <span className="h-px flex-1 bg-line" />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-quiet">
                  1. Elige tu tipo de cuenta
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {ROLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = role === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRole(opt.id)}
                        className={`relative flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all ${
                          active
                            ? 'border-amber-500 bg-accent-soft/80 ring-1 ring-amber-400/50'
                            : 'border-line bg-canvas hover:border-line-strong hover:bg-subtle/60'
                        }`}
                      >
                        <div className="mb-2 flex w-full items-center justify-between">
                          <span
                            className={`grid size-8 place-items-center rounded-lg ${
                              active ? 'bg-amber-400 text-slate-950' : 'bg-subtle text-muted'
                            }`}
                          >
                            <Icon className="size-4" />
                          </span>
                          {active && (
                            <span className="grid size-5 place-items-center rounded-full bg-amber-500 text-slate-950">
                              <Check className="size-3" />
                            </span>
                          )}
                        </div>
                        <span className="text-sm font-extrabold text-ink">{opt.title}</span>
                        <span className="mt-0.5 text-[11px] font-semibold text-muted">{opt.subtitle}</span>
                        <span className="mt-1.5 text-[11px] leading-snug text-quiet">{opt.perks}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted">
                    {role === 'mype' ? 'Nombre del negocio o MYPE' : 'Tu nombre completo'}
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={role === 'mype' ? 'Ej. Taller Huamanga Tech' : 'Ej. Camila Quispe'}
                    className="pg-field"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted">
                    <MapPin className="size-3.5 text-accent-ink" /> Distrito en Ayacucho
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
              </div>

              <div>
                <PhoneField value={phone} onChange={setPhone} required={role === 'mype'} />
                <p className="mt-1 text-[11px] text-quiet">
                  {role === 'mype'
                    ? 'Se usará como contacto rápido al crear tus ofertas y avisos.'
                    : 'Opcional para clientes; puedes negociar solo usando el chat privado.'}
                </p>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted">
              <Mail className="size-3.5" /> Correo electrónico
            </label>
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
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted">
              <Lock className="size-3.5" /> Contraseña
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="pg-field pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                aria-pressed={showPassword}
                title={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                className="absolute inset-y-0 right-1.5 my-auto grid size-8 place-items-center rounded-lg text-muted transition hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-ink"
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" className="size-4" />
                ) : (
                  <Eye aria-hidden="true" className="size-4" />
                )}
              </button>
            </div>
          </div>

          {mode === 'register' && <TurnstileWidget onVerify={setTurnstileToken} />}

          {error && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-semibold text-danger-ink">
              {error}
            </p>
          )}

          <button type="submit" disabled={loading} className="pg-primary w-full">
            {loading
              ? 'Validando…'
              : mode === 'register'
                ? role === 'mype'
                  ? 'Crear cuenta MYPE'
                  : 'Crear cuenta de cliente'
                : 'Ingresar a mi cuenta'}
          </button>
        </form>
      </div>
    </div>
  );
}
