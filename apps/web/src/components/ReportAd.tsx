import { useState, type FormEvent } from 'react';
import { Flag } from 'lucide-react';

const reasons = [
  ['fraud', 'Posible estafa'],
  ['inappropriate', 'Contenido inapropiado'],
  ['duplicate', 'Aviso duplicado'],
  ['other', 'Otro motivo'],
] as const;

interface ReportDraft {
  reason: string;
  details: string;
}

function readDraft(key: string): ReportDraft | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!value || typeof value !== 'object' || !('reason' in value) || !('details' in value)) return null;
    if (typeof value.reason !== 'string' || typeof value.details !== 'string') return null;
    if (!reasons.some(([id]) => id === value.reason)) return null;
    return { reason: value.reason, details: value.details.slice(0, 500) };
  } catch {
    return null;
  }
}

export function ReportAd({ adId, userId }: { adId: string; userId?: string }) {
  const storageKey = `publigo-report-draft:${userId ?? 'guest'}:${adId}`;
  const [saved, setSaved] = useState(() => readDraft(storageKey));
  const [reason, setReason] = useState(saved?.reason ?? '');
  const [details, setDetails] = useState(saved?.details ?? '');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    if (reason === 'other' && !details.trim()) {
      setError('Describe el problema para guardar el borrador.');
      return;
    }
    const draft = { reason, details: details.trim() };
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
      setSaved(draft);
      setError('');
      setNotice('Borrador guardado en este navegador.');
    } catch {
      setError('No se pudo guardar el borrador en este navegador.');
    }
  }

  function removeDraft() {
    setNotice('');
    try {
      localStorage.removeItem(storageKey);
      setSaved(null);
      setReason('');
      setDetails('');
      setError('');
      setNotice('Borrador eliminado.');
    } catch {
      setError('No se pudo eliminar el borrador.');
    }
  }

  return (
    <details className="mt-5 rounded-xl border border-line bg-surface px-4">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-muted hover:text-ink">
        <span className="inline-flex items-center gap-2 align-middle"><Flag aria-hidden="true" className="size-4" /> Reportar aviso</span>
      </summary>
      <form onSubmit={saveDraft} className="space-y-3 border-t border-line py-4">
        <p className="text-sm text-muted">Puedes preparar el reporte y guardarlo como borrador. El envío a moderación está pendiente de integración.</p>
        <label className="block text-sm font-semibold text-ink">Motivo
          <select required value={reason} onChange={(event) => setReason(event.target.value)} className="pg-field mt-1">
            <option value="">Elige un motivo</option>
            {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">Detalles {reason !== 'other' && <span className="font-normal text-muted">(opcional)</span>}
          <textarea value={details} onChange={(event) => setDetails(event.target.value)} required={reason === 'other'} maxLength={500} rows={3} className="pg-field mt-1" placeholder="Describe qué encontraste en el aviso." />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="pg-primary">Guardar borrador</button>
          {saved && <button type="button" onClick={removeDraft} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted hover:bg-subtle">Borrar borrador</button>}
        </div>
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
        {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
      </form>
    </details>
  );
}
