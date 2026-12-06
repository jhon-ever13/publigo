import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Camera,
  Check,
  CircleCheck,
  Clock3,
  Crown,
  LayoutList,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { AYACUCHO_DISTRICTS, type AdDTO, type UserDTO } from '@anunciaedge/shared';
import { PhoneField } from './PhoneField.js';
import { api } from '../lib/api.js';
import { compressImageToWebP } from '../lib/imageCompress.js';

const accountLabels: Record<UserDTO['role'], string> = {
  client: 'Cliente / Visitante',
  mype: 'Anunciante / MYPE',
  admin: 'Administración',
};

const accountBannerSubtitle: Record<UserDTO['role'], string> = {
  client: 'Cuenta personal · Ayacucho',
  mype: 'Perfil comercial MYPE · Ayacucho',
  admin: 'Consola de moderación · Ayacucho',
};

const localDate = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' });
const fieldClass = 'pg-field mt-1.5';

interface AccountPageProps {
  user: UserDTO;
  ads: AdDTO[];
  adsStatus: 'loading' | 'ready' | 'error';
  phone: string;
  onPhoneChange: (phone: string) => void;
  onOpenBoost: () => void;
  onExplore: () => void;
  onOpenAds: () => void;
  onLogout: () => void;
  onRetryAds: () => void;
  onSaveProfile: (profile: Pick<UserDTO, 'name' | 'district'>) => Promise<void>;
  onAvatarUpdated: (user: UserDTO, message: string) => void;
}

export function AccountPage({
  user,
  ads,
  adsStatus,
  phone,
  onPhoneChange,
  onOpenBoost,
  onExplore,
  onOpenAds,
  onLogout,
  onRetryAds,
  onSaveProfile,
  onAvatarUpdated,
}: AccountPageProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name);
  const [district, setDistrict] = useState(user.district);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [error, setError] = useState('');
  const [avatarError, setAvatarError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initials = user.name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toLocaleUpperCase('es-PE');

  const createdAt = new Date(user.createdAt.replace(' ', 'T'));
  const activeCount = ads.filter((ad) => ad.status === 'active').length;
  const pendingCount = ads.filter((ad) => ad.status === 'pending' || ad.status === 'scheduled').length;

  const metrics = [
    {
      label: 'Publicaciones totales',
      value: ads.length,
      icon: LayoutList,
      badge: 'bg-subtle text-ink',
    },
    {
      label: 'Activos en catálogo',
      value: activeCount,
      icon: CircleCheck,
      badge: 'bg-success-soft text-success-ink',
    },
    {
      label: 'En revisión / programados',
      value: pendingCount,
      icon: Clock3,
      badge: 'bg-accent-soft text-accent-ink',
    },
  ];

  function startEditing() {
    setName(user.name);
    setDistrict(user.district);
    setError('');
    setEditing(true);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) {
      setError('Escribe un nombre con al menos 2 caracteres.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSaveProfile({ name: name.trim(), district });
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar tu perfil.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setAvatarError('');
    setUploadingAvatar(true);
    try {
      const optimized = await compressImageToWebP(file, 512, 0.85);
      const { data } = await api.uploadAvatar(optimized);
      onAvatarUpdated(data.user, 'Foto de perfil actualizada.');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'No se pudo subir la foto de perfil.');
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!user.avatarUrl || uploadingAvatar) return;
    setAvatarError('');
    setUploadingAvatar(true);
    try {
      const { data } = await api.deleteAvatar();
      onAvatarUpdated(data.user, 'Foto de perfil eliminada.');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'No se pudo quitar la foto.');
    } finally {
      setUploadingAvatar(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-12 pt-5 sm:px-6 sm:pt-8">
      <div className="mb-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExplore}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-muted transition hover:bg-subtle hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> Volver a explorar
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-danger-line bg-surface px-3.5 text-xs font-bold text-danger-ink transition hover:bg-danger-soft"
        >
          <LogOut aria-hidden="true" className="size-3.5" /> Cerrar sesión
        </button>
      </div>

      {/* Tarjeta principal de perfil profesional */}
      <section aria-labelledby="account-name" className="pg-surface overflow-hidden shadow-xs">
        <div className="relative h-28 bg-gradient-to-r from-slate-900 via-slate-800 to-amber-900/90 sm:h-32">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(251,191,36,0.28),transparent_55%)]"
          />
          <div className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-amber-200 backdrop-blur-xs">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            {accountBannerSubtitle[user.role]}
          </div>
        </div>

        <div className="px-5 pb-6 sm:px-8">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4 sm:-mt-14">
            <div className="flex flex-wrap items-end gap-4">
              {/* Avatar con botón de cámara para subir/cambiar foto */}
              <div className="relative">
                <div className="size-24 overflow-hidden rounded-2xl border-4 border-surface bg-accent-soft shadow-md sm:size-28">
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={`Foto de perfil de ${user.name}`}
                      className="size-full object-cover"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="grid size-full place-items-center bg-gradient-to-br from-amber-400 to-orange-500 text-2xl font-extrabold text-slate-950 sm:text-3xl"
                    >
                      {initials}
                    </div>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/webp,image/jpeg,image/png"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Cambiar foto de perfil"
                  title="Subir o cambiar foto de perfil"
                  className="absolute -bottom-1.5 -right-1.5 grid size-9 place-items-center rounded-xl border-2 border-surface bg-strong text-on-strong shadow-sm transition hover:scale-105 disabled:opacity-60"
                >
                  <Camera aria-hidden="true" className="size-4" />
                </button>
              </div>

              <div className="pb-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent-ink">
                    <BadgeCheck aria-hidden="true" className="size-3.5" />
                    {accountLabels[user.role]}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-muted">
                    <MapPin aria-hidden="true" className="size-3.5 text-accent-ink" />
                    {user.district}, Ayacucho
                  </span>
                </div>
                <h1
                  id="account-name"
                  className="wrap-anywhere text-2xl font-extrabold tracking-tight text-ink sm:text-3xl"
                >
                  {user.name}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-xs font-bold text-ink transition hover:bg-subtle disabled:opacity-50"
              >
                <Camera aria-hidden="true" className="size-3.5 text-accent-ink" />
                {uploadingAvatar ? 'Subiendo…' : user.avatarUrl ? 'Cambiar foto' : 'Agregar foto'}
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => void handleRemoveAvatar()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-muted transition hover:bg-danger-soft hover:text-danger-ink disabled:opacity-50"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" /> Quitar
                </button>
              )}
              {!editing && (
                <button
                  type="button"
                  onClick={startEditing}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-strong px-4 text-xs font-bold text-on-strong transition hover:bg-strong/90"
                >
                  <Pencil aria-hidden="true" className="size-3.5" /> Editar perfil
                </button>
              )}
            </div>
          </div>

          {avatarError && (
            <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-xs font-medium text-danger-ink">
              {avatarError}
            </p>
          )}

          {editing ? (
            <form
              onSubmit={saveProfile}
              className="mt-6 grid gap-4 rounded-2xl border border-line bg-canvas p-4 sm:grid-cols-2 sm:p-5"
            >
              <label className="text-sm font-semibold text-ink">
                Nombre o razón comercial
                <input
                  autoFocus
                  className={fieldClass}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                  disabled={saving}
                />
              </label>
              <label className="text-sm font-semibold text-ink">
                Distrito principal en Ayacucho
                <select
                  className={fieldClass}
                  value={district}
                  onChange={(event) => setDistrict(event.target.value as UserDTO['district'])}
                  disabled={saving}
                >
                  {AYACUCHO_DISTRICTS.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
              {error && (
                <p role="alert" className="text-sm text-danger-ink sm:col-span-2">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-11 rounded-xl bg-strong px-5 text-sm font-bold text-on-strong hover:bg-strong/85 disabled:opacity-60"
                >
                  {saving ? 'Guardando…' : 'Guardar cambios'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditing(false)}
                  className="min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-bold text-muted hover:bg-subtle disabled:opacity-60"
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <dl className="mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
              <div className="rounded-xl bg-canvas px-3.5 py-3">
                <dt className="flex items-center gap-1.5 text-xs font-semibold text-quiet">
                  <Mail aria-hidden="true" className="size-3.5" /> Correo electrónico
                </dt>
                <dd className="mt-1 wrap-anywhere text-sm font-bold text-ink">{user.email}</dd>
              </div>
              <div className="rounded-xl bg-canvas px-3.5 py-3">
                <dt className="flex items-center gap-1.5 text-xs font-semibold text-quiet">
                  <MapPin aria-hidden="true" className="size-3.5" /> Zona de operación
                </dt>
                <dd className="mt-1 text-sm font-bold text-ink">{user.district}, Ayacucho</dd>
              </div>
              {!Number.isNaN(createdAt.getTime()) && (
                <div className="rounded-xl bg-canvas px-3.5 py-3">
                  <dt className="flex items-center gap-1.5 text-xs font-semibold text-quiet">
                    <CalendarDays aria-hidden="true" className="size-3.5" /> Miembro desde
                  </dt>
                  <dd className="mt-1 text-sm font-bold capitalize text-ink">
                    {localDate.format(createdAt)}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </div>
      </section>

      {/* Actividad y KPIs */}
      <section aria-labelledby="account-activity" className="pg-surface mt-5 p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <h2 id="account-activity" className="text-lg font-extrabold text-ink">
              Resumen de tus publicaciones
            </h2>
            <p className="text-xs text-muted">
              Estado actualizado en tiempo real desde Cloudflare D1.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAds}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-subtle px-3.5 text-xs font-bold text-ink transition hover:bg-raised"
          >
            Gestionar publicaciones <ArrowRight aria-hidden="true" className="size-3.5" />
          </button>
        </div>

        {adsStatus === 'loading' && (
          <p role="status" className="my-3 text-sm text-muted">
            Cargando tus avisos…
          </p>
        )}
        {adsStatus === 'error' && (
          <p role="status" className="my-3 text-sm text-muted">
            No se pudieron cargar los avisos.{' '}
            <button type="button" onClick={onRetryAds} className="min-h-11 font-bold underline">
              Reintentar
            </button>
          </p>
        )}

        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {metrics.map(({ label, value, icon: Icon, badge }) => (
            <div
              key={label}
              className="flex items-center gap-3.5 rounded-2xl border border-line bg-canvas p-4"
            >
              <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${badge}`}>
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <dd className="text-2xl font-extrabold tabular-nums text-ink">
                  {adsStatus === 'ready' ? value : '—'}
                </dd>
                <dt className="text-xs font-semibold text-muted">{label}</dt>
              </div>
            </div>
          ))}
        </dl>
      </section>

      {/* Contacto y PubliGo Boost */}
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section aria-labelledby="account-contact" className="pg-surface p-5 shadow-xs sm:p-6">
          <h3 id="account-contact" className="flex items-center gap-2 text-base font-extrabold text-ink">
            <Smartphone aria-hidden="true" className="size-5 text-accent-ink" />
            Contacto rápido para tus avisos
          </h3>
          <p className="mb-4 mt-1 text-xs text-muted">
            Se prellena al crear nuevos avisos. Solo se conserva durante esta sesión del navegador.
          </p>
          <PhoneField value={phone} onChange={onPhoneChange} />
        </section>

        <section
          aria-labelledby="account-pro"
          className="pg-surface flex flex-col items-start border-accent-line bg-accent-soft/80 p-5 shadow-xs sm:p-6"
        >
          <span className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-accent-ink">
            <Crown aria-hidden="true" className="size-3.5" /> Versión Pro
          </span>
          <h3 id="account-pro" className="text-lg font-extrabold text-ink">
            Pásate a PubliGo Pro
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Desbloquea mayores beneficios para que tus avisos y ofertas lleguen a más personas en Ayacucho:
          </p>
          <ul className="my-3.5 space-y-1.5 text-xs font-medium text-ink">
            <li className="flex items-center gap-2">
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-accent-ink" />
              Prioridad en los primeros resultados del catálogo
            </li>
            <li className="flex items-center gap-2">
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-accent-ink" />
              Insignia destacada y mayor alcance por distrito
            </li>
            <li className="flex items-center gap-2">
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-accent-ink" />
              Estadísticas detalladas de impresiones, clics y contactos
            </li>
          </ul>
          <button
            type="button"
            onClick={onOpenBoost}
            className="mt-auto inline-flex min-h-11 items-center gap-2 rounded-xl bg-strong px-4 text-sm font-bold text-on-strong transition hover:bg-strong/85"
          >
            Pasar a versión Pro <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </section>
      </div>
    </main>
  );
}
