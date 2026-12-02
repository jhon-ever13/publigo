import { useState } from 'react';
import { ArrowLeft, Wallet, Zap } from 'lucide-react';

const amounts = [10, 25, 50, 100];
const methods = [
  { label: 'Yape', initial: 'Y', style: 'bg-violet-100 text-violet-800' },
  { label: 'Plin', initial: 'P', style: 'bg-teal-100 text-teal-800' },
];
const soles = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN', currencyDisplay: 'narrowSymbol' });
const selectionClass = 'flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 p-3 text-sm font-semibold has-checked:border-amber-600 has-checked:bg-amber-50 sm:p-4';

export function BoostPage({ onBack }: { onBack: () => void }) {
  const [amount, setAmount] = useState('25');
  const [customAmount, setCustomAmount] = useState('');
  const [method, setMethod] = useState('Yape');
  const total = Number(amount === 'custom' ? customAmount : amount);
  const hasAmount = Number.isFinite(total) && total >= 5 && total <= 1000;

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pt-8">
      <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-950">
        <ArrowLeft aria-hidden="true" className="size-4" /> Volver a Mi cuenta
      </button>

      <section className="flex flex-wrap items-end justify-between gap-5 rounded-3xl bg-[#132745] bg-[radial-gradient(ellipse_at_top_right,#39577d,transparent_65%)] p-5 text-white shadow-sm sm:p-8">
        <div>
          <Zap aria-hidden="true" className="mb-3 size-9 rounded-xl bg-amber-200 p-2 text-slate-950" />
          <h2 className="text-3xl font-extrabold tracking-tight">Recargar PubliGo Boost</h2>
          <p className="mt-2 text-sm text-slate-200">Elige un monto para destacar tus avisos en Ayacucho.</p>
        </div>
        <dl className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3">
          <dt className="text-xs font-semibold text-slate-200">Saldo disponible</dt>
          <dd className="mt-1 text-sm font-bold">Sin datos</dd>
        </dl>
      </section>

      <div className="mt-5 grid items-start gap-5 md:grid-cols-[1fr_19rem]">
        <div className="space-y-5">
          <fieldset className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="boost-amount-title">
            <h3 id="boost-amount-title" className="mb-3 text-lg font-extrabold text-slate-950">Monto a recargar</h3>
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              {amounts.map((option) => (
                <label key={option} className={selectionClass}>
                  <input type="radio" name="boost-amount" checked={amount === String(option)} onChange={() => setAmount(String(option))} className="accent-amber-700" />
                  {soles.format(option)}
                </label>
              ))}
              <label className={`${selectionClass} col-span-2`}>
                <input type="radio" name="boost-amount" checked={amount === 'custom'} onChange={() => setAmount('custom')} className="accent-amber-700" />
                Otro monto
              </label>
            </div>
            {amount === 'custom' && (
              <label className="mt-3 block text-sm font-semibold text-slate-800">
                Monto en soles
                <input
                  type="number"
                  inputMode="decimal"
                  min={5}
                  max={1000}
                  step="0.01"
                  value={customAmount}
                  onChange={(event) => setCustomAmount(event.target.value)}
                  aria-describedby="boost-custom-hint"
                  className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3"
                />
                <span id="boost-custom-hint" className="mt-1.5 block text-xs font-normal text-slate-600">Entre S/ 5 y S/ 1000.</span>
              </label>
            )}
          </fieldset>

          <fieldset className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="boost-method-title">
            <h3 id="boost-method-title" className="mb-3 text-lg font-extrabold text-slate-950">Método de pago</h3>
            <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
              {methods.map(({ label, initial, style }) => (
                <label key={label} className={selectionClass}>
                  <span aria-hidden="true" className={`grid size-9 place-items-center rounded-xl ${style}`}>{initial}</span>
                  {label}
                  <input type="radio" name="boost-method" checked={method === label} onChange={() => setMethod(label)} className="ml-auto accent-amber-700" />
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <section aria-labelledby="boost-summary" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h3 id="boost-summary" className="flex items-center gap-2 text-lg font-extrabold text-slate-950">
            <Wallet aria-hidden="true" className="size-5 text-amber-700" /> Resumen de recarga
          </h3>
          <dl aria-live="polite" className="my-4 space-y-3 text-sm">
            <div className="flex justify-between gap-2 text-slate-700">
              <dt>Método</dt><dd className="font-semibold">{method}</dd>
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 pt-3 text-base font-bold text-slate-950">
              <dt>Total de ejemplo</dt><dd>{hasAmount ? soles.format(total) : '—'}</dd>
            </div>
          </dl>
          <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">Vista previa. Los pagos y el saldo de Boost todavía no están habilitados en esta pantalla.</p>
        </section>
      </div>
    </main>
  );
}
