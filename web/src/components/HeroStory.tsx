import type { RadarItem } from '../../../shared/types';
import { getSummary } from '../lib/front';
import { SECTION_META } from '../lib/sections';
import { StoryFooter, StoryImage, type StoryContext } from './StoryParts';

interface HeroStoryProps {
  item: RadarItem;
  story: StoryContext;
  /** Sin las claves al lado, ocupa toda la página: foto a la izquierda y texto a la derecha. */
  wide?: boolean;
}

export function HeroStory({ item, story, wide = false }: HeroStoryProps) {
  const meta = SECTION_META[item.section] ?? SECTION_META.actualidad;
  const headline = item.titleEs || item.title;
  const summary = getSummary(item);
  const hasImage = story.hasImage(item);
  const split = wide && hasImage;

  return (
    <article className={`group relative ${split ? 'lg:grid lg:grid-cols-[7fr_5fr] lg:items-center lg:gap-8' : ''}`}>
      {hasImage && (
        <StoryImage
          item={item}
          story={story}
          priority
          className={`-mx-4 mb-3 aspect-[16/9] rounded-none sm:mx-0 sm:mb-4 sm:rounded-md ${
            split ? 'lg:mb-0' : 'lg:aspect-[2/1]'
          }`}
        />
      )}
      <div>
        <p className="mb-1.5 text-sm font-semibold" style={{ color: meta.color }}>
          {meta.shortLabel}
        </p>
        <h2
          className={`font-editorial text-pretty ${
            hasImage
              ? 'text-[2rem] leading-[1.06] sm:text-[2.75rem]'
              : 'text-[2.5rem] leading-[1.03] sm:text-6xl'
          }`}
        >
          <button
            type="button"
            onClick={() => story.onOpenReader(item)}
            className={`story-link transition-colors group-hover:text-[var(--accent)] ${
              item.isRead ? 'text-[var(--ink-soft)]' : 'text-[var(--ink)]'
            }`}
          >
            {headline}
          </button>
        </h2>
        {summary && (
          <p
            className={`mt-3 max-w-[44rem] leading-relaxed text-[var(--ink)] ${hasImage ? 'text-base' : 'text-base sm:text-lg'}`}
          >
            {summary}
          </p>
        )}
        {item.whyItMattersEs && (
          <p className="mt-2 max-w-[44rem] text-[15px] leading-relaxed text-[var(--ink-soft)]">
            <strong className="font-semibold text-[var(--ink)]">Por qué importa:</strong> {item.whyItMattersEs}
          </p>
        )}
        <StoryFooter item={item} story={story} className="mt-2" />
      </div>
    </article>
  );
}
