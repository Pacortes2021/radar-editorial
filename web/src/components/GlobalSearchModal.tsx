import { useEffect, useRef, useState } from 'react';
import { Bookmark, Loader2, Newspaper, Search, X } from 'lucide-react';
import { api } from '../api';
import type { GlobalSearchItem, SavedArticle } from '../../../shared/types';
import { SECTION_META } from '../lib/sections';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenItem: (item: GlobalSearchItem) => void;
  onOpenSaved: () => void;
}

function getSavedExcerpt(article: SavedArticle): string {
  const noteLines = article.notes
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (noteLines.length > 0) {
    const firstQuote = noteLines.find((line) => line.startsWith('> '));
    if (firstQuote) return firstQuote.slice(2).trim();
    return noteLines[0];
  }
  return article.summarySimpleEs;
}

export function GlobalSearchModal({
  open,
  onClose,
  onOpenItem,
  onOpenSaved,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<GlobalSearchItem[]>([]);
  const [saved, setSaved] = useState<SavedArticle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedQuery, setSearchedQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setItems([]);
      setSaved([]);
      setLoading(false);
      setError(null);
      setSearchedQuery('');
      return;
    }

    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const clean = query.trim();
    if (clean.length < 2) {
      requestIdRef.current += 1;
      setItems([]);
      setSaved([]);
      setLoading(false);
      setError(null);
      setSearchedQuery('');
      return;
    }

    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchGlobal(clean);
        if (requestIdRef.current !== reqId) return;
        setItems(res.items);
        setSaved(res.saved);
        setSearchedQuery(clean);
      } catch (err) {
        if (requestIdRef.current !== reqId) return;
        setItems([]);
        setSaved([]);
        setError(err instanceof Error ? err.message : 'No se pudo realizar la búsqueda.');
      } finally {
        if (requestIdRef.current === reqId) {
          setLoading(false);
        }
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;

  const cleanQuery = query.trim();
  const hasMinChars = cleanQuery.length >= 2;
  const hasResults = items.length > 0 || saved.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-3 pt-14 pb-4 backdrop-blur-[2px] sm:px-4 sm:pt-20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscar en todo tu diario"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] shadow-2xl"
      >
        {/* Search input header */}
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-3.5 sm:px-5">
          <Search className="h-4.5 w-4.5 shrink-0 text-[var(--accent)]" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar noticias pasadas, citas o temas..."
            aria-label="Buscar en tus ediciones y guardadas"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-soft)] focus:outline-none sm:text-base"
          />
          {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />}
          <kbd className="hidden rounded-lg border border-[var(--line)] bg-[var(--paper)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-soft)] sm:inline-block">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar buscador"
            className="rounded-xl p-1.5 text-[var(--ink-soft)] transition hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Results body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {!hasMinChars && (
            <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--paper)] px-4 py-8 text-center text-sm text-[var(--ink-soft)]">
              Escribe al menos 2 letras para buscar en todas tus ediciones y en tus frases guardadas.
            </div>
          )}

          {hasMinChars && error && (
            <div className="rounded-2xl bg-[var(--accent-soft)] px-4 py-3 text-xs font-medium text-[var(--accent)]">
              {error}
            </div>
          )}

          {hasMinChars && !loading && !error && searchedQuery === cleanQuery && !hasResults && (
            <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--paper)] px-4 py-8 text-center text-sm text-[var(--ink-soft)]">
              No encontramos nada para <strong className="text-[var(--ink)]">“{cleanQuery}”</strong>.
              Prueba con otra palabra más corta.
            </div>
          )}

          {items.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                <Newspaper className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>En tus ediciones ({items.length})</span>
              </div>
              <ul className="space-y-2">
                {items.map((it) => {
                  const meta = SECTION_META[it.section] ?? SECTION_META.actualidad;
                  const title = it.titleEs || it.title;
                  const score = Number.isFinite(it.finalScore) ? it.finalScore.toFixed(1) : null;
                  return (
                    <li key={it.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenItem(it);
                          onClose();
                        }}
                        className="w-full rounded-2xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-3 text-left transition hover:border-[var(--accent)]/60 hover:bg-[var(--paper-elevated)]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                            {meta.shortLabel}
                          </span>
                          <div className="flex items-center gap-2 text-[11px] text-[var(--ink-soft)]">
                            <span className="truncate">
                              {it.editionDateKey} · {it.editionTitle}
                            </span>
                            {score && (
                              <span className="shrink-0 rounded-md bg-[var(--paper-muted)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--ink)]">
                                {score} pts
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="mt-1.5 font-editorial text-xl leading-snug text-[var(--ink)]">
                          {title}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {saved.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                <Bookmark className="h-3.5 w-3.5 text-[var(--ok)]" />
                <span>En tus noticias guardadas y notas ({saved.length})</span>
              </div>
              <ul className="space-y-2">
                {saved.map((article) => {
                  const meta = SECTION_META[article.section] ?? SECTION_META.actualidad;
                  const excerpt = getSavedExcerpt(article);
                  const hasQuote = article.notes
                    .split('\n')
                    .some((line) => line.trimStart().startsWith('> '));
                  return (
                    <li key={article.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenSaved();
                          onClose();
                        }}
                        className="w-full rounded-2xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-3 text-left transition hover:border-[var(--ok)]/60 hover:bg-[var(--paper-elevated)]"
                      >
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                            {meta.shortLabel}
                          </span>
                          <span className="text-[11px] text-[var(--ink-soft)]">Guardada</span>
                        </div>
                        <p className="mt-1.5 font-editorial text-xl leading-snug text-[var(--ink)]">
                          {article.title}
                        </p>
                        {excerpt && (
                          <p
                            className={`mt-1.5 line-clamp-2 text-xs leading-relaxed ${
                              hasQuote
                                ? 'border-l-2 border-[var(--accent)] pl-2.5 italic text-[var(--ink)]'
                                : 'text-[var(--ink-soft)]'
                            }`}
                          >
                            {excerpt}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
