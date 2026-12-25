import { useRef, useState, type FormEvent } from 'react';
import { Bookmark, MapPin, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { AD_CATEGORIES, AYACUCHO_DISTRICTS, type AdType } from '@anunciaedge/shared';
import { emptyCatalogFilters, type CatalogFilters } from '../lib/marketplace.js';

type CatalogView = AdType | '';

const searchExamples = {
  '': 'Ej. alquiler de cuarto, reparación de laptops, mozo…',
  offer: 'Ej. clases de inglés, delivery, promociones…',
  need: 'Ej. busco cuarto, necesito técnico, convocatoria…',
};
const viewTitles = {
  '': 'Explora avisos y ofertas en Ayacucho',
  offer: 'Ofertas y servicios en Ayacucho',
  need: 'Avisos activos en Ayacucho',
};
const viewSubtitles = {
  '': 'Encuentra oportunidades locales por distrito, chatea en privado y publica al instante.',
  offer: 'Promociones, productos y servicios verificados de MYPES y emprendedores locales.',
  need: 'Convocatorias, empleos, alquileres, eventos y avisos publicados en tiempo real.',
};
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink';
const fieldClass = 'pg-field mt-1.5 block';

interface CatalogToolbarProps {
  view: CatalogView;
  query: string;
  onQueryChange: (query: string) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  semanticMode: boolean;
  onSemanticChange: () => void;
  filters: CatalogFilters;
  onFiltersChange: (filters: CatalogFilters) => void;
  onSaveSearch: () => void;
}

export function CatalogToolbar({
  view, query, onQueryChange, onSearch, semanticMode, onSemanticChange, filters, onFiltersChange, onSaveSearch,
}: CatalogToolbarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [priceError, setPriceError] = useState('');
  const queryInput = useRef<HTMLInputElement>(null);
  const priceFilter = filters.minPrice !== undefined || filters.maxPrice !== undefined;
  const filterCount = Number(Boolean(filters.district)) + Number(Boolean(filters.category)) + Number(filters.featured) + Number(priceFilter) + Number(filters.sort !== 'recommended');

  function applyPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const minimum = String(fields.get('minimum') ?? '');
    const maximum = String(fields.get('maximum') ?? '');
    const minPrice = minimum === '' ? undefined : Number(minimum);
    const maxPrice = maximum === '' ? undefined : Number(maximum);
    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
      setPriceError('El precio mínimo debe ser menor o igual al máximo.');
      return;
    }
    setPriceError('');
    onFiltersChange({ ...filters, minPrice, maxPrice });
  }

  return (
    <section aria-labelledby="catalog-title" className="mx-auto max-w-6xl space-y-4 px-4 pt-5 sm:px-6 sm:pt-7">
      <div className="pg-hero-banner p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success-line bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success-ink">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
              Ayacucho · En vivo
            </span>
            <h2 id="catalog-title" className="mt-2.5 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
              {viewTitles[view]}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {viewSubtitles[view]}
            </p>
          </div>
          <button
            type="button"
            onClick={onSaveSearch}
            className={`pg-secondary min-h-10 shrink-0 px-3 text-xs font-bold ${focusRing}`}
          >
            <Bookmark aria-hidden="true" className="size-3.5 text-accent-ink" /> Guardar búsqueda
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <form
              role="search"
              onSubmit={onSearch}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line-strong bg-canvas/90 px-2.5 py-1 shadow-2xs transition focus-within:border-amber-500 focus-within:bg-surface focus-within:ring-2 focus-within:ring-amber-400/25"
            >
              <Search aria-hidden="true" className="ml-1.5 size-5 shrink-0 text-quiet" />
              <input
                ref={queryInput}
                type="search"
                aria-label="Buscar avisos"
                maxLength={semanticMode ? 300 : 120}
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder={semanticMode ? 'Ej. ¿Quién arregla laptops a domicilio?' : searchExamples[view]}
                className="min-h-10 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-quiet sm:text-sm [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Borrar búsqueda"
                  onClick={() => {
                    onQueryChange('');
                    queryInput.current?.focus();
                  }}
                  className={`grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-subtle ${focusRing}`}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
              <button
                type="submit"
                className="min-h-9 shrink-0 rounded-xl bg-strong px-4 text-xs font-bold text-on-strong transition hover:bg-strong/85 active:scale-95"
              >
                Buscar
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={semanticMode}
                onClick={onSemanticChange}
                className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border px-3.5 text-xs font-bold transition-all sm:text-sm ${focusRing} ${
                  semanticMode
                    ? 'border-match-line bg-match-soft text-match-ink shadow-xs'
                    : 'border-line bg-surface text-muted hover:border-line-strong hover:bg-subtle hover:text-ink'
                }`}
              >
                <Sparkles aria-hidden="true" className="size-4 shrink-0" /> Buscar con IA
              </button>
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="catalog-filters"
                onClick={() => setFiltersOpen((open) => !open)}
                className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border px-3.5 text-xs font-bold transition-all sm:text-sm ${focusRing} ${
                  filtersOpen || filterCount
                    ? 'border-accent-line bg-accent-soft text-accent-ink shadow-xs'
                    : 'border-line bg-surface text-muted hover:border-line-strong hover:bg-subtle hover:text-ink'
                }`}
              >
                <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" /> Filtros
                {filterCount > 0 && (
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-amber-400 text-[11px] font-extrabold text-slate-950">
                    {filterCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Acceso rápido por distrito */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              onClick={() => onFiltersChange({ ...filters, district: '' })}
              className={`pg-chip ${!filters.district ? 'pg-chip-active' : ''}`}
            >
              <MapPin aria-hidden="true" className="size-3.5" /> Todo Ayacucho
            </button>
            {AYACUCHO_DISTRICTS.map((district) => {
              const active = filters.district === district;
              return (
                <button
                  key={district}
                  type="button"
                  onClick={() =>
                    onFiltersChange({ ...filters, district: active ? '' : district })
                  }
                  className={`pg-chip ${active ? 'pg-chip-active' : ''}`}
                >
                  {district}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div id="catalog-filters" hidden={!filtersOpen}>
        <div className="pg-surface grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          <label className="min-w-0 text-sm font-semibold text-muted">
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
          <label className="min-w-0 text-sm font-semibold text-muted">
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
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink sm:col-span-2">
            <input type="checkbox" checked={filters.featured} onChange={(event) => onFiltersChange({ ...filters, featured: event.target.checked })} className="size-4 accent-amber-600" />
            Solo destacados
          </label>
          <label className="text-sm font-semibold text-ink sm:col-span-2">Ordenar por
            <select value={filters.sort} onChange={(event) => onFiltersChange({ ...filters, sort: event.target.value as CatalogFilters['sort'] })} className={fieldClass}>
              <option value="recommended">Relevancia</option>
              <option value="recent">Más recientes</option>
              <option value="price-asc">Menor precio primero</option>
              <option value="price-desc">Mayor precio primero</option>
            </select>
          </label>
          <form key={`${filters.minPrice}:${filters.maxPrice}`} onSubmit={applyPrice} className="grid grid-cols-2 gap-2 sm:col-span-2">
            <label className="text-sm font-semibold text-ink">Mínimo (S/)
              <input type="number" name="minimum" min="0" step="0.01" defaultValue={filters.minPrice} className={fieldClass} />
            </label>
            <label className="text-sm font-semibold text-ink">Máximo (S/)
              <input type="number" name="maximum" min="0" step="0.01" defaultValue={filters.maxPrice} className={fieldClass} />
            </label>
            {priceError && <p role="alert" className="col-span-2 text-xs text-danger-ink">{priceError}</p>}
            <button type="submit" className="pg-secondary col-span-2 w-fit px-4 text-xs font-bold">Aplicar precio</button>
          </form>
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
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-ink shadow-2xs hover:bg-subtle ${focusRing}`}
            >
              {filters[key]} <X aria-hidden="true" className="size-3.5" />
            </button>
          ))}
          {filters.featured && (
            <button type="button" aria-label="Quitar filtro de destacados" onClick={() => onFiltersChange({ ...filters, featured: false })} className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-accent-line bg-accent-soft px-3 text-xs font-semibold text-accent-ink ${focusRing}`}>
              Destacados <X aria-hidden="true" className="size-3.5" />
            </button>
          )}
          {priceFilter && (
            <button type="button" onClick={() => { setPriceError(''); onFiltersChange({ ...filters, minPrice: undefined, maxPrice: undefined }); }} className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-muted hover:bg-subtle ${focusRing}`}>
              Quitar rango de precio <X aria-hidden="true" className="size-3.5" />
            </button>
          )}
          <button type="button" onClick={() => { setPriceError(''); onFiltersChange(emptyCatalogFilters); }} className={`min-h-9 rounded-lg px-2 text-xs font-bold text-muted underline hover:text-ink ${focusRing}`}>Limpiar filtros</button>
        </div>
      )}
    </section>
  );
}
