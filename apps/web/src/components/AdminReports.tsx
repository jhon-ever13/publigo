import { useEffect, useState } from 'react';
import { Ban, CheckCircle2, Flag, RefreshCw } from 'lucide-react';
import type { AdReportDTO } from '@anunciaedge/shared';
import { api } from '../lib/api.js';

const reasonLabels: Record<AdReportDTO['reason'], string> = {
  fraud: 'Posible estafa',
  inappropriate: 'Contenido inapropiado',
  duplicate: 'Duplicado / spam',
  other: 'Otro motivo',
};

const statusLabels: Record<AdReportDTO['status'], string> = {
  open: 'Abierto',
  resolved: 'Aviso retirado',
  dismissed: 'Descartado',
};

export function AdminReports({ onResolved }: { onResolved: () => void }) {
  const [filter, setFilter] = useState<'open' | ''>('open');
  const [items, setItems] = useState<AdReportDTO[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setItems(null);
    setError('');
    api
      .adminReports(filter)
      .then(({ data }) => {
        if (current) setItems(data.items);
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : 'No se pudieron cargar los reportes.');
      });
    return () => {
      current = false;
    };
  }, [filter, reload]);

  async function resolve(report: AdReportDTO, action: 'dismiss' | 'reject_ad') {
    setBusyId(report.id);
    setNotice('');
    setError('');
    try {
      await api.adminResolveReport(report.id, { action });
      setNotice(
        action === 'reject_ad'
          ? `Aviso "${report.adTitle}" retirado del catálogo y reporte resuelto.`
          : `Reporte sobre "${report.adTitle}" descartado.`,
      );
      setReload((n) => n + 1);
      onResolved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo resolver el reporte.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-labelledby="admin-reports" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="admin-reports" className="text-xl font-extrabold text-ink">
            Reportes ciudadanos
          </h3>
          <p className="text-xs text-muted">
            Revisa avisos denunciados por usuarios en D1 y retíralos o descarta el reporte.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-subtle p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setFilter('open')}
              className={`rounded-lg px-3 py-1.5 ${filter === 'open' ? 'bg-surface text-ink shadow-2xs' : 'text-muted'}`}
            >
              Pendientes
            </button>
            <button
              type="button"
              onClick={() => setFilter('')}
              className={`rounded-lg px-3 py-1.5 ${filter === '' ? 'bg-surface text-ink shadow-2xs' : 'text-muted'}`}
            >
              Todos
            </button>
          </div>
          <button
            type="button"
            onClick={() => setReload((n) => n + 1)}
            className="pg-secondary min-h-9 px-3 text-xs"
          >
            <RefreshCw className="size-3.5" /> Actualizar
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-xl bg-success-soft px-3.5 py-2.5 text-xs font-bold text-success-ink">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
      {!items && !error && <p role="status" className="text-sm text-muted">Cargando reportes…</p>}

      {items && items.length === 0 && (
        <div className="pg-surface flex items-center gap-3 p-5 text-sm text-muted">
          <Flag aria-hidden="true" className="size-5 text-accent-ink" />
          No hay reportes {filter === 'open' ? 'pendientes' : 'registrados'} en este momento.
        </div>
      )}

      {items && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((rep) => (
            <li key={rep.id} className="pg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-bold text-danger-ink">
                    {reasonLabels[rep.reason]}
                  </span>
                  <h4 className="mt-1.5 text-base font-extrabold text-ink">{rep.adTitle}</h4>
                  <p className="text-xs text-muted">
                    {rep.adDistrict} · Reportado por {rep.reporterName} ({rep.reporterEmail})
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                    rep.status === 'open'
                      ? 'bg-accent-soft text-accent-ink'
                      : rep.status === 'resolved'
                        ? 'bg-danger-soft text-danger-ink'
                        : 'bg-subtle text-muted'
                  }`}
                >
                  {statusLabels[rep.status]}
                </span>
              </div>

              {rep.details && (
                <p className="mt-2 rounded-xl bg-canvas p-3 text-xs text-ink">{rep.details}</p>
              )}

              {rep.resolutionNote && (
                <p className="mt-2 text-xs text-muted">Resolución: {rep.resolutionNote}</p>
              )}

              {rep.status === 'open' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === rep.id}
                    onClick={() => void resolve(rep, 'reject_ad')}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-danger-soft px-3.5 text-xs font-bold text-danger-ink transition hover:opacity-90 disabled:opacity-50"
                  >
                    <Ban aria-hidden="true" className="size-3.5" /> Retirar aviso
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rep.id}
                    onClick={() => void resolve(rep, 'dismiss')}
                    className="pg-secondary min-h-10 px-3.5 text-xs"
                  >
                    <CheckCircle2 aria-hidden="true" className="size-3.5 text-success-ink" /> Descartar reporte
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
