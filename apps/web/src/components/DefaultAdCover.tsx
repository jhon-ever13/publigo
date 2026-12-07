import {
  AlertTriangle,
  Briefcase,
  Calendar,
  Camera,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  MapPin,
  Megaphone,
  Store,
  Tag,
  Truck,
  Utensils,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { AdType } from '@anunciaedge/shared';

interface CategoryVisual {
  gradient: string;
  accentRing: string;
  icon: LucideIcon;
  shortLabel: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  'Eventos y actividades': {
    gradient: 'from-violet-600 via-purple-600 to-fuchsia-600',
    accentRing: 'bg-fuchsia-300/20',
    icon: Calendar,
    shortLabel: 'Eventos',
  },
  'Empleos y convocatorias': {
    gradient: 'from-emerald-600 via-teal-600 to-cyan-700',
    accentRing: 'bg-emerald-300/20',
    icon: Briefcase,
    shortLabel: 'Empleos',
  },
  'Alquileres e inmuebles': {
    gradient: 'from-indigo-600 via-blue-600 to-sky-600',
    accentRing: 'bg-sky-300/20',
    icon: Home,
    shortLabel: 'Alquileres',
  },
  'Vivienda y Cuartos': {
    gradient: 'from-blue-600 via-indigo-600 to-violet-700',
    accentRing: 'bg-indigo-300/20',
    icon: Home,
    shortLabel: 'Vivienda',
  },
  'Servicios profesionales y técnicos': {
    gradient: 'from-slate-700 via-blue-700 to-cyan-700',
    accentRing: 'bg-cyan-300/20',
    icon: Wrench,
    shortLabel: 'Servicios',
  },
  'Servicios Técnicos': {
    gradient: 'from-slate-700 via-cyan-700 to-teal-700',
    accentRing: 'bg-teal-300/20',
    icon: Wrench,
    shortLabel: 'Técnicos',
  },
  'Promociones y descuentos': {
    gradient: 'from-amber-500 via-orange-500 to-rose-500',
    accentRing: 'bg-yellow-200/25',
    icon: Tag,
    shortLabel: 'Promociones',
  },
  'Avisos urgentes': {
    gradient: 'from-rose-600 via-red-600 to-orange-600',
    accentRing: 'bg-rose-200/25',
    icon: AlertTriangle,
    shortLabel: 'Urgente',
  },
  'Comunicados y anuncios generales': {
    gradient: 'from-amber-600 via-orange-600 to-amber-700',
    accentRing: 'bg-amber-200/20',
    icon: Megaphone,
    shortLabel: 'Comunicado',
  },
  'Tecnología y Reparaciones': {
    gradient: 'from-sky-600 via-cyan-600 to-blue-700',
    accentRing: 'bg-cyan-200/25',
    icon: Laptop,
    shortLabel: 'Tecnología',
  },
  'Gastronomía y Delivery': {
    gradient: 'from-orange-500 via-amber-500 to-red-500',
    accentRing: 'bg-amber-200/25',
    icon: Utensils,
    shortLabel: 'Gastronomía',
  },
  'Educación y Clases': {
    gradient: 'from-blue-700 via-indigo-600 to-purple-600',
    accentRing: 'bg-blue-200/25',
    icon: GraduationCap,
    shortLabel: 'Educación',
  },
  'Comercio y Tiendas': {
    gradient: 'from-amber-500 via-orange-600 to-yellow-600',
    accentRing: 'bg-amber-200/25',
    icon: Store,
    shortLabel: 'Comercio',
  },
  'Transporte y Mudanzas': {
    gradient: 'from-slate-700 via-zinc-700 to-amber-700',
    accentRing: 'bg-amber-200/20',
    icon: Truck,
    shortLabel: 'Transporte',
  },
  'Salud y Bienestar': {
    gradient: 'from-teal-600 via-emerald-600 to-green-600',
    accentRing: 'bg-emerald-200/25',
    icon: HeartPulse,
    shortLabel: 'Salud',
  },
  'Eventos y Fotografía': {
    gradient: 'from-fuchsia-600 via-purple-600 to-indigo-600',
    accentRing: 'bg-fuchsia-200/25',
    icon: Camera,
    shortLabel: 'Fotografía',
  },
};

const FALLBACK_OFFER: CategoryVisual = {
  gradient: 'from-amber-500 via-orange-500 to-amber-600',
  accentRing: 'bg-amber-200/25',
  icon: Tag,
  shortLabel: 'Oferta',
};

const FALLBACK_NEED: CategoryVisual = {
  gradient: 'from-emerald-600 via-teal-600 to-sky-700',
  accentRing: 'bg-emerald-200/25',
  icon: Megaphone,
  shortLabel: 'Aviso',
};

interface DefaultAdCoverProps {
  type: AdType;
  category?: string;
  district?: string;
  variant?: 'card' | 'thumb';
  className?: string;
}

export function DefaultAdCover({
  type,
  category,
  district,
  variant = 'card',
  className = '',
}: DefaultAdCoverProps) {
  const visual =
    (category && CATEGORY_VISUALS[category]) ||
    (type === 'offer' ? FALLBACK_OFFER : FALLBACK_NEED);
  const Icon = visual.icon;

  if (variant === 'thumb') {
    return (
      <span
        aria-hidden="true"
        className={`relative grid shrink-0 place-items-center overflow-hidden bg-gradient-to-br ${visual.gradient} text-white shadow-xs ${className}`}
      >
        <span className={`pointer-events-none absolute -right-3 -top-3 size-10 rounded-full blur-md ${visual.accentRing}`} />
        <Icon className="relative size-6 drop-shadow-xs" />
      </span>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative flex aspect-video w-full flex-col justify-between overflow-hidden bg-gradient-to-br ${visual.gradient} p-3.5 text-white select-none ${className}`}
    >
      {/* Brillos decorativos */}
      <span className={`pointer-events-none absolute -right-10 -top-10 size-36 rounded-full blur-2xl ${visual.accentRing}`} />
      <span className="pointer-events-none absolute -bottom-12 -left-10 size-36 rounded-full bg-black/20 blur-2xl" />

      {/* Encabezado sutil */}
      <div className="relative flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white/95 backdrop-blur-xs">
          {type === 'offer' ? 'OFERTA' : 'AVISO'} · {visual.shortLabel}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold text-white/90 backdrop-blur-xs">
          <img src="/logo.png" alt="" className="size-3.5 object-contain" />
          PubliGo
        </span>
      </div>

      {/* Ícono central */}
      <div className="relative flex flex-1 items-center justify-center py-1">
        <div className="grid size-14 place-items-center rounded-2xl border border-white/25 bg-white/15 shadow-md backdrop-blur-xs transition-transform duration-300 group-hover:scale-105">
          <Icon className="size-7 text-white drop-shadow-xs" />
        </div>
      </div>

      {/* Pie con categoría y distrito */}
      <div className="relative flex items-center justify-between gap-2 text-[11px] font-semibold text-white/90">
        <span className="truncate">{category || (type === 'offer' ? 'Oferta local' : 'Aviso local')}</span>
        {district && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/20 px-2 py-0.5 text-[10px] backdrop-blur-xs">
            <MapPin className="size-3" /> {district}
          </span>
        )}
      </div>
    </div>
  );
}
