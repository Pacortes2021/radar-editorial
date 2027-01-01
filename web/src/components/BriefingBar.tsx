import type { BriefingBullet, SectionId } from '../../../shared/types';
import { SECTION_META } from '../lib/sections';

interface BriefingBarProps {
  bullets: BriefingBullet[];
  onSelectSection: (section: SectionId) => void;
}

export function BriefingBar({ bullets, onSelectSection }: BriefingBarProps) {
  if (bullets.length === 0) return null;
  const title = bullets.length === 1 ? 'La clave del día' : `Las ${bullets.length} claves en 30 segundos`;

  return (
    <section aria-labelledby="claves-titulo">
      <h2 id="claves-titulo" className="font-editorial text-[1.75rem] leading-tight text-[var(--ink)]">
        {title}
      </h2>
      <ul className="mt-2 sm:grid sm:grid-cols-2 sm:gap-x-8 lg:block">
        {bullets.map((b, i) => {
          const meta = SECTION_META[b.section] ?? SECTION_META.actualidad;
          return (
            <li key={`${b.section}-${i}`} className="border-t border-[var(--line)]">
              <button
                type="button"
                onClick={() => onSelectSection(b.section)}
                title={`Ir a ${meta.shortLabel}`}
                className="group block w-full py-2.5 text-left"
              >
                <span className="block text-xs font-semibold" style={{ color: meta.color }}>
                  {meta.shortLabel}
                </span>
                <span className="mt-0.5 block text-[15px] leading-snug font-semibold text-[var(--ink)] transition-colors group-hover:text-[var(--accent)]">
                  {b.headline}
                </span>
                <span className="mt-0.5 block text-sm leading-snug text-[var(--ink-soft)]">{b.summary}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
