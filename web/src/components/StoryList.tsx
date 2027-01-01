import type { RadarItem, SectionId } from '../../../shared/types';
import { NewsCard } from './NewsCard';
import { SectionStories, StoryRows } from './SectionBlock';
import type { StoryContext } from './StoryParts';

interface StoryListProps {
  items: RadarItem[];
  story: StoryContext;
  /** Con sección, abre diagramada como en la portada; sin ella es una lista de resultados. */
  section?: SectionId;
  videos?: boolean;
}

const OPENING_STORIES = 5;

export function StoryList({ items, story, section, videos = false }: StoryListProps) {
  if (videos) {
    return (
      <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <NewsCard key={item.id} item={item} story={story} kicker="seccion" />
        ))}
      </div>
    );
  }

  const opening = section ? items.slice(0, OPENING_STORIES) : [];
  const rest = items.slice(opening.length);
  return (
    <div className="space-y-4">
      {section && opening.length > 0 && (
        <SectionStories section={{ id: section, items: opening, total: items.length }} story={story} dense />
      )}
      <StoryRows
        items={rest}
        story={story}
        kicker={section ? 'tema' : 'seccion'}
        className="md:grid md:grid-cols-2 md:gap-x-10"
      />
    </div>
  );
}
