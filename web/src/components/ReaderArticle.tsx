import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowRight, ExternalLink, RotateCcw } from 'lucide-react';
import { api } from '../api';
import { foldText } from '../../../shared/text';
import type { CleanArticle, RadarItem } from '../../../shared/types';
import { findQuoteRange, removeRepeatedCover, startsWithSnippet, tidySnippet } from '../lib/articleText';
import type { ReadingPrefs } from '../lib/readingPrefs';
import { siteName } from '../lib/savedNotes';
import { formatRelativeTime, SECTION_META } from '../lib/sections';

/** Al pasar noticias rápido no se pide cada texto intermedio a los medios. */
const LOAD_DELAY_MS = 120;
const MIN_IMAGE_PX = 100;
const QUOTE_HIGHLIGHT = 'radar-frases';

type TextState =
  | { status: 'loading' }
  | { status: 'ready'; article: CleanArticle }
  | { status: 'unavailable'; reason: string };

interface ReaderArticleProps {
  item: RadarItem;
  prefs: ReadingPrefs;
  savedQuotes: string[];
  titleRef: RefObject<HTMLHeadingElement | null>;
  onFeedback: (keyword: string, action: 'boost' | 'mute') => void;
  onNext?: () => void;
  /** Hay lista para navegar y esta es la última. */
  isLast: boolean;
}

function explainError(err: unknown): string {
  if (err instanceof TypeError) {
    return 'No hay conexión con Radar. Revisa que tu computador esté encendido y en la misma red Wi-Fi.';
  }
  return err instanceof Error ? err.message : 'Algo falló al traer el texto.';
}

function useArticleText(item: RadarItem, enabled: boolean, attempt: number): TextState {
  const [state, setState] = useState<TextState>({ status: 'loading' });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ status: 'loading' });
    const timer = window.setTimeout(async () => {
      let next: TextState;
      try {
        const { article } = await api.getCleanArticle(item.id, attempt > 0, controller.signal);
        next = article.blocked
          ? { status: 'unavailable', reason: article.blockedReason ?? 'El medio no entregó el texto.' }
          : { status: 'ready', article };
      } catch (err) {
        next = { status: 'unavailable', reason: explainError(err) };
      }
      // Si ya se pasó a otra noticia, esta respuesta llega tarde y se descarta.
      if (!controller.signal.aborted) setState(next);
    }, LOAD_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [item.id, enabled, attempt]);

  return state;
}

/** Pinta las frases guardadas sin tocar el HTML del artículo (CSS Custom Highlight). */
function useQuoteHighlights(container: RefObject<HTMLElement | null>, quotes: string[], html: string) {
  useLayoutEffect(() => {
    if (!container.current || quotes.length === 0 || !('highlights' in CSS)) return;
    const ranges = quotes.flatMap((quote) => findQuoteRange(container.current!, quote) ?? []);
    CSS.highlights.set(QUOTE_HIGHLIGHT, new Highlight(...ranges));
    return () => {
      CSS.highlights.delete(QUOTE_HIGHLIGHT);
    };
  }, [container, quotes, html]);
}

function TextSkeleton({ source }: { source: string }) {
  return (
    <div>
      <p role="status" className="text-sm text-[var(--ink-soft)]">
        Trayendo el texto completo desde {source}…
      </p>
      <div aria-hidden="true" className="reader-skeleton mt-5 space-y-3">
        {['100%', '96%', '99%', '62%', '0', '98%', '100%', '93%', '45%'].map((width, idx) => (
          <div key={idx} style={{ width }} className="h-4 rounded bg-[var(--paper-muted)]" />
        ))}
      </div>
    </div>
  );
}

function LeadBlock({ label, fontClass, children }: { label: string; fontClass: string; children: string }) {
  return (
    <div>
      <h3 className="text-[13px] font-semibold text-[var(--accent)]">{label}</h3>
      <p data-quotable="" className={`mt-1 leading-relaxed text-[var(--ink)] ${fontClass}`}>
        {children}
      </p>
    </div>
  );
}

export function ReaderArticle({
  item,
  prefs,
  savedQuotes,
  titleRef,
  onFeedback,
  onNext,
  isLast,
}: ReaderArticleProps) {
  const [attempt, setAttempt] = useState(0);
  const [coverBroken, setCoverBroken] = useState(false);
  // Fijo mientras dure esta noticia: quitar el consejo al guardar movería el texto que se está leyendo.
  const [showQuoteTip] = useState(!prefs.knowsQuotes);
  const contentRef = useRef<HTMLDivElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);

  const isVideo = item.mediaType === 'video' && Boolean(item.videoId);
  const text = useArticleText(item, !isVideo, attempt);
  const article = text.status === 'ready' ? text.article : null;

  const html = useMemo(
    () => (article ? removeRepeatedCover(article.contentHtml, item.imageUrl) : ''),
    [article, item.imageUrl],
  );
  const snippet = item.summarySimpleEs ? '' : tidySnippet(item.rawSnippet, item.title);
  const snippetIsRepeated = useMemo(() => startsWithSnippet(html, item.rawSnippet), [html, item.rawSnippet]);

  useQuoteHighlights(contentRef, savedQuotes, html);

  useLayoutEffect(() => {
    const prose = proseRef.current;
    if (!prose) return;
    // Fuera las imágenes rotas y las miniaturas (retratos de autor, íconos de compartir).
    const hideUseless = (e: Event) => {
      const img = e.target;
      if (img instanceof HTMLImageElement && img.naturalWidth < MIN_IMAGE_PX) img.hidden = true;
    };
    // Estos eventos no suben por el árbol: hay que capturarlos de bajada.
    prose.addEventListener('load', hideUseless, true);
    prose.addEventListener('error', hideUseless, true);
    return () => {
      prose.removeEventListener('load', hideUseless, true);
      prose.removeEventListener('error', hideUseless, true);
    };
  }, [html]);

  const meta = SECTION_META[item.section] ?? SECTION_META.actualidad;
  const headline = item.titleEs || item.title;
  const mainSource = item.sources[0]?.label ?? 'el medio';
  const otherSources = item.sources.slice(1);
  const byline = article?.byline?.trim();
  const showByline = byline && !foldText(byline).startsWith(foldText(mainSource));
  const topic = item.tags[0];
  const fontClass = prefs.font === 'serif' ? 'reader-serif' : '';
  const details = [
    meta.shortLabel,
    item.publishedAt ? formatRelativeTime(item.publishedAt) : null,
    article ? `${article.readingMinutes} min de lectura` : null,
  ].filter(Boolean);

  return (
    <article
      ref={contentRef}
      // El ancho sigue al tamaño de letra para que una línea no pase de unas 75 letras.
      style={{ fontSize: `${prefs.size}px`, maxWidth: 'min(41rem, 36.5em)' }}
      className="mx-auto w-full px-5 pt-6 pb-12 sm:px-0 sm:pt-10 sm:pb-16"
    >
      <header>
        <p className="text-[13px] text-[var(--ink-soft)]">{details.join(' · ')}</p>
        <h2
          ref={titleRef}
          id="reader-title"
          tabIndex={-1}
          className="font-editorial mt-2 text-[2.1rem] leading-[1.08] text-balance text-[var(--ink)] outline-none sm:text-5xl"
        >
          {headline}
        </h2>
        <p className="mt-3 text-sm text-[var(--ink-soft)]">
          <span className="font-semibold text-[var(--ink)]">{mainSource}</span>
          {otherSources.length > 0 && ` y ${otherSources.length} ${otherSources.length === 1 ? 'medio' : 'medios'} más`}
          {showByline && ` · ${byline}`}
        </p>
      </header>

      {isVideo ? (
        <div className="-mx-5 mt-6 aspect-video bg-black sm:mx-0 sm:overflow-hidden sm:rounded-lg">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${item.videoId}?rel=0&hl=es`}
            title={headline}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="h-full w-full"
          />
        </div>
      ) : (
        item.imageUrl &&
        !coverBroken &&
        // La imagen de un enlace de Google News es siempre su propio logo.
        siteName(item.url) !== 'news.google.com' && (
          <img
            src={item.imageUrl}
            alt=""
            onError={() => setCoverBroken(true)}
            className="-mx-5 mt-6 aspect-[16/9] w-[calc(100%+2.5rem)] max-w-none bg-[var(--paper-muted)] object-cover sm:mx-0 sm:w-full sm:rounded-lg"
          />
        )
      )}

      {item.summarySimpleEs && (
        <section aria-label="Resumen" className="mt-6 space-y-4 border-b border-[var(--line)] pb-6">
          <LeadBlock label="En palabras simples" fontClass={fontClass}>
            {item.summarySimpleEs}
          </LeadBlock>
          {item.whyItMattersEs && (
            <LeadBlock label="Por qué importa" fontClass={fontClass}>
              {item.whyItMattersEs}
            </LeadBlock>
          )}
        </section>
      )}

      {snippet && !snippetIsRepeated && (
        <p data-quotable="" className={`mt-6 leading-relaxed break-words text-[var(--ink)] ${fontClass}`}>
          {snippet}
        </p>
      )}

      {!isVideo && (
        <div className="mt-6" aria-busy={text.status === 'loading'}>
          {text.status === 'loading' && <TextSkeleton source={mainSource} />}

          {text.status === 'unavailable' && (
            <section role="status" className="border-t-2 border-[var(--ink)] pt-4">
              <h3 className="font-editorial text-2xl text-[var(--ink)]">No pudimos traer el texto completo</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--ink-soft)]">
                {attempt > 0 && 'Lo intentamos de nuevo y no hubo cambios. '}
                {text.reason}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Abrir en el medio original</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setAttempt((value) => value + 1);
                    titleRef.current?.focus({ preventScroll: true });
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--paper-muted)]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reintentar</span>
                </button>
              </div>
            </section>
          )}

          {article && (
            <>
              {showQuoteTip && (
                <p className="mb-5 text-sm text-[var(--ink-soft)]">
                  ¿Te gustó una frase? Selecciónala y podrás guardarla en tus notas.
                </p>
              )}
              <div
                ref={proseRef}
                data-quotable=""
                className={`article-prose ${fontClass}`}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </>
          )}
        </div>
      )}

      <footer className="mt-10 space-y-8 text-base">
        {item.keyTakeawayEs && (
          <section className="border-t-2 border-[var(--ink)] pt-4">
            <h3 className="text-[13px] font-semibold text-[var(--accent)]">Para recordar</h3>
            <p data-quotable="" className="font-editorial mt-1 text-2xl leading-snug text-[var(--ink)]">
              {item.keyTakeawayEs}
            </p>
          </section>
        )}

        {otherSources.length > 0 && (
          <section>
            <h3 className="font-editorial text-2xl text-[var(--ink)]">La misma noticia en otros medios</h3>
            <ul className="mt-2 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {otherSources.map((source, idx) => (
                <li key={`${source.feedId}-${source.url}-${idx}`}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex min-h-11 items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-[var(--ink)] group-hover:text-[var(--accent)]">
                        {source.label}
                      </span>
                      {source.articleTitle && (
                        <span className="mt-0.5 block text-[var(--ink-soft)]">{source.articleTitle}</span>
                      )}
                    </span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-[var(--ink-soft)]" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {topic && (
          <div className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--ink-soft)]">
            <span className="py-2">
              ¿Quieres ver más noticias sobre <strong className="text-[var(--ink)]">{topic}</strong>?
            </span>
            <span className="-ml-3 flex sm:ml-auto">
              <button
                type="button"
                onClick={() => onFeedback(topic, 'boost')}
                className="min-h-11 rounded-lg px-3 font-semibold text-[var(--accent)] hover:bg-[var(--paper-muted)]"
              >
                Sí, más
              </button>
              <button
                type="button"
                onClick={() => onFeedback(topic, 'mute')}
                className="min-h-11 rounded-lg px-3 font-semibold text-[var(--ink)] hover:bg-[var(--paper-muted)]"
              >
                No, menos
              </button>
            </span>
          </div>
        )}

        {onNext && (
          <button
            type="button"
            onClick={onNext}
            className="flex min-h-16 w-full items-center justify-between gap-3 rounded-lg bg-[var(--ink)] px-5 text-left text-[var(--paper)] transition hover:opacity-90"
          >
            <span className="font-editorial text-2xl">Siguiente noticia</span>
            <ArrowRight className="h-5 w-5 shrink-0" />
          </button>
        )}
        {isLast && (
          <p className="text-center text-sm text-[var(--ink-soft)]">Esta era la última noticia de la lista.</p>
        )}
      </footer>
    </article>
  );
}
