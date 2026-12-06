import { useState, type FormEvent } from 'react';
import { CheckCircle2, Flag } from 'lucide-react';
import { api } from '../lib/api.js';

const reasons = [
  ['fraud', 'Posible estafa o engaño'],
  ['inappropriate', 'Contenido inapropiado'],
  ['duplicate', 'Aviso duplicado o spam'],
  ['other', 'Otro motivo'],
] as const;

type ReportReason = (typeof reasons)[number][0];

export function ReportAd({
  adId,
  userId,
  onRequireAuth,
}: {
  adId: string;
  userId?: string;
  onRequireAuth?: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  if (!userId) {
    return (
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-4 py-3 text-xs text-muted">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Flag aria-hidden="true" className="size-4 text-danger-ink" />
          ¿Ves algún problema con este aviso? Inicia sesión para reportarlo.
        </span>
        {onRequireAuth && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-surface px-3 py-1.5 font-bold text-ink ring-1 ring-line transition hover:bg-subtle"
          >
            Iniciar sesión
          </button>
        )}
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason || submitting) return;
    if (!userId) {
      setError('Inicia sesión para enviar un reporte a moderación.');
      return;
    }
    if (reason === 'other' && details.trim().length < 3) {
      setError('Describe brevemente el problema (mínimo 3 caracteres).');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await api.reportAd(adId, { reason, details: details.trim() });
      setSubmitted(true);
      setReason('');
      setDetails('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el reporte.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <details className="mt-5 rounded-xl border border-line bg-surface px-4">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-muted hover:text-ink">
        <span className="inline-flex items-center gap-2 align-middle">
          <Flag aria-hidden="true" className="size-4 text-danger-ink" /> Reportar aviso
        </span>
      </summary>
      {submitted ? (
        <div role="status" className="flex items-center gap-2 border-t border-line py-4 text-sm font-semibold text-success-ink">
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          Reporte enviado a moderación. Gracias por ayudar a mantener segura la comunidad en Ayacucho.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3 border-t border-line py-4">
          <p className="text-xs text-muted">
            Tu reporte se guarda directamente en moderación para revisión del equipo administrador.
          </p>
          <label className="block text-sm font-semibold text-ink">
            Motivo
            <select
              required
              disabled={submitting}
              value={reason}
              onChange={(event) => setReason(event.target.value as ReportReason | '')}
              className="pg-field mt-1"
            >
              <option value="">Elige un motivo</option>
              {reasons.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-ink">
            Detalles {reason !== 'other' && <span className="font-normal text-muted">(opcional)</span>}
            <textarea
              disabled={submitting}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              required={reason === 'other'}
              maxLength={500}
              rows={3}
              className="pg-field mt-1"
              placeholder="Describe brevemente qué encontraste en el aviso."
            />
          </label>
          <button type="submit" disabled={submitting || !reason} className="pg-primary">
            {submitting ? 'Enviando reporte…' : 'Enviar reporte a moderación'}
          </button>
          {error && (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {error}
            </p>
          )}
        </form>
      )}
    </details>
  );
}
