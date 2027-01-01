import type { RadarItem, SavedArticle } from '../../../shared/types';

/**
 * El servidor guarda en un solo texto las notas propias y las frases subrayadas
 * (líneas `> "frase"`). Aquí se separan para mostrarlas y editarlas por su lado.
 */
export interface ParsedNotes {
  text: string;
  quotes: string[];
}

/** Forma en que se guarda el texto propio; sirve para saber si de verdad cambió. */
export function cleanNoteText(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

export function parseNotes(notes: string): ParsedNotes {
  const quotes: string[] = [];
  const own: string[] = [];
  for (const line of notes.split('\n')) {
    const quote = line.trim().match(/^>\s*(.*)$/)?.[1];
    if (quote === undefined) {
      own.push(line);
      continue;
    }
    const clean = quote.replace(/^["“](.*)["”]$/, '$1').trim();
    if (clean) quotes.push(clean);
  }
  return { text: cleanNoteText(own.join('\n')), quotes: [...new Set(quotes)] };
}

export function composeNotes({ text, quotes }: ParsedNotes): string {
  return [cleanNoteText(text), ...quotes.map((quote) => `> "${quote}"`)].filter(Boolean).join('\n\n');
}

/**
 * Une lo escrito aquí con lo que haya guardado el otro dispositivo desde que se cargó la página:
 * nunca descarta texto ajeno, a lo más lo deja a continuación.
 */
export function mergeNoteText(base: string, latest: string, draft: string): string {
  if (!latest || latest === base || draft.includes(latest)) return draft;
  return draft.trim() ? `${draft.trim()}\n\n${latest}` : latest;
}

function youtubeVideoId(url: string): string | null {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname === 'youtu.be') return pathname.slice(1) || null;
    if (!/(^|\.)youtube\.com$/.test(hostname)) return null;
    return searchParams.get('v') ?? pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Medio original';
  }
}

export function savedDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Una guardada con la forma que espera el lector, para leerla dentro de la app. */
export function savedToItem(saved: SavedArticle): RadarItem {
  const videoId = youtubeVideoId(saved.url);
  return {
    id: saved.itemId ?? saved.id,
    editionId: '',
    section: saved.section,
    canonicalUrl: saved.url,
    url: saved.url,
    title: saved.title,
    titleEs: null,
    imageUrl: saved.imageUrl,
    sources: [{ feedId: 'guardada', label: siteName(saved.url), url: saved.url, section: saved.section }],
    rawSnippet: saved.summarySimpleEs,
    summarySimpleEs: null,
    whyItMattersEs: null,
    keyTakeawayEs: null,
    tags: [],
    ruleScore: 0,
    aiScore: null,
    finalScore: 0,
    isFeatured: false,
    isRead: false,
    mediaType: videoId ? 'video' : 'article',
    videoId,
    readingMinutes: 1,
    publishedAt: null,
    createdAt: saved.createdAt,
  };
}
