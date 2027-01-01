import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { History, Loader2, Play, RotateCcw, Search, X } from 'lucide-react';
import { api } from '../api';
import type { GlobalSearchItem, SavedArticle } from '../../../shared/types';
import { parseNotes, savedDate } from '../lib/savedNotes';
import { SECTION_META } from '../lib/sections';
import { matchExcerpt, splitMatches } from '../lib/textMatch';
import { useDialog } from '../lib/useDialog';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenItem: (item: GlobalSearchItem) => void;
  onOpenSaved: (article: SavedArticle) => void;
}

interface Results {
  query: string;
  items: GlobalSearchItem[];
  saved: SavedArticle[];
}

const MIN_CHARS = 2;
const SEARCH_DELAY_MS = 220;
const RECENT_KEY = 'radar-editorial-busquedas';
const MAX_RECENT = 5;

export function GlobalSearchModal({ open, ...props }: GlobalSearchModalProps) {
  return open ? <SearchDialog {...props} /> : null;
}

function loadRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((q): q is string => typeof q === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function storeRecent(recent: string[]): void {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Sin almacenamiento no hay búsquedas recientes; lo demás funciona igual.
  }
}

/** Fecha de una edición ("2026-12-31"), sin pasar por UTC para no correr un día. */
function editionDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return dateKey;
  return new Date(year, month - 1, day).toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function itemExcerpt(item: GlobalSearchItem, query: string): string | null {
  const sources = [
    item.summarySimpleEs,
    item.rawSnippet,
    item.titleEs ? item.title : null,
    item.tags.length > 0 ? `Temas: ${item.tags.join(', ')}` : null,
  ];
  for (const text of sources) {
    const excerpt = text ? matchExcerpt(text, query) : null;
    if (excerpt) return excerpt;
  }
  return null;
}

function savedExcerpt(article: SavedArticle, query: string): { text: string; isQuote: boolean } | null {
  const { text, quotes } = parseNotes(article.notes);
  for (const quote of quotes) {
    const excerpt = matchExcerpt(quote, query);
    if (excerpt) return { text: `“${excerpt}”`, isQuote: true };
  }
  const excerpt = matchExcerpt(text, query) ?? matchExcerpt(article.summarySimpleEs, query);
  return excerpt ? { text: excerpt, isQuote: false } : null;
}

function Marked({ text, query }: { text: string; query: string }) {
  return splitMatches(text, query).map((segment, idx) =>
    segment.hit ? (
      <mark key={idx} className="search-hit">
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  );
}

/** Alto realmente visible: en el celular el teclado tapa parte de la pantalla sin achicar la página. */
function useVisibleArea() {
  const [area, setArea] = useState({ height: window.innerHeight, top: 0 });
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setArea({ height: viewport.height, top: viewport.offsetTop });
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return area;
}

function SearchDialog({ onClose, onOpenItem, onOpenSaved }: Omit<GlobalSearchModalProps, 'open'>) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [recent, setRecent] = useState(loadRecent);
  const [active, setActive] = useState(-1);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const area = useVisibleArea();
  // En pantallas táctiles no se preselecciona nada: la tecla "Buscar" abriría una noticia sin querer.
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  useDialog(dialogRef);
  useLayoutEffect(() => inputRef.current?.focus(), []);

  const clean = query.trim();
  const ready = clean.length >= MIN_CHARS;

  useEffect(() => {
    setError(null);
    if (!ready) {
      setLoading(false);
      setResults(null);
      return;
    }
    let stale = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const { items, saved } = await api.searchGlobal(clean);
        if (stale) return;
        setResults({ query: clean, items, saved });
        setActive(touch || items.length + saved.length === 0 ? -1 : 0);
        listRef.current?.scrollTo({ top: 0 });
      } catch (err) {
        if (stale) return;
        setResults(null);
        setError(
          err instanceof TypeError
            ? 'No hay conexión con Radar. Revisa que tu computador esté encendido y en la misma red Wi-Fi.'
            : err instanceof Error
              ? err.message
              : 'Algo falló al buscar.',
        );
      }
      setLoading(false);
    }, SEARCH_DELAY_MS);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [clean, ready, attempt, touch]);

  const rememberQuery = (value: string) => {
    const next = [value, ...recent.filter((q) => q.toLowerCase() !== value.toLowerCase())].slice(0, MAX_RECENT);
    setRecent(next);
    storeRecent(next);
  };

  const items = results?.items ?? [];
  const saved = results?.saved ?? [];
  const total = items.length + saved.length;
  // Mientras llega la búsqueda nueva se ven los resultados anteriores, atenuados y sin Enter.
  const isCurrent = results !== null && results.query === clean;

  const openAt = (index: number) => {
    if (!results) return;
    rememberQuery(results.query);
    if (index < items.length) onOpenItem(items[index]);
    else onOpenSaved(saved[index - items.length]);
    onClose();
  };

  const moveTo = (index: number) => {
    setActive(index);
    listRef.current?.querySelector(`#search-option-${index}`)?.scrollIntoView({ block: 'nearest' });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (total === 0) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      moveTo(active === -1 ? (step === 1 ? 0 : total - 1) : (active + step + total) % total);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isCurrent && active >= 0) openAt(active);
      else if (touch) inputRef.current?.blur();
    }
  };

  const searchFor = (value: string) => {
    setQuery(value);
    inputRef.current?.focus();
  };

  const words = [...new Set(clean.split(/\s+/).filter((word) => word.length >= 3))];

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 flex items-start justify-center bg-black/50 sm:inset-0 sm:px-4 sm:pt-20"
      style={touch ? { height: area.height, transform: `translateY(${area.top}px)` } : { height: '100%' }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Buscar en todo tu diario"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in flex h-full w-full max-w-2xl flex-col overflow-hidden bg-[var(--paper-elevated)] shadow-2xl sm:h-auto sm:max-h-[78%] sm:rounded-2xl"
      >
        <div className="flex shrink-0 items-center border-b border-[var(--line)] pt-[env(safe-area-inset-top)] pr-1 pl-4">
          {loading ? (
            <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin text-[var(--accent)]" />
          ) : (
            <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-[var(--ink-soft)]" />
          )}
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            role="combobox"
            aria-expanded={total > 0}
            aria-controls="search-results"
            aria-activedescendant={active >= 0 ? `search-option-${active}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Buscar en tu diario"
            aria-label="Buscar en tus ediciones y guardadas"
            className="search-input h-14 min-w-0 flex-1 bg-transparent px-3 text-lg text-[var(--ink)] placeholder:text-[var(--ink-soft)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => searchFor('')}
              className="reader-action text-[var(--ink-soft)] hover:text-[var(--ink)]"
            >
              Borrar
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Cerrar buscador" className="reader-action">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          ref={listRef}
          // Al deslizar los resultados se esconde el teclado para ver más.
          onTouchMove={() => inputRef.current?.blur()}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-3"
        >
          <p role="status" className="sr-only">
            {isCurrent && (total === 1 ? '1 resultado' : `${total} resultados`)}
          </p>

          {!ready && (
            <div className="px-2 py-5">
              <p className="text-[15px] leading-relaxed text-[var(--ink-soft)]">
                Busca en todas tus ediciones, tus noticias guardadas y tus notas. Da lo mismo si escribes con o sin
                tildes.
              </p>
              {recent.length > 0 && (
                <section className="mt-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[13px] font-semibold text-[var(--ink-soft)]">Búsquedas recientes</h2>
                    <button
                      type="button"
                      onClick={() => {
                        setRecent([]);
                        storeRecent([]);
                        inputRef.current?.focus();
                      }}
                      className="reader-action -mr-2 text-[var(--ink-soft)] hover:text-[var(--ink)]"
                    >
                      Olvidarlas
                    </button>
                  </div>
                  <ul className="-mx-2">
                    {recent.map((value) => (
                      <li key={value}>
                        <button
                          type="button"
                          onClick={() => searchFor(value)}
                          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-[15px] text-[var(--ink)] hover:bg-[var(--paper-muted)]"
                        >
                          <History aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--ink-soft)]" />
                          <span className="truncate">{value}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="px-2 py-6">
              <p className="font-editorial text-2xl text-[var(--ink)]">No pudimos buscar</p>
              <p className="mt-1 text-[15px] leading-relaxed text-[var(--ink-soft)]">{error}</p>
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="reader-action mt-2 -ml-2.5 text-[var(--accent)]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reintentar</span>
              </button>
            </div>
          )}

          {isCurrent && total === 0 && (
            <div className="px-2 py-6">
              <p className="font-editorial text-2xl break-words text-[var(--ink)]">Nada con “{clean}”</p>
              <p className="mt-1 text-[15px] leading-relaxed text-[var(--ink-soft)]">
                {words.length > 1
                  ? 'Ninguna noticia tiene todas esas palabras juntas. Prueba con una sola:'
                  : 'Revisa cómo está escrito o prueba con una palabra más corta. Solo buscamos en las noticias que ya están en tu diario.'}
              </p>
              {words.length > 1 && (
                <div className="mt-1 -ml-2.5 flex flex-wrap">
                  {words.map((word) => (
                    <button
                      key={word}
                      type="button"
                      onClick={() => searchFor(word)}
                      className="reader-action text-[var(--accent)]"
                    >
                      {word}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {results && total > 0 && (
            <div
              id="search-results"
              role="listbox"
              aria-label="Resultados"
              className={`transition-opacity ${isCurrent ? '' : 'opacity-50'}`}
            >
              {items.length > 0 && (
                <ResultGroup label="En tus ediciones" count={items.length}>
                  {items.map((item, index) => {
                    const excerpt = itemExcerpt(item, results.query);
                    return (
                      <ResultOption
                        key={item.id}
                        index={index}
                        active={active === index}
                        onHover={setActive}
                        onOpen={openAt}
                        details={`${SECTION_META[item.section]?.shortLabel ?? 'Actualidad'} · ${editionDate(item.editionDateKey)}${item.sources[0] ? ` · ${item.sources[0].label}` : ''}`}
                        isVideo={item.mediaType === 'video'}
                        title={<Marked text={item.titleEs || item.title} query={results.query} />}
                      >
                        {excerpt && <Marked text={excerpt} query={results.query} />}
                      </ResultOption>
                    );
                  })}
                </ResultGroup>
              )}
              {saved.length > 0 && (
                <ResultGroup label="En tus guardadas y notas" count={saved.length}>
                  {saved.map((article, idx) => {
                    const index = items.length + idx;
                    const excerpt = savedExcerpt(article, results.query);
                    return (
                      <ResultOption
                        key={article.id}
                        index={index}
                        active={active === index}
                        onHover={setActive}
                        onOpen={openAt}
                        details={`${SECTION_META[article.section]?.shortLabel ?? 'Actualidad'} · Guardada el ${savedDate(article.createdAt)}`}
                        title={<Marked text={article.title} query={results.query} />}
                        isQuote={excerpt?.isQuote}
                      >
                        {excerpt && <Marked text={excerpt.text} query={results.query} />}
                      </ResultOption>
                    );
                  })}
                </ResultGroup>
              )}
            </div>
          )}
        </div>

        {total > 0 && (
          <p
            aria-hidden="true"
            className="hidden shrink-0 border-t border-[var(--line)] px-5 py-2 text-xs text-[var(--ink-soft)] sm:block"
          >
            ↑ ↓ para moverte · Enter para abrir · Esc para cerrar
          </p>
        )}
      </div>
    </div>
  );
}

function ResultGroup({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="pt-4">
      <p aria-hidden="true" className="px-2 pb-1 text-[13px] font-semibold text-[var(--ink-soft)]">
        {label} <span className="font-normal tabular-nums">{count.toLocaleString('es-CL')}</span>
      </p>
      {children}
    </div>
  );
}

interface ResultOptionProps {
  index: number;
  active: boolean;
  onHover: (index: number) => void;
  onOpen: (index: number) => void;
  details: string;
  title: ReactNode;
  isVideo?: boolean;
  isQuote?: boolean;
  children?: ReactNode;
}

function ResultOption({
  index,
  active,
  onHover,
  onOpen,
  details,
  title,
  isVideo,
  isQuote,
  children,
}: ResultOptionProps) {
  return (
    <button
      type="button"
      role="option"
      id={`search-option-${index}`}
      aria-selected={active}
      // El foco se queda en el buscador; con Tab se llega a los demás controles.
      tabIndex={-1}
      onMouseMove={() => onHover(index)}
      onClick={() => onOpen(index)}
      className={`block w-full rounded-lg px-2 py-2.5 text-left ${active ? 'bg-[var(--paper-muted)]' : ''}`}
    >
      <span className="flex items-center gap-1.5 text-[13px] text-[var(--ink-soft)]">
        {isVideo && <Play aria-label="Video" className="h-3 w-3 shrink-0 fill-current" />}
        <span className="truncate">{details}</span>
      </span>
      <span className="font-editorial mt-0.5 block text-[1.35rem] leading-tight text-[var(--ink)]">{title}</span>
      {children && (
        <span
          className={`mt-1 line-clamp-2 text-sm leading-relaxed text-[var(--ink-soft)] ${isQuote ? 'italic' : ''}`}
        >
          {children}
        </span>
      )}
    </button>
  );
}
