import { ChevronRight } from 'lucide-react';
import type { SectionId } from '../../../shared/types';
import { pickComposition, type FrontSection } from '../lib/front';
import { SECTION_META } from '../lib/sections';
import { NewsCard } from './NewsCard';
import type { StoryContext } from './StoryParts';

/** completa: todo el ancho. media y compacta: media página, en paralelo con otra sección. */
export type SectionSize = 'completa' | 'media' | 'compacta';

interface SectionBlockProps {
  section: FrontSection;
  story: StoryContext;
  size: SectionSize;
  onOpenSection: (section: SectionId) => void;
}

/** Cuántas caben al lado de la principal antes de dejarle un hueco debajo. */
const MAX_BESIDE_LEAD = 4;

export function SectionBlock({ section, story, size, onOpenSection }: SectionBlockProps) {
  const meta = SECTION_META[section.id];
  const titleId = `seccion-${section.id}`;
  const linkText =
    section.id === 'bolsa'
      ? 'Mercados y noticias'
      : section.total > section.items.length
        ? `Ver las ${section.total}`
        : 'Ver sección';

  return (
    <section aria-labelledby={titleId}>
      <div
        className="mb-4 flex items-center justify-between gap-3 border-t-2 pt-1.5"
        style={{ borderColor: meta.color }}
      >
        <h2 id={titleId} className="font-editorial text-2xl leading-tight text-[var(--ink)] sm:text-[1.75rem]">
          {meta.label}
        </h2>
        <button
          type="button"
          onClick={() => onOpenSection(section.id)}
          aria-label={`${linkText}: ${meta.label}`}
          className="inline-flex min-h-11 shrink-0 items-center gap-0.5 text-sm font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
        >
          {linkText}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <SectionStories section={section} story={story} size={size} dense />
    </section>
  );
}

/** Diagrama la sección según cuántas noticias trae; cada tarjeta se adapta a si hay foto o video. */
export function SectionStories({
  section,
  story,
  size = 'completa',
  dense = false,
}: Pick<SectionBlockProps, 'section' | 'story'> & { size?: SectionSize; dense?: boolean }) {
  const [lead, ...rest] = section.items;
  const composition = pickComposition(section.items.length);

  if (size !== 'completa') {
    return (
      <div>
        <NewsCard item={lead} story={story} variant={size === 'media' ? 'media' : 'lateral'} />
        <StoryRows items={rest} story={story} dense={dense} className="mt-3" />
      </div>
    );
  }

  if (composition === 'sola') {
    return <NewsCard item={lead} story={story} variant="apaisada" />;
  }

  if (composition === 'columnas') {
    return (
      <div
        className={`grid gap-x-8 gap-y-3 sm:grid-cols-2 sm:gap-y-6 ${rest.length === 1 ? 'lg:grid-cols-[7fr_5fr]' : 'lg:grid-cols-[2fr_1fr_1fr]'}`}
      >
        <div className={rest.length === 1 ? '' : 'sm:col-span-2 lg:col-span-1'}>
          <NewsCard item={lead} story={story} variant="principal" />
        </div>
        {rest.map((item) => (
          <div key={item.id} className="border-t border-[var(--line)] pt-3 sm:border-0 sm:pt-0">
            <NewsCard item={item} story={story} />
          </div>
        ))}
      </div>
    );
  }

  const beside = rest.slice(0, MAX_BESIDE_LEAD);
  const below = rest.slice(MAX_BESIDE_LEAD);
  return (
    <>
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-[7fr_5fr]">
        <NewsCard item={lead} story={story} variant="principal" />
        <StoryRows
          items={beside}
          story={story}
          dense={dense}
          className="lg:[&>li:first-child]:border-t-0 lg:[&>li:first-child]:pt-0"
        />
      </div>
      {below.length > 0 && (
        <StoryRows items={below} story={story} dense={dense} className="mt-4 md:grid md:grid-cols-2 md:gap-x-8" />
      )}
    </>
  );
}

interface StoryRowsProps {
  items: FrontSection['items'];
  story: StoryContext;
  kicker?: 'tema' | 'seccion';
  dense?: boolean;
  className?: string;
}

export function StoryRows({ items, story, kicker = 'tema', dense = false, className = '' }: StoryRowsProps) {
  if (items.length === 0) return null;
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.id} className="border-t border-[var(--line)] pt-3 pb-1.5">
          <NewsCard item={item} story={story} variant="fila" kicker={kicker} dense={dense} />
        </li>
      ))}
    </ul>
  );
}
