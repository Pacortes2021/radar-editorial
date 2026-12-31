import { Zap } from 'lucide-react';
import type { BriefingBullet, SectionId } from '../../../shared/types';
import { SECTION_META } from '../lib/sections';

interface BriefingBarProps {
  bullets: BriefingBullet[];
  onSelectSection: (section: SectionId) => void;
}

export function BriefingBar({ bullets, onSelectSection }: BriefingBarProps) {
  if (bullets.length === 0) return null;

  const gridCols = bullets.length === 6 ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-5';

  return (
    <section
      aria-label={`Las ${bullets.length} claves de hoy`}
      className="rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            <Zap className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-sm font-bold tracking-tight text-[var(--ink)]">
            Las {bullets.length} claves de hoy en 30 segundos
          </h2>
        </div>
        <span className="hidden text-xs text-[var(--ink-soft)] sm:inline">
          Haz clic en una clave para ir a esa sección
        </span>
      </div>

      <div className={`grid gap-3 ${gridCols}`}>
        {bullets.map((b, i) => {
          const meta = SECTION_META[b.section] ?? SECTION_META.actualidad;
          return (
            <button
              key={`${b.section}-${i}`}
              type="button"
              onClick={() => onSelectSection(b.section)}
              className="group flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-3.5 text-left transition hover:border-[var(--accent)] hover:bg-[var(--paper-elevated)]"
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
                    {meta.shortLabel}
                  </span>
                </div>
                <p className="text-xs font-semibold leading-snug text-[var(--ink)] group-hover:text-[var(--accent)]">
                  {b.headline}
                </p>
                <p className="text-[11px] leading-relaxed text-[var(--ink-soft)] line-clamp-3">
                  {b.summary}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
