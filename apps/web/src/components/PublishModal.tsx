import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  MapPin,
  Megaphone,
  MessageCircle,
  Mic,
  MicOff,
  Package,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  AD_CATEGORIES,
  AYACUCHO_DISTRICTS,
  MAX_AD_IMAGES,
  buildGoogleMapsUrl,
  isValidGoogleMapsUrl,
  type AdCategory,
  type AdType,
  type AyacuchoDistrict,
} from '@anunciaedge/shared';
import { api } from '../lib/api.js';
import { compressImageToWebP } from '../lib/imageCompress.js';
import { TurnstileWidget } from './TurnstileWidget.js';
import { PhoneField } from './PhoneField.js';
import { LocationPicker, type LocationValue } from './LocationPicker.js';
import { DefaultAdCover } from './DefaultAdCover.js';
import { publicAdContact, withPublicWhatsApp } from '../lib/marketplace.js';
import { formatPeruTime, fromPeruInput, serverNow } from '../lib/publicationTime.js';

const AI_DRAFT_EXAMPLES = [
  'Se busca ayudante de cocina en Huamanga turno mañana, pago S/ 45 diarios, referencia Mercado Central, por 7 días',
  'Feria gastronómica ayacuchana este sábado en San Juan Bautista frente a la plaza principal, ingreso libre',
  'Alquilo cuarto amoblado con wifi en Jesús Nazareno cerca a la UNSCH por S/ 380 mensuales',
] as const;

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
  const [location, setLocation] = useState<LocationValue>({ locationReference: '', mapsUrl: '' });
  const [aiPrompt, setAiPrompt] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [listening, setListening] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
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

  function handleVoiceDictation() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Tu navegador no soporta dictado por voz. Escribe tu idea en el cuadro de texto.');
      return;
    }

    interface SpeechRecognitionLike {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start(): void;
    }

    setError(null);
    setListening(true);
    try {
      const recognition = new SpeechRec();
      recognition.lang = 'es-PE';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setAiPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, 600));
        }
      };
      recognition.onerror = () => {
        setError('No se pudo capturar el audio. Verifica el permiso de micrófono.');
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      recognition.start();
    } catch {
      setListening(false);
      setError('No se pudo iniciar el dictado por voz.');
    }
  }

  async function handleGenerateDraftWithAI() {
    if (aiPrompt.trim().length < 8) {
      setError('Escribe en una frase qué deseas anunciar (mínimo 8 caracteres).');
      return;
    }
    setError(null);
    setDraftNotice(null);
    setDrafting(true);
    try {
      const res = await api.draftAd({
        prompt: aiPrompt.trim(),
        preferredType: 'need',
        district,
      });
      const d = res.data;
      setType(d.type);
      setTitle(d.title);
      setDescription(d.description);
      setCategory(d.category);
      setDistrict(d.district);
      setPricePen(d.pricePen > 0 ? String(d.pricePen) : '');
      setEndMode('duration');
      setDays(String(d.durationDays));
      setLocation((prev) => ({
        ...prev,
        locationReference: d.locationReference || prev.locationReference,
      }));
      setDraftNotice(
        `Borrador mejorado con IA (${d.type === 'offer' ? 'Oferta' : 'Aviso'} · ${d.category}). Ajusta el punto en Google Maps si lo necesitas.`,
      );
      setChoosingType(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el borrador con IA.');
    } finally {
      setDrafting(false);
    }
  }

  async function handleEnhanceWithAI() {
    if (title.trim().length < 3 || description.trim().length < 5) {
      setError('Escribe primero un título y borrador corto para mejorarlo con IA.');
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
        locationReference: location.locationReference.trim() || undefined,
      });
      setTitle(res.data.improvedTitle);
      setDescription(res.data.improvedDescription);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo mejorar la redacción');
    } finally {
      setEnhancing(false);
    }
  }

  function showPreview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (publicAdContact(description).description.length < 15 || title.trim().length < 5) {
      setError('Escribe un título de al menos 5 caracteres y una descripción de al menos 15.');
      return;
    }
    if (location.mapsUrl.trim() && !isValidGoogleMapsUrl(location.mapsUrl)) {
      setError('Ingresa un enlace válido de Google Maps (google.com/maps o maps.app.goo.gl).');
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
      if (location.locationReference.trim()) {
        formData.append('locationReference', location.locationReference.trim());
      }
      if (location.locationLat !== undefined && location.locationLng !== undefined) {
        formData.append('locationLat', String(location.locationLat));
        formData.append('locationLng', String(location.locationLng));
      }
      if (location.mapsUrl.trim()) {
        formData.append('mapsUrl', location.mapsUrl.trim());
      }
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
      setLocation({ locationReference: '', mapsUrl: '' });
      setAiPrompt('');
      setDraftNotice(null);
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

  const previewMapsUrl = buildGoogleMapsUrl({
    mapsUrl: location.mapsUrl,
    locationLat: location.locationLat,
    locationLng: location.locationLng,
    locationReference: location.locationReference,
    district,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
      <div className="pg-surface max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-3xl sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Megaphone aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-accent-soft p-2.5 text-accent-ink" />
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-ink">
                {preview ? 'Vista previa' : choosingType ? 'Crear anuncio o aviso' : type === 'offer' ? 'Publicar oferta' : 'Publicar aviso'}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {preview
                  ? 'Revisa el contenido, la ubicación en Google Maps y la vigencia.'
                  : choosingType
                    ? 'Mejora tu publicación con IA o elige el tipo manualmente.'
                    : 'Indica qué anuncias, el punto de referencia y hasta cuándo estará vigente.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePublication}
            disabled={submitting || enhancing || drafting || preparingPhotos}
            aria-label="Cerrar publicación"
            className="pg-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {choosingType ? (
          <div className="space-y-4">
            <section className="rounded-2xl border border-match-line bg-match-soft/70 p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-match-ink">
                  <Wand2 aria-hidden="true" className="size-4" />
                  Mejorar con la IA
                </div>
                <button
                  type="button"
                  onClick={handleVoiceDictation}
                  disabled={drafting || listening}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-match-line bg-surface px-2.5 text-[11px] font-bold text-match-ink transition hover:bg-match-soft disabled:opacity-60"
                >
                  {listening ? (
                    <>
                      <MicOff aria-hidden="true" className="size-3.5 animate-pulse" /> Escuchando…
                    </>
                  ) : (
                    <>
                      <Mic aria-hidden="true" className="size-3.5" /> Dictar con voz
                    </>
                  )}
                </button>
              </div>
              <p className="mb-2.5 text-xs text-muted">
                Describe tu anuncio en una frase y la IA completará el título, descripción, categoría, distrito, vigencia y referencia.
              </p>
              <textarea
                rows={3}
                maxLength={600}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Ej. Se busca mozo urgente en Huamanga turno tarde, pago S/ 50 diarios, referencia Plaza de Armas, por 5 días…"
                className="pg-field bg-surface"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {AI_DRAFT_EXAMPLES.map((example, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAiPrompt(example)}
                    className="rounded-full border border-match-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-match-ink hover:bg-match-soft"
                  >
                    Ejemplo {idx + 1}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={drafting || aiPrompt.trim().length < 8}
                onClick={() => void handleGenerateDraftWithAI()}
                className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-strong px-4 text-sm font-bold text-on-strong transition hover:bg-strong/90 disabled:opacity-50"
              >
                <Sparkles aria-hidden="true" className="size-4" />
                {drafting ? 'Mejorando con la IA…' : 'Mejorar con la IA'}
              </button>
            </section>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => { setType('offer'); setDraftNotice(null); setChoosingType(false); }}
                className="rounded-2xl border border-accent-line bg-accent-soft p-4 text-left text-accent-ink hover:bg-accent-soft"
              >
                <Package aria-hidden="true" className="mb-2 size-5" />
                <span className="block text-base font-extrabold">Publicar Oferta</span>
                <span className="mt-1 block text-sm">Ofrece un producto, servicio, alquiler o promoción local.</span>
              </button>
              <button
                type="button"
                onClick={() => { setType('need'); setDraftNotice(null); setChoosingType(false); }}
                className="rounded-2xl border border-success-line bg-success-soft p-4 text-left text-success-ink hover:bg-success-soft"
              >
                <Megaphone aria-hidden="true" className="mb-2 size-5" />
                <span className="block text-base font-extrabold">Publicar Aviso</span>
                <span className="mt-1 block text-sm">Publica una convocatoria, empleo, evento, urgencia o necesidad con punto en Maps.</span>
              </button>
            </div>
          </div>
        ) : (
        <form onSubmit={showPreview} hidden={preview} className="space-y-4">
          <button type="button" disabled={submitting || enhancing} onClick={() => { setChoosingType(true); setError(null); setTurnstileToken(''); }} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted hover:text-ink">
            <ArrowLeft aria-hidden="true" className="size-4" /> Volver a opciones o asistente IA
          </button>
          {draftNotice && (
            <p className="rounded-xl border border-match-line bg-match-soft px-3 py-2 text-xs font-semibold text-match-ink">
              {draftNotice}
            </p>
          )}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="publish-title" className="text-xs font-semibold text-muted">{type === 'offer' ? 'Título de la oferta' : 'Título del aviso'}</label>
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
            <label htmlFor="publish-description" className="mb-1 block text-xs font-semibold text-muted">{type === 'offer' ? 'Detalles de la oferta' : 'Detalles del aviso'}</label>
            <textarea
              id="publish-description"
              required
              rows={4}
              minLength={15}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={type === 'offer' ? 'Indica características, disponibilidad y cómo se entrega.' : 'Indica qué anuncias o necesitas, horarios, requisitos y zona.'}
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

          <LocationPicker
            district={district}
            value={location}
            disabled={submitting || enhancing}
            onChange={setLocation}
          />

          <fieldset className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
            <legend className="px-1 text-sm font-bold text-ink">Vigencia · hora de Perú</legend>
            <label className="text-sm font-semibold text-muted sm:col-span-2">Inicio (opcional)
              <input type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} className="pg-field mt-1" />
              <span className="mt-1 block text-xs font-normal">
                {type === 'offer'
                  ? 'Si lo dejas vacío, la vigencia empieza al registrar la oferta. Las ofertas se muestran cuando el administrador las aprueba.'
                  : 'Si lo dejas vacío, tu aviso se publica de inmediato sin necesidad de aprobación.'}
              </span>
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

          <section
            aria-label="Cambiar tipo de publicación"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas p-3.5"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-ink">
                Tipo de publicación: <span className="text-accent-ink">{type === 'need' ? 'Aviso' : 'Oferta'}</span>
              </p>
              <p className="text-[11px] text-muted">
                {type === 'need'
                  ? 'Se publica al instante sin esperar aprobación.'
                  : 'Las ofertas requieren aprobación del administrador.'}
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-subtle p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setType('need')}
                className={`rounded-lg px-3 py-1.5 transition ${
                  type === 'need'
                    ? 'bg-surface text-ink shadow-xs ring-1 ring-line'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Aviso
              </button>
              <button
                type="button"
                onClick={() => setType('offer')}
                className={`rounded-lg px-3 py-1.5 transition ${
                  type === 'offer'
                    ? 'bg-surface text-ink shadow-xs ring-1 ring-line'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Oferta
              </button>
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
              {previewPhotos[0] ? (
                <img src={previewPhotos[0]} alt="Foto principal del aviso" className="aspect-video w-full object-cover" />
              ) : (
                <DefaultAdCover
                  type={type}
                  category={category}
                  district={district}
                />
              )}
              {previewPhotos.length > 1 && <div className="flex gap-2 overflow-x-auto px-4 pt-3">
                {previewPhotos.slice(1).map((photo, index) => <img key={photo} src={photo} alt={`Foto ${index + 2} del aviso`} className="size-14 shrink-0 rounded-md object-cover" />)}
              </div>}
              <div className="space-y-2 p-4">
                <p className="text-xs font-semibold text-muted">{type === 'offer' ? 'Oferta' : 'Aviso'} · {category} · {district}</p>
                <h3 className="wrap-anywhere text-xl font-bold text-ink">{title.trim()}</h3>
                {Number(pricePen) > 0 && <p className="text-sm font-bold text-ink">{type === 'offer' ? 'Precio' : 'Monto / presupuesto'} · S/ {Number(pricePen).toFixed(2)}</p>}
                {(location.locationReference.trim() || previewMapsUrl) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-subtle px-3 py-2 text-xs text-ink">
                    <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-accent-ink" />
                    <span className="min-w-0 flex-1">
                      {location.locationReference.trim() || `Punto fijado en ${district}`}
                    </span>
                    {previewMapsUrl && (
                      <a
                        href={previewMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-accent-ink underline"
                      >
                        Google Maps <ExternalLink aria-hidden="true" className="size-3" />
                      </a>
                    )}
                  </div>
                )}
                <p className="text-sm text-muted">Inicio · {start ? formatPeruTime(fromPeruInput(start)) : 'Al registrar el aviso'}</p>
                <p className="text-sm text-muted">{endMode === 'date' ? 'Fin · ' + formatPeruTime(fromPeruInput(end)) : 'Duración · ' + days + ' días'} (hora de Perú)</p>
                {authorName && <p className="text-sm text-muted">{authorName}</p>}
                <p className="whitespace-pre-wrap wrap-anywhere text-sm text-muted">{publicAdContact(description).description}</p>
                {whatsAppPhone && <p className="text-sm font-semibold text-success-ink">WhatsApp público · +51 {whatsAppPhone}</p>}
              </div>
            </article>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2.5">
              <span className="text-xs font-semibold text-muted">
                Publicar como: <strong className="text-ink">{type === 'need' ? 'Aviso' : 'Oferta'}</strong>
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setType((prev) => (prev === 'need' ? 'offer' : 'need'))}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink transition hover:bg-subtle disabled:opacity-50"
              >
                Cambiar a {type === 'need' ? 'Oferta' : 'Aviso'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setPreview(false); setPreviewPhotos([]); setError(null); }} disabled={submitting} className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-ink hover:bg-subtle">Volver a editar</button>
              <button type="button" onClick={() => void publishAd()} disabled={submitting || !turnstileToken} className="pg-primary">
                {submitting ? 'Publicando…' : type === 'offer' ? 'Publicar oferta' : 'Publicar aviso'}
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
