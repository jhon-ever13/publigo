import { useState, type FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, CircleCheck, Clock3, LayoutList, LogOut,
  Mail, MapPin, Pencil, Plus, Smartphone, Zap,
} from 'lucide-react';
import { AYACUCHO_DISTRICTS, type AdDTO, type UserDTO } from '@anunciaedge/shared';
import { PhoneField } from './PhoneField.js';

const accountLabels = { client: 'Cuenta personal', mype: 'Cuenta MYPE', admin: 'Administración' };
const localDate = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' });
const fieldClass = 'mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-hidden focus:ring-2 focus:ring-amber-200 disabled:bg-slate-50';

interface AccountPageProps {
  user: UserDTO;
  ads: AdDTO[];
  adsStatus: 'loading' | 'ready' | 'error';
  phone: string;
  onPhoneChange: (phone: string) => void;
  onOpenBoost: () => void;
  onExplore: () => void;
  onOpenAds: () => void;
  onPublish: () => void;
  onLogout: () => void;
  onRetryAds: () => void;
  onSaveProfile: (profile: Pick<UserDTO, 'name' | 'district'>) => Promise<void>;
}

export function AccountPage({
  user, ads, adsStatus, phone, onPhoneChange, onOpenBoost, onExplore, onOpenAds,
  onPublish, onLogout, onRetryAds, onSaveProfile,
}: AccountPageProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name);
  const [district, setDistrict] = useState(user.district);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const initials = user.name.trim().split(/\s+/u).slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '').join('').toLocaleUpperCase('es-PE');
  const createdAt = new Date(user.createdAt.replace(' ', 'T'));
  const metrics = [
    { label: 'Mis avisos', value: ads.length, icon: LayoutList, color: 'bg-slate-100 text-slate-700' },
    { label: 'Activos', value: ads.filter((ad) => ad.status === 'active').length, icon: CircleCheck, color: 'bg-emerald-50 text-emerald-800' },
    { label: 'En revisión', value: ads.filter((ad) => ad.status === 'pending').length, icon: Clock3, color: 'bg-amber-50 text-amber-900' },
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
      <button type="button" onClick={onExplore} className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-950">
        <ArrowLeft aria-hidden="true" className="size-4" /> Volver a explorar
      </button>
      <h2 className="mb-5 text-3xl font-extrabold tracking-tight text-slate-950">Mi cuenta</h2>

      <section aria-labelledby="account-name" className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-[#132745] bg-[radial-gradient(ellipse_at_top_right,#39577d,transparent_65%)] p-5 text-white sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-3 sm:gap-5">
              <div aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-2xl bg-amber-200 text-xl font-extrabold text-slate-950 sm:size-20 sm:text-3xl">{initials}</div>
              <div className="min-w-0">
                <p className="mb-1 text-xs font-bold text-amber-200">{accountLabels[user.role]}</p>
                <h3 id="account-name" className="wrap-anywhere text-xl font-extrabold tracking-tight sm:text-3xl">{user.name}</h3>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-200"><MapPin aria-hidden="true" className="size-4 shrink-0" /> {user.district}, Ayacucho</p>
              </div>
            </div>
            {!editing && (
              <button type="button" onClick={startEditing} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-slate-900 hover:bg-amber-100">
                <Pencil aria-hidden="true" className="size-4" /> Editar perfil
              </button>
            )}
          </div>
        </div>
        {editing ? (
          <form onSubmit={saveProfile} className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <label className="text-sm font-semibold text-slate-800">
              Nombre
              <input autoFocus className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} disabled={saving} />
            </label>
            <label className="text-sm font-semibold text-slate-800">
              Distrito
              <select className={fieldClass} value={district} onChange={(event) => setDistrict(event.target.value as UserDTO['district'])} disabled={saving}>
                {AYACUCHO_DISTRICTS.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            {error && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{error}</p>}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60">{saving ? 'Guardando…' : 'Guardar cambios'}</button>
              <button type="button" disabled={saving} onClick={() => setEditing(false)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60">Cancelar</button>
            </div>
          </form>
        ) : (
          <dl className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <div className="min-w-0">
              <dt className="flex items-center gap-2 text-xs font-semibold text-slate-500"><Mail aria-hidden="true" className="size-4" /> Correo electrónico</dt>
              <dd className="mt-1 wrap-anywhere text-sm font-semibold text-slate-900">{user.email}</dd>
            </div>
            {!Number.isNaN(createdAt.getTime()) && (
              <div>
                <dt className="flex items-center gap-2 text-xs font-semibold text-slate-500"><CalendarDays aria-hidden="true" className="size-4" /> Cuenta creada en</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900">{localDate.format(createdAt)}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section aria-labelledby="account-contact" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h3 id="account-contact" className="flex items-center gap-2 text-lg font-extrabold text-slate-950">
            <Smartphone aria-hidden="true" className="size-5 text-amber-700" /> Contacto para tus avisos
          </h3>
          <p className="mb-4 mt-1 text-sm text-slate-600">El celular solo se muestra en esta vista previa y se borra al recargar la página.</p>
          <PhoneField value={phone} onChange={onPhoneChange} />
        </section>

        <section aria-labelledby="account-boost" className="flex flex-col items-start rounded-3xl border border-amber-200 bg-amber-50 p-5 shadow-sm sm:p-6">
          <h3 id="account-boost" className="flex items-center gap-2 text-lg font-extrabold text-slate-950">
            <Zap aria-hidden="true" className="size-5 text-amber-700" /> PubliGo Boost
          </h3>
          <p className="mb-4 mt-1 text-sm text-slate-700">Consulta cómo se verá la recarga para destacar tus avisos.</p>
          <button type="button" onClick={onOpenBoost} className="mt-auto inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-700">
            Ver recarga <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </section>
      </div>

      <section aria-labelledby="account-activity" className="mt-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h3 id="account-activity" className="text-lg font-extrabold text-slate-950">Actividad de tus avisos</h3>
          <button type="button" onClick={onOpenAds} className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold text-slate-700 hover:text-slate-950">
            Ver mis avisos <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </div>
        {adsStatus === 'loading' && <p role="status" className="my-2 text-sm text-slate-600">Cargando tus avisos…</p>}
        {adsStatus === 'error' && (
          <p role="status" className="my-2 text-sm text-slate-700">
            No se pudieron cargar los avisos.{' '}
            <button type="button" onClick={onRetryAds} className="min-h-11 font-bold underline">Reintentar</button>
          </p>
        )}
        <dl className="mt-2 grid grid-cols-3 gap-2 sm:gap-4">
          {metrics.map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="flex min-w-0 flex-col rounded-2xl border border-slate-100 bg-slate-50 p-2.5 sm:p-4">
              <Icon aria-hidden="true" className={`mb-2 size-8 rounded-lg p-2 ${color}`} />
              <dt className="order-last mt-1 text-xs font-semibold text-slate-600 sm:text-sm">{label}</dt>
              <dd className="text-2xl font-extrabold tabular-nums text-slate-950">{adsStatus === 'ready' ? value : '—'}</dd>
            </div>
          ))}
        </dl>
        <button type="button" onClick={onPublish} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950 hover:bg-amber-300">
          <Plus aria-hidden="true" className="size-4" /> Publicar aviso
        </button>
      </section>

      <div className="mt-5 flex justify-end">
        <button type="button" onClick={onLogout} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-bold text-rose-700 hover:bg-rose-50">
          <LogOut aria-hidden="true" className="size-4" /> Cerrar sesión
        </button>
      </div>
    </main>
  );
}
