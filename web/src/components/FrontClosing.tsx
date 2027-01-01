import { Check, ChevronRight } from 'lucide-react';
import type { SectionId } from '../../../shared/types';
import { SECTION_META } from '../lib/sections';

interface FrontClosingProps {
  read: number;
  total: number;
  /** Cuántas quedan sin leer en cada sección, más allá de la portada. */
  unread: Array<{ id: SectionId; count: number }>;
  onMarkAllRead: () => void;
  onOpenSection: (section: SectionId) => void;
}

/** El final del diario: la portada se puede terminar, y después seguir solo si dan ganas. */
export function FrontClosing({ read, total, unread, onMarkAllRead, onOpenSection }: FrontClosingProps) {
  const left = total - read;
  const more = unread.filter((s) => s.count > 0);

  if (left > 0) {
    return (
      <section
        aria-label="Fin de la portada"
        className="flex flex-col items-center gap-2 border-t-2 border-[var(--ink)] pt-8 pb-4 text-center"
      >
        <p className="font-editorial text-[1.75rem] leading-tight text-[var(--ink)]">Hasta aquí la portada</p>
        <p className="max-w-md text-[15px] leading-relaxed text-[var(--ink-soft)]">
          {left === 1 ? 'Te queda una noticia sin leer.' : `Te quedan ${left} noticias sin leer.`} Si con los
          titulares te basta, ciérrala y listo.
        </p>
        <button
          type="button"
          onClick={onMarkAllRead}
          className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--ink)] px-5 text-sm font-semibold text-[var(--paper)] transition-opacity hover:opacity-90"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          Marcar la portada como leída
        </button>
      </section>
    );
  }

  return (
    <section aria-labelledby="al-dia" className="border-t-2 border-[var(--ink)] pt-8 pb-4">
      <div className="text-center">
        <h2 id="al-dia" className="font-editorial text-4xl leading-tight text-[var(--ink)]">
          Estás al día
        </h2>
        <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--ink-soft)]">
          Terminaste las {total} noticias de la portada.
          {more.length > 0 && ' Si quieres seguir, esto es lo que queda por sección:'}
        </p>
      </div>
      {more.length > 0 && (
        <ul className="mx-auto mt-4 max-w-3xl gap-x-8 sm:grid sm:grid-cols-2 lg:grid-cols-3">
          {more.map(({ id, count }) => (
            <li key={id} className="border-t border-[var(--line)]">
              <button
                type="button"
                onClick={() => onOpenSection(id)}
                className="group flex min-h-12 w-full items-center justify-between gap-2 py-2 text-left text-sm"
              >
                <span className="font-semibold" style={{ color: SECTION_META[id].color }}>
                  {SECTION_META[id].shortLabel}
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--ink-soft)] tabular-nums group-hover:text-[var(--ink)]">
                  {count} sin leer
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
