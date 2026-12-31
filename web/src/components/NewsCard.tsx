import { useState } from 'react';
import { Bookmark, BookmarkCheck, CheckCircle2, Circle, ExternalLink, Layers, Play } from 'lucide-react';
import type { RadarItem } from '../../../shared/types';
import { formatRelativeTime, SECTION_META } from '../lib/sections';

interface NewsCardProps {
  item: RadarItem;
  showImages: boolean;
  isSaved: boolean;
  onOpenReader: (item: RadarItem) => void;
  onToggleSave: (item: RadarItem) => void;
  onToggleRead: (item: RadarItem) => void;
}

export function NewsCard({
  item,
  showImages,
  isSaved,
  onOpenReader,
  onToggleSave,
  onToggleRead,
}: NewsCardProps) {
  const [imgBroken, setImgBroken] = useState(false);
  const meta = SECTION_META[item.section] ?? SECTION_META.actualidad;
  const headline = item.titleEs || item.title;
  const body = item.summarySimpleEs || item.rawSnippet;
  const hasImage = showImages && Boolean(item.imageUrl) && !imgBroken;
  const isVideo = item.mediaType === 'video';

  return (
    <article
      className={`group flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] transition hover:border-[var(--ink-soft)]/45 hover:shadow-sm ${
        item.isRead ? 'opacity-70' : ''
      }`}
    >
      {hasImage && (
        <div
          onClick={() => onOpenReader(item)}
          className="relative aspect-[16/9] cursor-pointer overflow-hidden bg-[var(--paper-muted)]"
        >
          <img
            src={item.imageUrl!}
            alt={headline}
            loading="lazy"
            onError={() => setImgBroken(true)}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
          />
          {isVideo && (
            <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
              <Play className="h-3 w-3 fill-current" />
              <span>Video</span>
            </span>
          )}
        </div>
      )}

      <div className="flex flex-1 flex-col p-5">
        {/* Top meta */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
              {meta.shortLabel}
            </span>
            {isVideo && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#b91c1c]/12 px-2 py-0.5 text-[10px] font-semibold text-[#b91c1c] dark:text-[#fca5a5]">
                YouTube
              </span>
            )}
            {item.sources.length > 1 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ok-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ok)]">
                <Layers className="h-2.5 w-2.5" />
                <span>{item.sources.length} medios</span>
              </span>
            )}
          </div>
          <span className="text-[11px] font-semibold text-[var(--ink-soft)] tabular-nums">
            {item.finalScore.toFixed(1)}
          </span>
        </div>

        {/* Title */}
        <h3
          onClick={() => onOpenReader(item)}
          className="mt-2.5 cursor-pointer font-editorial text-2xl leading-snug text-[var(--ink)] transition group-hover:text-[var(--accent)]"
        >
          {headline}
        </h3>

        {/* Summary */}
        {body && (
          <p className="mt-2 text-xs leading-relaxed text-[var(--ink-soft)] line-clamp-3">
            {item.summarySimpleEs && (
              <span className="mr-1 font-semibold text-[var(--accent)]">En simple:</span>
            )}
            {body}
          </p>
        )}

        {/* Tags */}
        {item.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {item.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-[var(--paper-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-soft)]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Footer */}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3.5 text-[11px] text-[var(--ink-soft)]">
          <div className="min-w-0 truncate">
            <span className="font-medium text-[var(--ink)]">{item.sources[0]?.label ?? 'Medio'}</span>
            <span> · {formatRelativeTime(item.publishedAt)}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleRead(item)}
              title={item.isRead ? 'Marcar como no leída' : 'Marcar como leída'}
              aria-label={item.isRead ? 'Marcar como no leída' : 'Marcar como leída'}
              className={`rounded-lg p-1.5 transition ${
                item.isRead
                  ? 'text-[var(--ok)] hover:bg-[var(--ok-soft)]'
                  : 'text-[var(--ink-soft)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {item.isRead ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onToggleSave(item)}
              title={isSaved ? 'Quitar de guardadas' : 'Guardar noticia'}
              aria-label={isSaved ? 'Quitar de guardadas' : 'Guardar noticia'}
              className={`rounded-lg p-1.5 transition ${
                isSaved
                  ? 'text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                  : 'text-[var(--ink-soft)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
            </button>
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              title="Abrir original"
              aria-label="Abrir original"
              className="rounded-lg p-1.5 text-[var(--ink-soft)] transition hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </article>
  );
}
