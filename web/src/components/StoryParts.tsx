import { Bookmark, Check, Circle, Play } from 'lucide-react';
import type { RadarItem } from '../../../shared/types';
import { formatRelativeTime } from '../lib/sections';

/** Lo que cualquier noticia de la portada necesita para dibujarse y responder. */
export interface StoryContext {
  hasImage: (item: RadarItem) => boolean;
  isSaved: (item: RadarItem) => boolean;
  onImageError: (item: RadarItem) => void;
  onOpenReader: (item: RadarItem) => void;
  onToggleSave: (item: RadarItem) => void;
  onToggleRead: (item: RadarItem) => void;
}

interface StoryImageProps {
  item: RadarItem;
  story: StoryContext;
  className: string;
  /** La foto principal se pide primero; las demás, al acercarse. */
  priority?: boolean;
  compact?: boolean;
}

export function StoryImage({ item, story, className, priority = false, compact = false }: StoryImageProps) {
  return (
    <div className={`relative overflow-hidden rounded-md bg-[var(--paper-muted)] ${className}`}>
      <img
        src={item.imageUrl!}
        alt=""
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        onError={() => story.onImageError(item)}
        className={`h-full w-full object-cover transition-opacity ${item.isRead ? 'opacity-70 grayscale-[60%]' : ''}`}
      />
      {item.mediaType === 'video' && (
        <span
          className={`absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-black/75 font-semibold text-white ${
            compact ? 'p-2' : 'px-3 py-1.5 text-xs'
          }`}
        >
          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
          <span className={compact ? 'sr-only' : ''}>Video</span>
        </span>
      )}
    </div>
  );
}

interface StoryFooterProps {
  item: RadarItem;
  story: StoryContext;
  className?: string;
}

export function StoryFooter({ item, story, className = '' }: StoryFooterProps) {
  const headline = item.titleEs || item.title;
  const saved = story.isSaved(item);
  const buttonClass =
    'inline-flex h-11 w-11 items-center justify-center rounded-full transition hover:bg-[var(--paper-muted)] sm:h-9 sm:w-9';
  return (
    <div className={`flex items-center justify-between gap-2 self-start text-xs text-[var(--ink-soft)] ${className}`}>
      <p className="min-w-0">
        <span className="font-semibold text-[var(--ink)]">{item.sources[0]?.label ?? 'Medio'}</span>
        {item.sources.length > 1 && (
          <span>
            {' '}
            y {item.sources.length - 1} {item.sources.length === 2 ? 'medio más' : 'medios más'}
          </span>
        )}
        <span className="whitespace-nowrap"> · {formatRelativeTime(item.publishedAt)}</span>
      </p>
      <div className="relative z-10 -mr-3 flex shrink-0 items-center sm:-mr-2">
        <button
          type="button"
          onClick={() => story.onToggleRead(item)}
          aria-pressed={item.isRead}
          aria-label={`Leída: ${headline}`}
          title={item.isRead ? 'Marcar como no leída' : 'Marcar como leída'}
          className={`${buttonClass} ${item.isRead ? 'text-[var(--ok)]' : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'}`}
        >
          {item.isRead ? <Check className="h-[18px] w-[18px]" /> : <Circle className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => story.onToggleSave(item)}
          aria-pressed={saved}
          aria-label={`Guardada: ${headline}`}
          title={saved ? 'Quitar de guardadas' : 'Guardar noticia'}
          className={`${buttonClass} ${saved ? 'text-[var(--accent)]' : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'}`}
        >
          <Bookmark className={`h-[18px] w-[18px] ${saved ? 'fill-current' : ''}`} />
        </button>
      </div>
    </div>
  );
}
