import { Search } from 'lucide-react';

export type MediaFilter = 'todo' | 'article' | 'video';

export interface FrontFilters {
  query: string;
  media: MediaFilter;
  onlyCurated: boolean;
}

export const NO_FILTERS: FrontFilters = { query: '', media: 'todo', onlyCurated: false };

export function hasActiveFilters(filters: FrontFilters): boolean {
  return Boolean(filters.query.trim()) || filters.media !== 'todo' || filters.onlyCurated;
}

interface FilterPanelProps {
  filters: FrontFilters;
  onChange: (filters: FrontFilters) => void;
  hideRead: boolean;
  onHideReadChange: (hide: boolean) => void;
  showMedia: boolean;
  showCurated: boolean;
}

export function FilterPanel({
  filters,
  onChange,
  hideRead,
  onHideReadChange,
  showMedia,
  showCurated,
}: FilterPanelProps) {
  const checkboxClass = 'flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[var(--ink)]';
  return (
    <div
      id="filtros"
      role="search"
      aria-label="Filtrar esta edición"
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-[var(--line)] py-3"
    >
      <div className="relative w-full sm:w-72">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-soft)]"
          aria-hidden="true"
        />
        <input
          type="search"
          // En el celular abriría el teclado encima de los demás filtros.
          autoFocus={window.matchMedia('(pointer: fine)').matches}
          value={filters.query}
          onChange={(e) => onChange({ ...filters, query: e.target.value })}
          placeholder="Tema, medio o empresa"
          aria-label="Buscar en esta edición"
          className="h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] pr-3 pl-9 text-base text-[var(--ink)] placeholder:text-[var(--ink-soft)] sm:text-sm"
        />
      </div>

      {showMedia && (
        <div role="group" aria-label="Tipo de contenido" className="flex gap-5">
          {(
            [
              { id: 'todo', label: 'Todo' },
              { id: 'article', label: 'Artículos' },
              { id: 'video', label: 'Videos' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={filters.media === opt.id}
              onClick={() => onChange({ ...filters, media: opt.id })}
              className={`min-h-11 text-sm underline-offset-[6px] ${
                filters.media === opt.id
                  ? 'font-semibold text-[var(--ink)] underline decoration-[var(--accent)] decoration-2'
                  : 'font-medium text-[var(--ink-soft)] hover:text-[var(--ink)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {showCurated && (
        <label className={checkboxClass}>
          <input
            type="checkbox"
            checked={filters.onlyCurated}
            onChange={(e) => onChange({ ...filters, onlyCurated: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          Solo con resumen
        </label>
      )}
      <label className={checkboxClass} title="Las que leas ahora se ocultan al cambiar de sección">
        <input
          type="checkbox"
          checked={hideRead}
          onChange={(e) => onHideReadChange(e.target.checked)}
          className="h-4 w-4 accent-[var(--accent)]"
        />
        Ocultar leídas
      </label>
    </div>
  );
}
