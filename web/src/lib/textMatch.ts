import { foldText } from '../../../shared/text';

export interface TextSegment {
  text: string;
  hit: boolean;
}

interface Range {
  start: number;
  end: number;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

export function searchTerms(query: string): string[] {
  return [...new Set(foldText(query).split(/\s+/).filter(Boolean))];
}

/** ¿Aparecen todas las palabras buscadas, en cualquier orden y sin importar tildes? */
export function matchesAllTerms(text: string, query: string): boolean {
  const folded = foldText(text);
  return searchTerms(query).every((term) => folded.includes(term));
}

/**
 * Al quitar tildes el texto puede cambiar de largo ("é" descompuesta son dos caracteres), así que
 * se guarda de qué posición del original salió cada carácter plegado.
 */
function foldWithPositions(text: string): { folded: string; positions: number[] } {
  let folded = '';
  const positions: number[] = [];
  let index = 0;
  for (const char of text) {
    const plain = foldText(char);
    for (let i = 0; i < plain.length; i += 1) positions.push(index);
    folded += plain;
    index += char.length;
  }
  return { folded, positions };
}

function findRanges(text: string, query: string): Range[] {
  const { folded, positions } = foldWithPositions(text);
  const ranges: Range[] = [];

  for (const term of searchTerms(query)) {
    for (let at = folded.indexOf(term); at !== -1; at = folded.indexOf(term, at + term.length)) {
      const stop = at + term.length;
      // Las palabras muy cortas ("ia", "de") solo cuentan enteras; si no, se pintaría media página.
      const insideWord =
        WORD_CHAR.test(folded[at - 1] ?? '') || WORD_CHAR.test(folded[stop] ?? '');
      if (term.length <= 2 && insideWord) continue;

      // El final es donde empieza el siguiente carácter visible: incluye las tildes sueltas.
      let next = stop;
      while (next < positions.length && positions[next] === positions[stop - 1]) next += 1;
      ranges.push({ start: positions[at], end: positions[next] ?? text.length });
    }
  }

  ranges.sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

export function splitMatches(text: string, query: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const { start, end } of findRanges(text, query)) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), hit: false });
    segments.push({ text: text.slice(start, end), hit: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), hit: false });
  return segments;
}

/** Trozo del texto alrededor de la primera coincidencia, o null si no hay ninguna. */
export function matchExcerpt(text: string, query: string, maxLength = 170): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  const [first] = findRanges(clean, query);
  if (!first) return null;

  // La coincidencia debe quedar en las primeras líneas: los resultados muestran solo dos.
  let start = 0;
  if (first.start > 60) {
    start = clean.indexOf(' ', first.start - 40) + 1;
    if (start === 0 || start > first.start) start = first.start;
  }
  let end = Math.min(clean.length, start + maxLength);
  if (end < clean.length) end = Math.max(clean.lastIndexOf(' ', end), first.end);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}
