import { useId } from 'react';

interface PhoneFieldProps {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}

export function PhoneField({ value, onChange, required = false }: PhoneFieldProps) {
  const id = useId();

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
        Celular de contacto{required && <span className="ml-1 text-xs font-normal text-quiet">(obligatorio)</span>}
      </label>
      <div className="flex overflow-hidden rounded-xl border border-line-strong bg-surface focus-within:border-amber-600 focus-within:ring-2 focus-within:ring-amber-200">
        <span className="grid place-items-center border-r border-line bg-subtle px-3 text-sm font-semibold text-muted">+51</span>
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          pattern="9[0-9]{8}"
          maxLength={9}
          required={required}
          aria-describedby={`${id}-hint`}
          className="min-h-11 min-w-0 flex-1 px-3 text-base text-ink outline-none"
        />
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted">Escribe 9 dígitos, empezando por 9.</p>
    </div>
  );
}
