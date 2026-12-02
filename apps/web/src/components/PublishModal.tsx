import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, Megaphone, MessageCircle, Package, Search, Sparkles, Upload, X } from 'lucide-react';
import {
  AD_CATEGORIES,
  AYACUCHO_DISTRICTS,
  MAX_AD_IMAGES,
  type AdCategory,
  type AdType,
  type AyacuchoDistrict,
} from '@anunciaedge/shared';
import { api } from '../lib/api.js';
import { compressImageToWebP } from '../lib/imageCompress.js';
import { TurnstileWidget } from './TurnstileWidget.js';

interface PublishModalProps {
  open: boolean;
  defaultDistrict: AyacuchoDistrict;
  contactPhone: string;
  onClose: () => void;
  onPublished: (message: string) => void;
}

export function PublishModal({
  open,
  defaultDistrict,
  contactPhone,
  onClose,
  onPublished,
}: PublishModalProps) {
  const [type, setType] = useState<AdType>('offer');
  const [choosingType, setChoosingType] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<AdCategory | ''>('');
  const [district, setDistrict] = useState<AyacuchoDistrict>(defaultDistrict);
  const [pricePen, setPricePen] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const [enhancing, setEnhancing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function resetVerification() {
    setTurnstileToken('');
    setVerificationAttempt((attempt) => attempt + 1);
  }

  function closePublication() {
    setChoosingType(true);
    setError(null);
    setTurnstileToken('');
    onClose();
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []).slice(0, MAX_AD_IMAGES);
    const compressed = await Promise.all(selected.map((f) => compressImageToWebP(f)));
    setFiles(compressed);
  }

  async function handleEnhanceWithAI() {
    if (title.trim().length < 3 || description.trim().length < 5) {
      setError('Escribe primero un título y borrador corto para que Workers AI lo mejore.');
      return;
    }
    setError(null);
    setEnhancing(true);
    try {
      const res = await api.enhanceCopy({
        type,
        title,
        description,
        category: category || undefined,
        district,
        turnstileToken: turnstileToken || undefined,
      });
      setTitle(res.data.improvedTitle);
      setDescription(res.data.improvedDescription);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo mejorar la redacción');
    } finally {
      setEnhancing(false);
      resetVerification();
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (choosingType || !category || !turnstileToken || enhancing || submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('type', type);
      formData.append('title', title);
      formData.append('description', description);
      formData.append('category', category);
      formData.append('district', district);
      formData.append('pricePen', pricePen);
      if (turnstileToken) {
        formData.append('turnstileToken', turnstileToken);
      }
      for (const file of files) {
        formData.append('images', file);
      }

      const res = await api.createAd(formData);
      setTitle('');
      setDescription('');
      setCategory('');
      setPricePen('');
      setFiles([]);
      onPublished(res.data.message);
      closePublication();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al publicar aviso');
    } finally {
      setSubmitting(false);
      resetVerification();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4">
      <div className="pg-surface max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-3xl sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Megaphone aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-amber-100 p-2.5 text-amber-900" />
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-slate-950">
                {choosingType ? 'Publicar aviso' : type === 'offer' ? 'Publicar una oferta' : 'Publicar una solicitud'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">{choosingType ? 'Elige qué quieres publicar.' : type === 'offer' ? 'Describe lo que ofreces y cuánto cuesta.' : 'Explica qué buscas y qué presupuesto tienes.'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePublication}
            disabled={submitting || enhancing}
            aria-label="Cerrar publicación"
            className="pg-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {choosingType ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => { setType('offer'); setChoosingType(false); }}
              className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-left text-amber-950 hover:bg-amber-100"
            >
              <Package aria-hidden="true" className="mb-2 size-5" />
              <span className="block text-base font-extrabold">Quiero ofrecer</span>
              <span className="mt-1 block text-sm">Publica un producto, servicio o propiedad.</span>
            </button>
            <button
              type="button"
              onClick={() => { setType('need'); setChoosingType(false); }}
              className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-left text-emerald-950 hover:bg-emerald-100"
            >
              <Search aria-hidden="true" className="mb-2 size-5" />
              <span className="block text-base font-extrabold">Quiero solicitar</span>
              <span className="mt-1 block text-sm">Publica una necesidad y recibe propuestas.</span>
            </button>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <button type="button" disabled={submitting || enhancing} onClick={() => { setChoosingType(true); setError(null); setTurnstileToken(''); }} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-950">
            <ArrowLeft aria-hidden="true" className="size-4" /> Cambiar tipo de aviso
          </button>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="publish-title" className="text-xs font-semibold text-slate-600">{type === 'offer' ? '¿Qué ofreces?' : '¿Qué buscas?'}</label>
              <button
                type="button"
                onClick={handleEnhanceWithAI}
                disabled={enhancing || submitting || !turnstileToken}
                className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {enhancing ? 'Mejorando…' : 'Mejorar con IA'}
              </button>
            </div>
            <input
              id="publish-title"
              autoFocus
              required
              minLength={5}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'offer'
                  ? 'Ej. Reparación de laptops a domicilio en Huamanga'
                  : 'Ej. Busco cuarto amoblado cerca a la UNSCH'
              }
              className="pg-field"
            />
          </div>

          <div>
            <label htmlFor="publish-description" className="mb-1 block text-xs font-semibold text-slate-600">{type === 'offer' ? 'Detalles de la oferta' : 'Requisitos de la solicitud'}</label>
            <textarea
              id="publish-description"
              required
              rows={4}
              minLength={15}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={type === 'offer' ? 'Indica características, disponibilidad y cómo se entrega.' : 'Indica qué necesitas, para cuándo y en qué zona.'}
              className="pg-field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="publish-category" className="mb-1 block text-xs font-semibold text-slate-600">Categoría</label>
              <select
                id="publish-category"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value as AdCategory | '')}
                className="pg-field"
              >
                <option value="">Elige una categoría</option>
                {AD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="publish-district" className="mb-1 block text-xs font-semibold text-slate-600">Distrito</label>
              <select
                id="publish-district"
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
              <label htmlFor="publish-price" className="mb-1 block text-xs font-semibold text-slate-600">
                {type === 'offer' ? 'Precio (S/)' : 'Presupuesto (S/)'}
              </label>
              <input
                id="publish-price"
                type="number"
                step="0.01"
                min="0"
                max="1000000"
                required
                value={pricePen}
                onChange={(e) => setPricePen(e.target.value)}
                className="pg-field"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              {type === 'offer' ? 'Fotos de la oferta' : 'Fotos de referencia'} (hasta {MAX_AD_IMAGES})
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs font-medium text-slate-600 hover:border-amber-500">
              <Upload className="h-4 w-4 text-amber-600" />
              {files.length > 0
                ? `${files.length} imagen(es) listas en formato optimizado`
                : 'Seleccionar fotos desde tu celular o PC'}
              <input
                type="file"
                accept="image/webp,image/jpeg,image/png"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <section aria-labelledby="publish-contact" className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <h3 id="publish-contact" className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <MessageCircle aria-hidden="true" className="size-4 text-amber-700" /> Contacto del aviso
            </h3>
            <p className="mt-1 text-xs text-slate-700">Las personas interesadas podrán escribirte por el chat de la aplicación.</p>
            {/^9[0-9]{8}$/.test(contactPhone) && (
              <p className="mt-2 text-xs text-slate-600">Vista previa privada del celular <span className="font-semibold">+51 {contactPhone}</span></p>
            )}
          </section>

          <TurnstileWidget key={verificationAttempt} onVerify={setTurnstileToken} />

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || enhancing || !turnstileToken}
            className="pg-primary w-full"
          >
            {submitting ? 'Publicando…' : type === 'offer' ? 'Publicar oferta' : 'Publicar solicitud'}
          </button>
        </form>
        )}
      </div>
    </div>
  );
}
