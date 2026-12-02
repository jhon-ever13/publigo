import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Megaphone, MessageCircle, Sparkles, Upload, X } from 'lucide-react';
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
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<AdCategory>('Tecnología y Reparaciones');
  const [district, setDistrict] = useState<AyacuchoDistrict>(defaultDistrict);
  const [pricePen, setPricePen] = useState('50');
  const [files, setFiles] = useState<File[]>([]);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [enhancing, setEnhancing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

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
        category,
        district,
        turnstileToken: turnstileToken || undefined,
      });
      setTitle(res.data.improvedTitle);
      setDescription(res.data.improvedDescription);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo mejorar la redacción');
    } finally {
      setEnhancing(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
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
      setFiles([]);
      onPublished(res.data.message);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al publicar aviso');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4">
      <div className="pg-surface max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-3xl sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Megaphone aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-amber-100 p-2.5 text-amber-900" />
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-slate-950">Publicar aviso</h2>
              <p className="mt-1 text-sm text-slate-600">Describe lo que ofreces o necesitas y agrega fotos.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar publicación"
            className="pg-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('offer')}
              aria-pressed={type === 'offer'}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                type === 'offer'
                ? 'border-amber-400 bg-amber-100 text-amber-950'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              Ofrezco
            </button>
            <button
              type="button"
              onClick={() => setType('need')}
              aria-pressed={type === 'need'}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                type === 'need'
                ? 'border-emerald-400 bg-emerald-100 text-emerald-950'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              Necesito
            </button>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600">Título del aviso</label>
              <button
                type="button"
                onClick={handleEnhanceWithAI}
                disabled={enhancing}
                className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {enhancing ? 'Mejorando…' : 'Mejorar con IA'}
              </button>
            </div>
            <input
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
            <label className="mb-1 block text-xs font-semibold text-slate-600">Descripción</label>
            <textarea
              required
              rows={4}
              minLength={15}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detalla qué ofreces o necesitas, horarios y zona de referencia..."
              className="pg-field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Categoría</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AdCategory)}
                className="pg-field"
              >
                {AD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Distrito</label>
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
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {type === 'offer' ? 'Precio (S/)' : 'Presupuesto (S/)'}
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={pricePen}
                onChange={(e) => setPricePen(e.target.value)}
                className="pg-field"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Fotos (hasta {MAX_AD_IMAGES})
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

          <TurnstileWidget onVerify={setTurnstileToken} />

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="pg-primary w-full"
          >
            {submitting ? 'Publicando…' : 'Publicar aviso'}
          </button>
        </form>
      </div>
    </div>
  );
}
