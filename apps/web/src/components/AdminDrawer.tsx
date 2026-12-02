import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, X, XCircle } from 'lucide-react';
import type { ModerationLogDTO } from '@anunciaedge/shared';
import { api } from '../lib/api.js';

interface AdminDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function AdminDrawer({ open, onClose }: AdminDrawerProps) {
  const [logs, setLogs] = useState<ModerationLogDTO[]>([]);
  const [overview, setOverview] = useState<{
    usersTotal: number;
    paidCampaignsTotal: number;
    pendingEscalations: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setError(null);
    try {
      const [ov, mod] = await Promise.all([api.adminOverview(), api.adminModerationLogs()]);
      setOverview(ov.data);
      setLogs(mod.data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Acceso restringido por Cloudflare Zero Trust');
    }
  }

  useEffect(() => {
    if (open) {
      void loadData();
    }
  }, [open]);

  if (!open) return null;

  async function handleReview(adId: string, decision: 'approve' | 'reject') {
    await api.adminReview(adId, decision);
    await loadData();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60">
      <div className="flex h-full w-full max-w-lg flex-col bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-600" />
            <h2 className="text-lg font-bold text-slate-900">Consola Moderación (Zero Trust)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {overview && (
          <div className="mb-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xl font-extrabold text-slate-900">{overview.usersTotal}</p>
              <p className="text-[11px] text-slate-500">Usuarios D1</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xl font-extrabold text-slate-900">{overview.paidCampaignsTotal}</p>
              <p className="text-[11px] text-slate-500">Campañas pagadas</p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <p className="text-xl font-extrabold text-amber-800">{overview.pendingEscalations}</p>
              <p className="text-[11px] text-amber-700">Escalados IA</p>
            </div>
          </div>
        )}

        <div className="flex-1 space-y-3 overflow-y-auto">
          {logs.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
              No hay registros de moderación todavía.
            </p>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="rounded-xl border border-slate-200 p-3.5 text-xs">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-bold text-slate-900">{log.adTitle ?? log.adId}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-bold ${
                      log.verdict === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {log.verdict.toUpperCase()}
                  </span>
                </div>
                <p className="mb-2 text-slate-600">{log.reason}</p>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    Confianza IA: {Math.round(log.aiConfidence * 100)}%
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleReview(log.adId, 'approve')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Aprobar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(log.adId, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Rechazar
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
