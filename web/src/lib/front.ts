import type { RadarEdition, RadarItem, SectionId } from '../../../shared/types';
import { foldText } from '../../../shared/text';
import { tidySnippet } from './articleText';

export interface FrontSection {
  id: SectionId;
  /** Lo que se muestra en la portada. */
  items: RadarItem[];
  /** Todo lo que trae la sección en esta edición. */
  total: number;
}

export interface FrontPage {
  hero: RadarItem | null;
  sections: FrontSection[];
  /** Noticias de la portada en el orden en que se ven. */
  items: RadarItem[];
}

export type Composition = 'sola' | 'columnas' | 'lista';

/**
 * La portada no depende de qué está leído: así el progreso tiene un final
 * y las noticias no cambian de lugar mientras lees.
 */
export function buildFrontPage(
  items: RadarItem[],
  sectionOrder: SectionId[],
  storiesPerSection: number,
): FrontPage {
  const perSection = Math.max(1, Math.round(storiesPerSection) || 1);
  // Sin una destacada elegida al curar, abre con foto si alguna de las mejores la trae.
  const hero =
    items.find((it) => it.isFeatured) ??
    items.slice(0, 6).find((it) => it.imageUrl && it.mediaType === 'article') ??
    items[0] ??
    null;
  const sections: FrontSection[] = [];
  for (const id of sectionOrder) {
    const all = items.filter((it) => it.section === id);
    const shown = all.filter((it) => it.id !== hero?.id).slice(0, perSection);
    if (shown.length > 0) sections.push({ id, items: shown, total: all.length });
  }
  return { hero, sections, items: [...(hero ? [hero] : []), ...sections.flatMap((s) => s.items)] };
}

/** Saca de la portada lo que se pidió ocultar, sin traer reemplazos: la siguiente pasa a ser la principal. */
export function withoutHidden(front: FrontPage, hidden: ReadonlySet<string>): FrontPage {
  const items = front.items.filter((it) => !hidden.has(it.id));
  const hero = items[0] ?? null;
  const sections = front.sections
    .map((s) => ({ ...s, items: s.items.filter((it) => !hidden.has(it.id) && it.id !== hero?.id) }))
    .filter((s) => s.items.length > 0);
  return { hero, sections, items };
}

/** Alterna una sección a todo el ancho con dos en paralelo; no deja una suelta si puede evitarlo. */
export function arrangeSections<T>(sections: T[]): T[][] {
  const rows: T[][] = [];
  let rest = sections;
  while (rest.length > 0) {
    const pair = rows.length > 0 && rest.length >= 2 && (rows.at(-1)!.length === 1 || rest.length === 2);
    const size = pair ? 2 : 1;
    rows.push(rest.slice(0, size));
    rest = rest.slice(size);
  }
  return rows;
}

/** Hasta dos acompañantes caben en columnas con su foto; con más, pasan a lista con miniatura. */
export function pickComposition(count: number): Composition {
  if (count <= 1) return 'sola';
  return count <= 3 ? 'columnas' : 'lista';
}

/** El resumen, salvo que solo repita el titular (pasa con las noticias que llegan por Google News). */
export function getSummary(item: RadarItem): string | null {
  if (item.summarySimpleEs) return item.summarySimpleEs;
  const normalize = (text: string) => foldText(text).replace(/[^a-z0-9]+/g, ' ').trim();
  const title = normalize(item.title);
  const snippet = normalize(item.rawSnippet);
  if (!snippet || (title && snippet.startsWith(title))) return null;
  return tidySnippet(item.rawSnippet, item.title) || null;
}

/** Ignora tildes y mayúsculas, y exige todas las palabras en cualquier orden. */
export function matchesQuery(item: RadarItem, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = foldText(
    [
      item.titleEs,
      item.title,
      item.summarySimpleEs,
      item.rawSnippet,
      ...item.tags,
      ...item.sources.map((s) => s.label),
    ]
      .filter(Boolean)
      .join(' '),
  );
  return words.every((word) => haystack.includes(word));
}

export function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

/** "jueves 31 de diciembre", con el año solo si hace falta para no confundirse. */
export function formatDay(dateKey: string, withYear = false): string {
  const date = parseDateKey(dateKey);
  const weekday = date.toLocaleDateString('es-CL', { weekday: 'long' });
  const day = date.toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' as const } : {}),
  });
  return `${weekday} ${day}`;
}

export interface EditionDay {
  /** Cuántos días atrás se armó; 0 es hoy. */
  daysAgo: number;
  /** "de hoy, viernes 1 de enero", "de ayer, jueves 31 de diciembre", "del lunes 28 de diciembre". */
  phrase: string;
}

export function describeEditionDay(edition: Pick<RadarEdition, 'dateKey'>, todayKey: string): EditionDay {
  const daysAgo = Math.round(
    (parseDateKey(todayKey).getTime() - parseDateKey(edition.dateKey).getTime()) / 86_400_000,
  );
  if (daysAgo === 0) return { daysAgo, phrase: `de hoy, ${formatDay(edition.dateKey)}` };
  if (daysAgo === 1) return { daysAgo, phrase: `de ayer, ${formatDay(edition.dateKey)}` };
  return { daysAgo, phrase: `del ${formatDay(edition.dateKey, daysAgo > 300)}` };
}
