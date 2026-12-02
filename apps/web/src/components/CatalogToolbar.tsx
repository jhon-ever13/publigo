import { useRef, useState, type FormEvent } from 'react';
import { Grid2X2, Package, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { AD_CATEGORIES, AYACUCHO_DISTRICTS, type AdCategory, type AdType, type AyacuchoDistrict } from '@anunciaedge/shared';

export interface CatalogFilters {
  district: AyacuchoDistrict | '';
  category: AdCategory | '';
  featured: boolean;
}

type CatalogView = AdType | '';

const views = [
  { value: '', label: 'Todos', icon: Grid2X2, selected: 'bg-slate-900 text-white' },
  { value: 'offer', label: 'Ofertas', icon: Package, selected: 'bg-amber-200 text-amber-950' },
  { value: 'need', label: 'Solicitudes', icon: Search, selected: 'bg-emerald-100 text-emerald-950' },
] as const;

const searchExamples = {
  '': 'Ej. alquiler, reparación de laptops…',
  offer: 'Ej. clases de inglés, delivery…',
  need: 'Ej. busco cuarto, necesito un técnico…',
};
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700';
const fieldClass = 'pg-field mt-1.5 block';

interface CatalogToolbarProps {
  view: CatalogView;
  onViewChange: (view: CatalogView) => void;
  query: string;
  onQueryChange: (query: string) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  semanticMode: boolean;
  onSemanticChange: () => void;
  filters: CatalogFilters;
  onFiltersChange: (filters: CatalogFilters) => void;
}

export function CatalogToolbar({
  view, onViewChange, query, onQueryChange, onSearch, semanticMode, onSemanticChange, filters, onFiltersChange,
}: CatalogToolbarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const queryInput = useRef<HTMLInputElement>(null);
  const filterCount = Number(Boolean(filters.district)) + Number(Boolean(filters.category)) + Number(filters.featured);

  return (
    <section aria-label="Buscar y explorar avisos" className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-7">
      <div className="pg-hero overflow-hidden rounded-t-3xl px-5 pb-6 pt-6 sm:px-8 sm:pb-8 sm:pt-8">
          <h2 className="max-w-xl text-2xl font-extrabold tracking-tight sm:text-4xl">Encuentra lo que buscas en Ayacucho</h2>
          <p className="mt-2 max-w-lg text-sm text-slate-200 sm:text-base">Explora ofertas locales o encuentra a personas que buscan lo que ofreces.</p>
      </div>
      <div className="pg-surface space-y-3 rounded-t-none border-t-0 p-3 sm:p-5">
        <div role="group" aria-label="Tipo de aviso" className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1.5 sm:gap-1.5">
          {views.map(({ value, label, icon: Icon, selected }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => onViewChange(value)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 text-sm font-bold transition-colors ${focusRing} ${view === value ? selected : 'text-slate-700 hover:bg-white hover:text-slate-950'}`}
            >
              <Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[420px]:block" /> {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <form role="search" onSubmit={onSearch} className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-slate-300 bg-slate-50 p-1.5 focus-within:border-amber-700 focus-within:bg-white">
            <Search aria-hidden="true" className="ml-2 size-5 shrink-0 text-slate-500" />
            <input
              ref={queryInput}
              type="search"
              aria-label="Buscar avisos"
              maxLength={semanticMode ? 300 : 120}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={semanticMode ? 'Ej. ¿Quién arregla laptops a domicilio?' : searchExamples[view]}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-slate-950 outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Borrar búsqueda"
                onClick={() => {
                  onQueryChange('');
                  queryInput.current?.focus();
                }}
                className={`grid size-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 ${focusRing}`}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
            <button type="submit" className="pg-primary shrink-0 px-3 sm:px-5">
              Buscar
            </button>
          </form>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={semanticMode}
              onClick={onSemanticChange}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors ${focusRing} ${semanticMode ? 'border-violet-300 bg-violet-100 text-violet-950' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
            >
              <Sparkles aria-hidden="true" className="size-4 shrink-0" /> Buscar con IA
            </button>
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="catalog-filters"
              onClick={() => setFiltersOpen((open) => !open)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors ${focusRing} ${filtersOpen || filterCount ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
            >
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" /> Filtros
              {filterCount > 0 && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-amber-200 text-xs">{filterCount}</span>}
            </button>
          </div>
        </div>

        <div id="catalog-filters" hidden={!filtersOpen}>
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 sm:p-4">
            <label className="min-w-0 text-sm font-semibold text-slate-700">
              Distrito
              <select
                value={filters.district}
                onChange={(event) => onFiltersChange({ ...filters, district: event.target.value as CatalogFilters['district'] })}
                className={`${fieldClass} ${focusRing}`}
              >
                <option value="">Todos los distritos</option>
                {AYACUCHO_DISTRICTS.map((district) => <option key={district}>{district}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm font-semibold text-slate-700">
              Categoría
              <select
                value={filters.category}
                onChange={(event) => onFiltersChange({ ...filters, category: event.target.value as CatalogFilters['category'] })}
                className={`${fieldClass} ${focusRing}`}
              >
                <option value="">Todas las categorías</option>
                {AD_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-800 sm:col-span-2">
              <input type="checkbox" checked={filters.featured} onChange={(event) => onFiltersChange({ ...filters, featured: event.target.checked })} className="size-4 accent-amber-700" />
              Solo destacados
            </label>
          </div>
        </div>

        {filterCount > 0 && (
          <div role="group" aria-label="Filtros aplicados" className="flex flex-wrap items-center gap-2">
            {(['district', 'category'] as const).map((key) => filters[key] && (
              <button
                key={key}
                type="button"
                aria-label={`Quitar filtro ${filters[key]}`}
                onClick={() => onFiltersChange({ ...filters, [key]: '' })}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200 ${focusRing}`}
              >
                {filters[key]} <X aria-hidden="true" className="size-3.5" />
              </button>
            ))}
            {filters.featured && (
              <button type="button" aria-label="Quitar filtro de destacados" onClick={() => onFiltersChange({ ...filters, featured: false })} className={`inline-flex min-h-10 items-center gap-1.5 rounded-full bg-amber-50 px-3 text-xs font-semibold text-amber-900 ${focusRing}`}>
                Destacados <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
            {filterCount > 1 && (
              <button type="button" onClick={() => onFiltersChange({ district: '', category: '', featured: false })} className={`min-h-10 rounded-lg px-2 text-xs font-bold text-slate-700 underline ${focusRing}`}>
                Limpiar filtros
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
