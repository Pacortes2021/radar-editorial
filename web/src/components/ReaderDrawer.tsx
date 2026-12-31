import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Highlighter,
  Layers,
  Lightbulb,
  Loader2,
  Play,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { CleanArticle, RadarItem } from '../../../shared/types';
import { formatRelativeTime, SECTION_META } from '../lib/sections';

interface ReaderDrawerProps {
  item: RadarItem | null;
  isSaved: boolean;
  onClose: () => void;
  onToggleSave: (item: RadarItem) => void;
  onToggleRead: (item: RadarItem) => void;
  onFeedback: (keyword: string, action: 'boost' | 'mute') => void;
  onSaveHighlight: (item: RadarItem, quote: string) => Promise<void>;
}

export function ReaderDrawer({
  item,
  isSaved,
  onClose,
  onToggleSave,
  onToggleRead,
  onFeedback,
  onSaveHighlight,
}: ReaderDrawerProps) {
  const [imgBroken, setImgBroken] = useState(false);
  const [article, setArticle] = useState<CleanArticle | null>(null);
  const [loadingArticle, setLoadingArticle] = useState(false);
  const [articleError, setArticleError] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<number>(16);
  const [readProgress, setReadProgress] = useState(0);
  const [selectedQuote, setSelectedQuote] = useState('');
  const [savingHighlight, setSavingHighlight] = useState(false);
  const [highlightSaved, setHighlightSaved] = useState(false);

  const asideRef = useRef<HTMLElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);
  const clearSelectionTimerRef = useRef<number | null>(null);

  const cancelClearSelection = useCallback(() => {
    if (clearSelectionTimerRef.current !== null) {
      window.clearTimeout(clearSelectionTimerRef.current);
      clearSelectionTimerRef.current = null;
    }
  }, []);

  const scheduleClearSelection = useCallback(() => {
    cancelClearSelection();
    clearSelectionTimerRef.current = window.setTimeout(() => {
      setSelectedQuote('');
      clearSelectionTimerRef.current = null;
    }, 180);
  }, [cancelClearSelection]);

  const checkSelection = useCallback(() => {
    const proseEl = proseRef.current;
    if (!proseEl) {
      scheduleClearSelection();
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      scheduleClearSelection();
      return;
    }
    const anchorIn = sel.anchorNode ? proseEl.contains(sel.anchorNode) : false;
    const focusIn = sel.focusNode ? proseEl.contains(sel.focusNode) : false;
    if (!anchorIn && !focusIn) {
      scheduleClearSelection();
      return;
    }
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (text.length >= 15 && text.length <= 320) {
      cancelClearSelection();
      setSelectedQuote(text);
      setHighlightSaved(false);
    } else {
      scheduleClearSelection();
    }
  }, [cancelClearSelection, scheduleClearSelection]);

  useEffect(() => {
    cancelClearSelection();
    setImgBroken(false);
    setArticle(null);
    setLoadingArticle(false);
    setArticleError(null);
    setReadProgress(0);
    setSelectedQuote('');
    setSavingHighlight(false);
    setHighlightSaved(false);
    if (asideRef.current) asideRef.current.scrollTop = 0;
  }, [item?.id, cancelClearSelection]);

  useEffect(() => () => cancelClearSelection(), [cancelClearSelection]);

  useEffect(() => {
    if (!item || !article || article.blocked) return;
    const handleSelectionChange = () => {
      checkSelection();
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [item, article, checkSelection]);

  if (!item) return null;

  const meta = SECTION_META[item.section] ?? SECTION_META.actualidad;
  const headline = item.titleEs || item.title;
  const feedbackKw = item.tags[0] || item.title.split(/\s+/).find((w) => w.length >= 5) || meta.shortLabel;
  const isVideo = item.mediaType === 'video' && Boolean(item.videoId);

  const handleScroll = () => {
    const el = asideRef.current;
    if (!el) return;
    const scrollable = el.scrollHeight - el.clientHeight;
    if (scrollable <= 0) {
      setReadProgress(0);
      return;
    }
    const pct = Math.min(100, Math.max(0, (el.scrollTop / scrollable) * 100));
    setReadProgress(pct);
  };

  const handleLoadCleanArticle = async () => {
    setLoadingArticle(true);
    setArticleError(null);
    try {
      const res = await api.getCleanArticle(item.id);
      setArticle(res.article);
    } catch (err) {
      setArticleError(err instanceof Error ? err.message : 'No se pudo cargar el artículo completo.');
    } finally {
      setLoadingArticle(false);
    }
  };

  const handleSaveSelectedQuote = async () => {
    const quote = selectedQuote.trim();
    if (!quote || savingHighlight) return;
    cancelClearSelection();
    setSavingHighlight(true);
    try {
      await onSaveHighlight(item, quote);
      window.getSelection()?.removeAllRanges();
      cancelClearSelection();
      setSelectedQuote('');
      setHighlightSaved(true);
      window.setTimeout(() => setHighlightSaved(false), 2600);
    } catch {
      // Toast is displayed by parent
    } finally {
      setSavingHighlight(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        ref={asideRef}
        onScroll={handleScroll}
        role="dialog"
        aria-modal="true"
        aria-label="Vista rápida de la noticia"
        onClick={(e) => e.stopPropagation()}
        className="animate-drawer-in flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-[var(--line)] bg-[var(--paper-elevated)] shadow-2xl"
      >
        {/* Top sticky bar with reading progress bar */}
        <div className="sticky top-0 z-20 border-b border-[var(--line)] bg-[var(--paper-elevated)]/95 backdrop-blur-sm">
          <div className="h-[3px] w-full bg-[var(--paper-muted)]/60" aria-hidden="true">
            <div
              style={{ width: `${readProgress}%` }}
              className="h-full bg-[var(--accent)] transition-[width] duration-100 ease-out"
            />
          </div>
          <div className="flex items-center justify-between px-5 py-3 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
                {meta.shortLabel}
              </span>
              {isVideo && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#b91c1c]/12 px-2 py-0.5 text-[11px] font-semibold text-[#b91c1c] dark:text-[#fca5a5]">
                  <Play className="h-2.5 w-2.5 fill-current" />
                  <span>YouTube</span>
                </span>
              )}
              <span className="text-xs text-[var(--ink-soft)]">
                {article && !article.blocked ? `${article.readingMinutes} min` : `${item.readingMinutes} min`} ·{' '}
                {formatRelativeTime(item.publishedAt)}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar lector"
              className="rounded-xl p-1.5 text-[var(--ink-soft)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 p-5 sm:p-8">
          {isVideo ? (
            <div className="aspect-video w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${item.videoId}?rel=0`}
                title={headline}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          ) : (
            item.imageUrl &&
            !imgBroken && (
              <img
                src={item.imageUrl}
                alt={headline}
                onError={() => setImgBroken(true)}
                className="aspect-[16/9] w-full rounded-2xl object-cover"
              />
            )
          )}

          <div className="space-y-2">
            <h2 className="font-editorial text-3xl leading-tight text-[var(--ink)] sm:text-4xl">
              {headline}
            </h2>
            <p className="text-xs text-[var(--ink-soft)]">
              {isVideo ? 'Canal: ' : 'Publicada por '}
              <strong className="font-semibold text-[var(--ink)]">
                {item.sources.map((s) => s.label).join(', ')}
              </strong>
              {article?.byline ? ` · Por ${article.byline}` : ''}
            </p>
          </div>

          {item.sources.length > 1 && (
            <section className="space-y-2.5 rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
                <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Cobertura en {item.sources.length} medios — compara versiones</span>
              </div>
              <ul className="space-y-2">
                {item.sources.map((source, idx) => (
                  <li key={`${source.feedId}-${source.url}-${idx}`}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="group flex items-start justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2 text-xs transition hover:border-[var(--accent)]/60"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-[var(--ink)] group-hover:text-[var(--accent)]">
                          {source.label}
                        </p>
                        {source.articleTitle && (
                          <p className="line-clamp-2 text-[11px] leading-snug text-[var(--ink-soft)]">
                            {source.articleTitle}
                          </p>
                        )}
                      </div>
                      <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)] opacity-60 group-hover:text-[var(--accent)]" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="rounded-2xl border-l-4 border-[var(--accent)] bg-[var(--paper)] p-4">
            <p className="text-[11px] font-bold tracking-wide text-[var(--accent)] uppercase">
              En palabras simples
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]">
              {item.summarySimpleEs || item.rawSnippet || 'Abre la nota completa o usa el lector limpio abajo.'}
            </p>
          </div>

          {item.whyItMattersEs && (
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold tracking-wide text-[var(--ink)] uppercase">
                Por qué importa
              </h3>
              <p className="text-sm leading-relaxed text-[var(--ink-soft)]">{item.whyItMattersEs}</p>
            </div>
          )}

          {item.keyTakeawayEs && (
            <div className="rounded-2xl bg-[var(--ok-soft)]/70 p-4 text-sm text-[var(--ink)]">
              <p className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ok)]">
                <Lightbulb className="h-3.5 w-3.5" />
                <span>Dato clave para recordar</span>
              </p>
              <p className="leading-relaxed">{item.keyTakeawayEs}</p>
            </div>
          )}

          {/* Clean Reader Mode (articles only) */}
          {!isVideo && (
            <section className="space-y-4 border-t border-[var(--line)] pt-5">
              {!article && !loadingArticle && (
                <button
                  type="button"
                  onClick={() => void handleLoadCleanArticle()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/60 px-4 py-3 text-sm font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
                >
                  <FileText className="h-4 w-4" />
                  <span>Leer artículo completo aquí (sin anuncios ni popups)</span>
                </button>
              )}

              {loadingArticle && (
                <div className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--paper)] py-8 text-sm text-[var(--ink-soft)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                  <span>Extrayendo versión limpia del artículo...</span>
                </div>
              )}

              {articleError && (
                <div className="flex items-start gap-2 rounded-2xl bg-[var(--accent-soft)] p-4 text-xs text-[var(--accent)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{articleError}</span>
                </div>
              )}

              {article && article.blocked && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--line)] bg-[var(--warn-soft)] p-4 text-xs leading-relaxed text-[var(--warn)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-semibold">Vista limpia no disponible para esta nota</p>
                    <p>{article.blockedReason}</p>
                  </div>
                </div>
              )}

              {article && !article.blocked && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--paper)] px-3.5 py-2">
                    <span className="text-xs font-medium text-[var(--ink-soft)]">
                      Modo lectura limpio · {article.wordCount} palabras ({article.readingMinutes} min)
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setFontSize((s) => Math.max(13, s - 2))}
                        aria-label="Reducir tamaño de letra"
                        className="rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        A-
                      </button>
                      <button
                        type="button"
                        onClick={() => setFontSize((s) => Math.min(22, s + 2))}
                        aria-label="Aumentar tamaño de letra"
                        className="rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        A+
                      </button>
                    </div>
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-[11px] italic text-[var(--ink-soft)]">
                    <Highlighter className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Tip: selecciona cualquier frase para guardarla en tus notas.</span>
                  </p>
                  <div
                    ref={proseRef}
                    onMouseUp={checkSelection}
                    style={{ fontSize: `${fontSize}px` }}
                    className="article-prose select-text"
                    dangerouslySetInnerHTML={{ __html: article.contentHtml }}
                  />
                </div>
              )}
            </section>
          )}

          {item.tags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {item.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-[var(--paper-muted)] px-3 py-1 text-xs font-medium text-[var(--ink-soft)]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Feedback */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4">
            <span className="text-xs text-[var(--ink-soft)]">
              ¿Te gustó ver <strong className="text-[var(--ink)]">{feedbackKw}</strong>?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onFeedback(feedbackKw, 'boost')}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--ok-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--ok)] hover:opacity-85"
              >
                <ThumbsUp className="h-3.5 w-3.5" />
                <span>Más de esto</span>
              </button>
              <button
                type="button"
                onClick={() => onFeedback(feedbackKw, 'mute')}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)] hover:opacity-85"
              >
                <ThumbsDown className="h-3.5 w-3.5" />
                <span>Menos</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sticky action bar + contextual highlight pill */}
        <div className="sticky bottom-0 z-20 border-t border-[var(--line)] bg-[var(--paper-elevated)]">
          {(selectedQuote || highlightSaved) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--paper)] px-5 py-2.5 sm:px-6">
              {selectedQuote ? (
                <>
                  <p className="min-w-0 flex-1 truncate text-xs italic text-[var(--ink-soft)]">
                    “{selectedQuote}”
                  </p>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      cancelClearSelection();
                    }}
                    onTouchStart={cancelClearSelection}
                    onClick={() => void handleSaveSelectedQuote()}
                    disabled={savingHighlight}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-ink)] shadow-sm transition hover:opacity-90 disabled:opacity-60"
                  >
                    {savingHighlight ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Highlighter className="h-3.5 w-3.5" />
                    )}
                    <span>{savingHighlight ? 'Guardando...' : 'Guardar frase en Mis notas'}</span>
                  </button>
                </>
              ) : (
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ok)]">
                  <Check className="h-3.5 w-3.5" />
                  <span>Frase guardada en tus notas.</span>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 px-5 py-3.5 sm:px-6">
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{isVideo ? 'Abrir en YouTube' : 'Abrir en el medio original'}</span>
            </a>
            <button
              type="button"
              onClick={() => onToggleSave(item)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition ${
                isSaved
                  ? 'border-[var(--ok)] bg-[var(--ok-soft)] text-[var(--ok)]'
                  : 'border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]'
              }`}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
              <span>{isSaved ? 'Guardada' : 'Guardar'}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleRead(item)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2.5 text-xs font-semibold text-[var(--ink)]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{item.isRead ? 'No leída' : 'Leída'}</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
