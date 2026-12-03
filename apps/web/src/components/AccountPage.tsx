import { useState, type FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, CircleCheck, Clock3, LayoutList, LogOut,
  Mail, MapPin, Pencil, Smartphone, Zap,
} from 'lucide-react';
import { AYACUCHO_DISTRICTS, type AdDTO, type UserDTO } from '@anunciaedge/shared';
import { PhoneField } from './PhoneField.js';
import { supportWhatsApp } from '../lib/marketplace.js';
import { utcInstant } from '../lib/publicationTime.js';

const accountLabels = { client: 'Cuenta personal', mype: 'Cuenta MYPE', admin: 'Administración' };
const localDate = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', month: 'long', year: 'numeric' });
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
}

export function AccountPage({
  user, ads, adsStatus, phone, onPhoneChange, onOpenBoost, onExplore, onOpenAds,
  onLogout, onRetryAds, onSaveProfile,
}: AccountPageProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name);
  const [district, setDistrict] = useState(user.district);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [contactDraft, setContactDraft] = useState(phone);
  const support = supportWhatsApp('Hola, necesito información sobre mi cuenta de PubliGo.');

  const initials = user.name.trim().split(/\s+/u).slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '').join('').toLocaleUpperCase('es-PE');
  const createdAt = new Date(utcInstant(user.createdAt));
  const metrics = [
    { label: 'Publicaciones', value: ads.length, icon: LayoutList, color: 'bg-subtle text-muted' },
    { label: 'Activos', value: ads.filter((ad) => ad.status === 'active').length, icon: CircleCheck, color: 'bg-success-soft text-success-ink' },
    { label: 'En revisión', value: ads.filter((ad) => ad.status === 'pending').length, icon: Clock3, color: 'bg-accent-soft text-accent-ink' },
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

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pt-8">
      <button type="button" onClick={onExplore} className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft aria-hidden="true" className="size-4" /> Volver a explorar
      </button>
      <h1 className="mb-5 text-3xl font-extrabold tracking-tight text-ink">Perfil</h1>

      <section aria-labelledby="account-name" className="pg-surface overflow-hidden">
        <div className="pg-hero p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-3 sm:gap-5">
              <div aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-soft text-xl font-extrabold text-ink sm:size-20 sm:text-3xl">{initials}</div>
              <div className="min-w-0">
                <p className="mb-1 text-xs font-semibold text-muted">{accountLabels[user.role]}</p>
                <h3 id="account-name" className="wrap-anywhere text-xl font-extrabold tracking-tight sm:text-3xl">{user.name}</h3>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><MapPin aria-hidden="true" className="size-4 shrink-0" /> {user.district}, Ayacucho</p>
              </div>
            </div>
            {!editing && (
              <button type="button" onClick={startEditing} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-surface px-4 text-sm font-bold text-ink hover:bg-accent-soft">
                <Pencil aria-hidden="true" className="size-4" /> Editar perfil
              </button>
            )}
          </div>
        </div>
        {editing ? (
          <form onSubmit={saveProfile} className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <label className="text-sm font-semibold text-ink">
              Nombre
              <input autoFocus className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} disabled={saving} />
            </label>
            <label className="text-sm font-semibold text-ink">
              Distrito
              <select className={fieldClass} value={district} onChange={(event) => setDistrict(event.target.value as UserDTO['district'])} disabled={saving}>
                {AYACUCHO_DISTRICTS.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            {error && <p role="alert" className="text-sm text-danger-ink sm:col-span-2">{error}</p>}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-strong px-4 text-sm font-bold text-on-strong hover:bg-strong/85 disabled:opacity-60">{saving ? 'Guardando…' : 'Guardar cambios'}</button>
              <button type="button" disabled={saving} onClick={() => setEditing(false)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-muted hover:bg-subtle disabled:opacity-60">Cancelar</button>
            </div>
          </form>
        ) : (
          <dl className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <div className="min-w-0">
              <dt className="flex items-center gap-2 text-xs font-semibold text-quiet"><Mail aria-hidden="true" className="size-4" /> Correo electrónico</dt>
              <dd className="mt-1 wrap-anywhere text-sm font-semibold text-ink">{user.email}</dd>
            </div>
            {!Number.isNaN(createdAt.getTime()) && (
              <div>
                <dt className="flex items-center gap-2 text-xs font-semibold text-quiet"><CalendarDays aria-hidden="true" className="size-4" /> Cuenta creada en</dt>
                <dd className="mt-1 text-sm font-semibold text-ink">{localDate.format(createdAt)}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section aria-labelledby="account-contact" className="pg-surface p-5 sm:p-6">
          <h3 id="account-contact" className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <Smartphone aria-hidden="true" className="size-5 text-accent-ink" /> Contacto para tus avisos
          </h3>
          <p className="mb-4 mt-1 text-sm text-muted">Guarda tu WhatsApp en este navegador. Al publicar, tú eliges qué avisos mostrarán el botón de contacto.</p>
          <form onSubmit={(event) => { event.preventDefault(); onPhoneChange(contactDraft); }}>
            <PhoneField value={contactDraft} onChange={setContactDraft} />
            <button disabled={contactDraft === phone} className="mt-3 min-h-11 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-50">Guardar contacto</button>
          </form>
          {support && <a className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-success-ink underline" href={support} target="_blank" rel="noopener noreferrer">Consultar a PubliGo por WhatsApp</a>}
        </section>

        <section aria-labelledby="account-boost" className="pg-surface flex flex-col items-start border-accent-line bg-accent-soft p-5 sm:p-6">
          <h3 id="account-boost" className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <Zap aria-hidden="true" className="size-5 text-accent-ink" /> PubliGo Boost
          </h3>
          <p className="mb-4 mt-1 text-sm text-muted">Dale prioridad a un aviso en el catálogo y consulta hasta cuándo estará destacado.</p>
          <button type="button" onClick={onOpenBoost} className="mt-auto inline-flex min-h-11 items-center gap-2 rounded-xl bg-strong px-4 text-sm font-bold text-on-strong hover:bg-strong/85">
            Gestionar campañas <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </section>
      </div>

      <section aria-labelledby="account-activity" className="pg-surface mt-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 id="account-activity" className="text-lg font-extrabold text-ink">Actividad de tus publicaciones</h2>
          <button type="button" onClick={onOpenAds} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-ink hover:underline">
            Gestionar avisos <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </div>
        {adsStatus === 'loading' && <p role="status" className="my-2 text-sm text-muted">Cargando tus avisos…</p>}
        {adsStatus === 'error' && (
          <p role="status" className="my-2 text-sm text-muted">
            No se pudieron cargar los avisos.{' '}
            <button type="button" onClick={onRetryAds} className="min-h-11 font-bold underline">Reintentar</button>
          </p>
        )}
        <dl className="mt-2 grid grid-cols-3 gap-2 sm:gap-4">
          {metrics.map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="flex min-w-0 flex-col rounded-2xl border border-line bg-canvas p-2.5 sm:p-4">
              <Icon aria-hidden="true" className={`mb-2 size-8 rounded-lg p-2 ${color}`} />
              <dt className="order-last mt-1 text-xs font-semibold text-muted sm:text-sm">{label}</dt>
              <dd className="text-2xl font-extrabold tabular-nums text-ink">{adsStatus === 'ready' ? value : '—'}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-5 flex justify-end">
        <button type="button" onClick={onLogout} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-danger-line bg-surface px-4 text-sm font-bold text-danger-ink hover:bg-danger-soft">
          <LogOut aria-hidden="true" className="size-4" /> Cerrar sesión
        </button>
      </div>
    </main>
  );
}
