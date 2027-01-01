import type { ExchangeStatus, MarketQuote, RadarEditionDetail, SectionId } from '../../../shared/types';
import { arrangeSections, type FrontPage as FrontPageData } from '../lib/front';
import { BriefingBar } from './BriefingBar';
import { HeroStory } from './HeroStory';
import { MarketStrip } from './MarketStrip';
import { SectionBlock } from './SectionBlock';
import type { StoryContext } from './StoryParts';

interface FrontPageProps {
  edition: RadarEditionDetail;
  front: FrontPageData;
  story: StoryContext;
  quotes: MarketQuote[];
  exchanges: ExchangeStatus[];
  onOpenSection: (section: SectionId) => void;
}

export function FrontPage({ edition, front, story, quotes, exchanges, onOpenSection }: FrontPageProps) {
  const hasBriefing = edition.briefingBullets.length > 0;
  const rows = arrangeSections(front.sections);
  const firstPair = rows.findIndex((row) => row.length === 2);

  return (
    <>
      {front.hero && (
        <div className={hasBriefing ? 'grid gap-x-10 gap-y-8 lg:grid-cols-[2fr_1fr]' : ''}>
          <div>
            <HeroStory item={front.hero} story={story} wide={!hasBriefing} />
            {/* El resumen automático de una edición sin curar solo cuenta noticias. */}
            {edition.mode === 'antigravity' && edition.summaryIntro && (
              <p className="mt-4 border-t border-[var(--line)] pt-4 font-editorial text-xl leading-snug text-[var(--ink-soft)]">
                {edition.summaryIntro}
              </p>
            )}
          </div>
          <BriefingBar bullets={edition.briefingBullets} onSelectSection={onOpenSection} />
        </div>
      )}

      <MarketStrip quotes={quotes} exchanges={exchanges} onOpenBolsa={() => onOpenSection('bolsa')} />

      {/* Mientras más abajo, más compacto: el primer par abre con fotos grandes y el siguiente no. */}
      {rows.map((row, i) =>
        row.length === 2 ? (
          <div key={row[0].id} className="grid gap-x-10 gap-y-10 md:grid-cols-2">
            {row.map((section) => (
              <SectionBlock
                key={section.id}
                section={section}
                story={story}
                size={i === firstPair ? 'media' : 'compacta'}
                onOpenSection={onOpenSection}
              />
            ))}
          </div>
        ) : (
          <SectionBlock key={row[0].id} section={row[0]} story={story} size="completa" onOpenSection={onOpenSection} />
        ),
      )}
    </>
  );
}
