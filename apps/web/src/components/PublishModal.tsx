import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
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
import { PhoneField } from './PhoneField.js';
import { publicAdContact, withPublicWhatsApp } from '../lib/marketplace.js';
import { formatPeruTime, fromPeruInput, serverNow } from '../lib/publicationTime.js';

interface PublishModalProps {
  open: boolean;
  defaultDistrict: AyacuchoDistrict;
  contactPhone: string;
  authorName?: string;
  onClose: () => void;
  onPublished: (message: string) => void;
}

export function PublishModal({
  open,
  defaultDistrict,
  contactPhone,
  authorName,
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
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [endMode, setEndMode] = useState<'duration' | 'date'>('duration');
  const [days, setDays] = useState('30');
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState(false);
  const [previewPhotos, setPreviewPhotos] = useState<string[]>([]);
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const [enhancing, setEnhancing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setWhatsAppPhone(contactPhone);
  }, [open, contactPhone]);

  useEffect(() => {
    if (!open || !preview) return;
    const urls = files.map((file) => URL.createObjectURL(file));
    setPreviewPhotos(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files, open, preview]);

  if (!open) return null;

  function resetVerification() {
    setTurnstileToken('');
    setVerificationAttempt((attempt) => attempt + 1);
  }

  function closePublication() {
    setChoosingType(true);
    setPreview(false);
    setPreviewPhotos([]);
    setError(null);
    setTurnstileToken('');
    onClose();
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []).slice(0, MAX_AD_IMAGES);
    setPreparingPhotos(true);
    setError(null);
    try {
      setFiles(await Promise.all(selected.map((file) => compressImageToWebP(file))));
    } catch {
      setError('No se pudieron preparar las fotos seleccionadas.');
    } finally {
      setPreparingPhotos(false);
    }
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

  function showPreview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (publicAdContact(description).description.length < 15 || title.trim().length < 5) {
      setError('Escribe un título de al menos 5 caracteres y una descripción de al menos 15.');
      return;
    }
    if (whatsAppPhone && !/^9[0-9]{8}$/.test(whatsAppPhone)) {
      setError('Ingresa un número de WhatsApp válido para recibir consultas.');
      return;
    }
    if (withPublicWhatsApp(description, whatsAppPhone).length > 2000) {
      setError('Acorta la descripción para que el texto y el contacto entren en el aviso.');
      return;
    }
    if (endMode === 'date' && Date.parse(fromPeruInput(end)) <= (start ? Date.parse(fromPeruInput(start)) : serverNow())) {
      setError('La fecha de fin debe ser posterior al inicio del aviso.');
      return;
    }
    setPreview(true);
    setError(null);
  }

  async function publishAd() {
    if (!preview || !category || !turnstileToken || submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('type', type);
      formData.append('title', title);
      formData.append('description', withPublicWhatsApp(description, whatsAppPhone));
      formData.append('category', category);
      formData.append('district', district);
      formData.append('pricePen', pricePen || '0');
      if (start) formData.append('startsAt', fromPeruInput(start));
      if (endMode === 'date') formData.append('expiresAt', fromPeruInput(end));
      else formData.append('durationDays', days);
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
      setStart('');
      setEnd('');
      setEndMode('duration');
      setDays('30');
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
      <div className="pg-surface max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-3xl sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Megaphone aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-accent-soft p-2.5 text-accent-ink" />
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-ink">
                {preview ? 'Vista previa' : choosingType ? 'Publicar aviso' : type === 'offer' ? 'Publicar una oferta' : 'Publicar una solicitud'}
              </h2>
              <p className="mt-1 text-sm text-muted">{preview ? 'Revisa el contenido y la vigencia del aviso.' : choosingType ? 'Elige qué quieres publicar.' : 'Indica dónde y hasta cuándo estará disponible tu aviso.'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePublication}
            disabled={submitting || enhancing || preparingPhotos}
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
              className="rounded-2xl border border-accent-line bg-accent-soft p-4 text-left text-accent-ink hover:bg-accent-soft"
            >
              <Package aria-hidden="true" className="mb-2 size-5" />
              <span className="block text-base font-extrabold">Quiero anunciar</span>
              <span className="mt-1 block text-sm">Difunde un evento, empleo, servicio o comunicado.</span>
            </button>
            <button
              type="button"
              onClick={() => { setType('need'); setChoosingType(false); }}
              className="rounded-2xl border border-success-line bg-success-soft p-4 text-left text-success-ink hover:bg-success-soft"
            >
              <Search aria-hidden="true" className="mb-2 size-5" />
              <span className="block text-base font-extrabold">Quiero solicitar</span>
              <span className="mt-1 block text-sm">Publica una necesidad y recibe propuestas.</span>
            </button>
          </div>
        ) : (
        <form onSubmit={showPreview} hidden={preview} className="space-y-4">
          <button type="button" disabled={submitting || enhancing} onClick={() => { setChoosingType(true); setError(null); setTurnstileToken(''); }} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted hover:text-ink">
            <ArrowLeft aria-hidden="true" className="size-4" /> Cambiar tipo de aviso
          </button>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="publish-title" className="text-xs font-semibold text-muted">{type === 'offer' ? '¿Qué ofreces?' : '¿Qué buscas?'}</label>
              <button
                type="button"
                onClick={handleEnhanceWithAI}
                disabled={enhancing || submitting || !turnstileToken}
                className="inline-flex items-center gap-1 rounded-lg bg-match-soft px-2.5 py-1 text-xs font-semibold text-match-ink hover:bg-match-soft disabled:opacity-50"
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
            <label htmlFor="publish-description" className="mb-1 block text-xs font-semibold text-muted">{type === 'offer' ? 'Detalles de la oferta' : 'Requisitos de la solicitud'}</label>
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
              <label htmlFor="publish-category" className="mb-1 block text-xs font-semibold text-muted">Categoría</label>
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
              <label htmlFor="publish-district" className="mb-1 block text-xs font-semibold text-muted">Distrito</label>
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
              <label htmlFor="publish-price" className="mb-1 block text-xs font-semibold text-muted">
                {type === 'offer' ? 'Precio (S/)' : 'Presupuesto (S/)'} · opcional
              </label>
              <input
                id="publish-price"
                type="number"
                step="0.01"
                min="0"
                max="1000000"
                value={pricePen}
                onChange={(e) => setPricePen(e.target.value)}
                className="pg-field"
              />
            </div>
          </div>

          <fieldset className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
            <legend className="px-1 text-sm font-bold text-ink">Vigencia · hora de Perú</legend>
            <label className="text-sm font-semibold text-muted sm:col-span-2">Inicio (opcional)
              <input type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} className="pg-field mt-1" />
              <span className="mt-1 block text-xs font-normal">Si lo dejas vacío, la vigencia empieza al registrar el aviso. Se mostrará cuando esté aprobado.</span>
            </label>
            <label className="text-sm font-semibold text-muted">Finalización
              <select value={endMode} onChange={(event) => setEndMode(event.target.value === 'date' ? 'date' : 'duration')} className="pg-field mt-1">
                <option value="duration">Por duración</option><option value="date">Por fecha y hora</option>
              </select>
            </label>
            {endMode === 'duration' ? <label className="text-sm font-semibold text-muted">Duración en días
              <input type="number" required min="1" step="1" value={days} onChange={(event) => setDays(event.target.value)} className="pg-field mt-1" />
            </label> : <label className="text-sm font-semibold text-muted">Fecha y hora de fin
              <input type="datetime-local" required value={end} onChange={(event) => setEnd(event.target.value)} className="pg-field mt-1" />
            </label>}
          </fieldset>

          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">
              {type === 'offer' ? 'Fotos de la oferta' : 'Fotos de referencia'} (hasta {MAX_AD_IMAGES})
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-canvas px-4 py-3 text-xs font-medium text-muted hover:border-amber-500">
              <Upload className="h-4 w-4 text-accent-ink" />
              {files.length > 0
                ? `${files.length} imagen(es) listas en formato optimizado`
                : 'Seleccionar fotos desde tu celular o PC'}
              <input
                type="file"
                accept="image/webp,image/jpeg,image/png"
                multiple
                disabled={preparingPhotos}
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <section aria-labelledby="publish-contact" className="rounded-2xl border border-line bg-canvas p-4">
            <h3 id="publish-contact" className="flex items-center gap-2 text-sm font-bold text-ink">
              <MessageCircle aria-hidden="true" className="size-4 text-accent-ink" /> Contacto del aviso
            </h3>
            <p className="mt-1 text-xs text-muted">Las personas interesadas podrán escribirte por WhatsApp o por el chat de PubliGo.</p>
            <div className="mt-3 space-y-2">
              <PhoneField value={whatsAppPhone} onChange={setWhatsAppPhone} />
              <p className="text-xs text-muted">Si agregas un número, aparecerá en el aviso. Puedes usar solo el chat.</p>
            </div>
          </section>

          <button
            type="submit"
            disabled={submitting || enhancing || preparingPhotos}
            className="pg-primary w-full"
          >
            {preparingPhotos ? 'Preparando fotos…' : 'Ver vista previa'}
          </button>
        </form>
        )}
        {preview && (
          <div className="space-y-4">
            <article className="pg-surface overflow-hidden">
              {previewPhotos[0] && <img src={previewPhotos[0]} alt="Foto principal del aviso" className="aspect-video w-full object-cover" />}
              {previewPhotos.length > 1 && <div className="flex gap-2 overflow-x-auto px-4 pt-3">
                {previewPhotos.slice(1).map((photo, index) => <img key={photo} src={photo} alt={`Foto ${index + 2} del aviso`} className="size-14 shrink-0 rounded-md object-cover" />)}
              </div>}
              <div className="space-y-2 p-4">
                <p className="text-xs font-semibold text-muted">{type === 'offer' ? 'Oferta' : 'Solicitud'} · {category} · {district}</p>
                <h3 className="wrap-anywhere text-xl font-bold text-ink">{title.trim()}</h3>
                {Number(pricePen) > 0 && <p className="text-sm font-bold text-ink">{type === 'offer' ? 'Precio' : 'Presupuesto'} · S/ {Number(pricePen).toFixed(2)}</p>}
                <p className="text-sm text-muted">Inicio · {start ? formatPeruTime(fromPeruInput(start)) : 'Al registrar el aviso'}</p>
                <p className="text-sm text-muted">{endMode === 'date' ? 'Fin · ' + formatPeruTime(fromPeruInput(end)) : 'Duración · ' + days + ' días'} (hora de Perú)</p>
                {authorName && <p className="text-sm text-muted">{authorName}</p>}
                <p className="whitespace-pre-wrap wrap-anywhere text-sm text-muted">{publicAdContact(description).description}</p>
                {whatsAppPhone && <p className="text-sm font-semibold text-success-ink">WhatsApp público · +51 {whatsAppPhone}</p>}
              </div>
            </article>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setPreview(false); setPreviewPhotos([]); setError(null); }} disabled={submitting} className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-ink hover:bg-subtle">Volver a editar</button>
              <button type="button" onClick={() => void publishAd()} disabled={submitting || !turnstileToken} className="pg-primary">
                {submitting ? 'Publicando…' : type === 'offer' ? 'Publicar oferta' : 'Publicar solicitud'}
              </button>
            </div>
          </div>
        )}
        {!choosingType && <div className="mt-4"><TurnstileWidget key={verificationAttempt} onVerify={setTurnstileToken} /></div>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p>}
      </div>
    </div>
  );
}
