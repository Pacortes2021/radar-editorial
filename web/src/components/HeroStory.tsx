import { useState } from 'react';
import { Bookmark, BookmarkCheck, BookOpen, ExternalLink, Layers } from 'lucide-react';
import type { RadarItem } from '../../../shared/types';
import { formatRelativeTime, SECTION_META } from '../lib/sections';

interface HeroStoryProps {
  item: RadarItem;
  showImages: boolean;
  isSaved: boolean;
  onOpenReader: (item: RadarItem) => void;
  onToggleSave: (item: RadarItem) => void;
}

export function HeroStory({ item, showImages, isSaved, onOpenReader, onToggleSave }: HeroStoryProps) {
  const [imgBroken, setImgBroken] = useState(false);
  const meta = SECTION_META[item.section] ?? SECTION_META.actualidad;
  const headline = item.titleEs || item.title;
  const summary = item.summarySimpleEs || item.rawSnippet;
  const hasImage = showImages && Boolean(item.imageUrl) && !imgBroken;

  return (
    <article className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] shadow-sm">
      <div className="grid md:grid-cols-[1.15fr_1fr]">
        {/* Editorial Visual */}
        <div
          onClick={() => onOpenReader(item)}
          className={`relative min-h-[240px] cursor-pointer overflow-hidden bg-gradient-to-br ${meta.placeholderBg} md:min-h-[340px]`}
        >
          {hasImage ? (
            <img
              src={item.imageUrl!}
              alt={headline}
              onError={() => setImgBroken(true)}
              className="h-full w-full object-cover transition duration-500 hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full flex-col justify-end p-8">
              <span className="font-editorial text-5xl text-[var(--ink)]/20">{meta.shortLabel}</span>
            </div>
          )}
          <span className="absolute top-4 left-4 rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold tracking-wide text-white uppercase backdrop-blur-sm">
            Noticia de Portada
          </span>
        </div>

        {/* Copy */}
        <div className="flex flex-col justify-between p-6 sm:p-8">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
                {meta.shortLabel}
              </span>
              <span className="text-xs text-[var(--ink-soft)]">
                {item.sources.map((s) => s.label).slice(0, 2).join(' · ')}
              </span>
              {item.sources.length > 1 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ok-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ok)]">
                  <Layers className="h-3 w-3" />
                  <span>{item.sources.length} medios</span>
                </span>
              )}
              <span className="text-xs text-[var(--ink-soft)]">· {formatRelativeTime(item.publishedAt)}</span>
            </div>

            <h2
              onClick={() => onOpenReader(item)}
              className="cursor-pointer font-editorial text-3xl leading-[1.1] text-[var(--ink)] transition hover:text-[var(--accent)] sm:text-4xl"
            >
              {headline}
            </h2>

            {summary && (
              <div className="rounded-xl border-l-4 border-[var(--accent)] bg-[var(--paper)] px-4 py-3">
                <p className="text-[10px] font-bold tracking-wide text-[var(--accent)] uppercase">
                  En palabras simples
                </p>
                <p className="mt-1 text-sm leading-relaxed text-[var(--ink)]">{summary}</p>
              </div>
            )}

            {item.whyItMattersEs && (
              <p className="text-xs leading-relaxed text-[var(--ink-soft)]">
                <strong className="text-[var(--ink)]">Por qué importa:</strong> {item.whyItMattersEs}
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-4">
            <button
              type="button"
              onClick={() => onOpenReader(item)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Leer resumen rápido</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleSave(item)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                isSaved
                  ? 'border-[var(--ok)] bg-[var(--ok-soft)] text-[var(--ok)]'
                  : 'border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--accent)]'
              }`}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
              <span>{isSaved ? 'Guardada' : 'Guardar'}</span>
            </button>
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--line)] px-3 py-2 text-xs font-medium text-[var(--ink-soft)] hover:text-[var(--ink)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Abrir original</span>
            </a>
          </div>
        </div>
      </div>
    </article>
  );
}
