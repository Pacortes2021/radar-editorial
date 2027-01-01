import type { SectionId } from '../../../shared/types';

export const SECTION_LIST: SectionId[] = [
  'actualidad',
  'bolsa',
  'economia',
  'tecnologia',
  'ciencia',
  'entretenimiento',
];

/** Los colores de sección viven en styles.css (--sec-*), con su versión clara y oscura. */
export const SECTION_META: Record<
  SectionId,
  {
    label: string;
    shortLabel: string;
    /** Para usar en style: color del texto, filete o punto de la sección. */
    color: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  actualidad: {
    label: 'Actualidad (Chile y Mundo)',
    shortLabel: 'Actualidad',
    color: 'var(--sec-actualidad)',
    badgeClass: 'bg-[var(--sec-actualidad)]/12 text-[var(--sec-actualidad)]',
    dotClass: 'bg-[var(--sec-actualidad)]',
  },
  bolsa: {
    label: 'Bolsa y Mercados',
    shortLabel: 'Bolsa',
    color: 'var(--sec-bolsa)',
    badgeClass: 'bg-[var(--sec-bolsa)]/12 text-[var(--sec-bolsa)]',
    dotClass: 'bg-[var(--sec-bolsa)]',
  },
  economia: {
    label: 'Economía y Finanzas',
    shortLabel: 'Economía',
    color: 'var(--sec-economia)',
    badgeClass: 'bg-[var(--sec-economia)]/12 text-[var(--sec-economia)]',
    dotClass: 'bg-[var(--sec-economia)]',
  },
  tecnologia: {
    label: 'Tecnología e IA',
    shortLabel: 'Tecnología e IA',
    color: 'var(--sec-tecnologia)',
    badgeClass: 'bg-[var(--sec-tecnologia)]/12 text-[var(--sec-tecnologia)]',
    dotClass: 'bg-[var(--sec-tecnologia)]',
  },
  ciencia: {
    label: 'Ciencia y Salud',
    shortLabel: 'Ciencia y Salud',
    color: 'var(--sec-ciencia)',
    badgeClass: 'bg-[var(--sec-ciencia)]/12 text-[var(--sec-ciencia)]',
    dotClass: 'bg-[var(--sec-ciencia)]',
  },
  entretenimiento: {
    label: 'Cultura, Juegos y Deportes',
    shortLabel: 'Cultura y Deportes',
    color: 'var(--sec-entretenimiento)',
    badgeClass: 'bg-[var(--sec-entretenimiento)]/12 text-[var(--sec-entretenimiento)]',
    dotClass: 'bg-[var(--sec-entretenimiento)]',
  },
};

export function formatRelativeTime(isoDate: string | null): string {
  if (!isoDate) return 'Reciente';
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return 'Reciente';
  const diffMin = Math.max(1, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `Hace ${diffHrs} h`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return 'Ayer';
  if (diffDays < 7) return `Hace ${diffDays} días`;
  const date = new Date(ms);
  return date.toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const }),
  });
}
