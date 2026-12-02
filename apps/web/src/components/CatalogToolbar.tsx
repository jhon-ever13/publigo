import { useRef, useState, type FormEvent } from 'react';
import { Bookmark, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { AD_CATEGORIES, AYACUCHO_DISTRICTS, type AdType } from '@anunciaedge/shared';
import { emptyCatalogFilters, type CatalogFilters } from '../lib/marketplace.js';

type CatalogView = AdType | '';

const searchExamples = {
  '': 'Ej. alquiler, reparación de laptops…',
  offer: 'Ej. clases de inglés, delivery…',
  need: 'Ej. busco cuarto, necesito un técnico…',
};
const viewTitles = { '': 'Avisos en Ayacucho', offer: 'Ofertas en Ayacucho', need: 'Solicitudes en Ayacucho' };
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
    <section aria-labelledby="catalog-title" className="mx-auto max-w-6xl space-y-4 px-4 pt-6 sm:px-6 sm:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="catalog-title" className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{viewTitles[view]}</h2>
        <button type="button" onClick={onSaveSearch} className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-muted hover:bg-subtle ${focusRing}`}>
          <Bookmark aria-hidden="true" className="size-4" /> Guardar búsqueda
        </button>
      </div>
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <form role="search" onSubmit={onSearch} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line-strong bg-surface px-2 focus-within:border-accent-ink">
            <Search aria-hidden="true" className="ml-2 size-5 shrink-0 text-quiet" />
            <input
              ref={queryInput}
              type="search"
              aria-label="Buscar avisos"
              maxLength={semanticMode ? 300 : 120}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={semanticMode ? 'Ej. ¿Quién arregla laptops a domicilio?' : searchExamples[view]}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Borrar búsqueda"
                onClick={() => {
                  onQueryChange('');
                  queryInput.current?.focus();
                }}
                className={`grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-subtle ${focusRing}`}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
            <button type="submit" className="min-h-9 shrink-0 rounded-md bg-strong px-3 text-sm font-semibold text-on-strong hover:bg-strong/85">
              Buscar
            </button>
          </form>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={semanticMode}
              onClick={onSemanticChange}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors ${focusRing} ${semanticMode ? 'border-match-line bg-match-soft text-match-ink' : 'border-line bg-surface text-muted hover:bg-subtle'}`}
            >
              <Sparkles aria-hidden="true" className="size-4 shrink-0" /> Buscar con IA
            </button>
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="catalog-filters"
              onClick={() => setFiltersOpen((open) => !open)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors ${focusRing} ${filtersOpen || filterCount ? 'border-accent-line bg-accent-soft text-accent-ink' : 'border-line bg-surface text-muted hover:bg-subtle'}`}
            >
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" /> Filtros
              {filterCount > 0 && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-xs">{filterCount}</span>}
            </button>
          </div>
        </div>

        <div id="catalog-filters" hidden={!filtersOpen}>
          <div className="grid gap-3 rounded-lg border border-line bg-surface p-3 sm:grid-cols-2 sm:p-4">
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
              <input type="checkbox" checked={filters.featured} onChange={(event) => onFiltersChange({ ...filters, featured: event.target.checked })} className="size-4 accent-amber-700" />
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
              <button type="submit" className="col-span-2 min-h-11 w-fit rounded-lg border border-line px-3 text-sm font-semibold text-ink hover:bg-subtle">Aplicar precio</button>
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
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full bg-subtle px-3 text-xs font-semibold text-ink hover:bg-raised ${focusRing}`}
              >
                {filters[key]} <X aria-hidden="true" className="size-3.5" />
              </button>
            ))}
            {filters.featured && (
              <button type="button" aria-label="Quitar filtro de destacados" onClick={() => onFiltersChange({ ...filters, featured: false })} className={`inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-xs font-semibold text-accent-ink ${focusRing}`}>
                Destacados <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
            {priceFilter && (
              <button type="button" onClick={() => { setPriceError(''); onFiltersChange({ ...filters, minPrice: undefined, maxPrice: undefined }); }} className={`inline-flex min-h-10 items-center gap-1.5 rounded-full bg-subtle px-3 text-xs font-semibold text-muted ${focusRing}`}>
                Quitar rango de precio <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
            <button type="button" onClick={() => { setPriceError(''); onFiltersChange(emptyCatalogFilters); }} className={`min-h-10 rounded-lg px-2 text-xs font-bold text-muted underline ${focusRing}`}>Limpiar filtros</button>
          </div>
        )}
      </div>
    </section>
  );
}
