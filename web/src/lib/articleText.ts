import { foldText } from '../../../shared/text';

const normalize = (value: string) => foldText(value).replace(/\s+/g, ' ').trim();

/** Carpeta y nombre del archivo, sin tamaño ni extensión: los medios sirven la misma foto en varios tamaños. */
function imageKey(url: string): string {
  const [path] = url.split(/[?#]/);
  const parts = path.split('/').slice(-2);
  return parts.join('/').replace(/(\.[a-z]{3,4})+$/i, '');
}

/** Quita del texto la foto que ya se muestra como portada. */
export function removeRepeatedCover(html: string, coverUrl: string | null): string {
  if (!coverUrl || !html.includes('<img')) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const cover = imageKey(coverUrl);
  const repeated = [...doc.images].find((img) => imageKey(img.getAttribute('src') ?? '') === cover);
  if (!repeated) return html;
  (repeated.closest('figure') ?? repeated).remove();
  return doc.body.innerHTML;
}

/** Algunas fuentes mandan como resumen el primer párrafo de la nota: mostrarlo dos veces confunde. */
export function startsWithSnippet(html: string, snippet: string): boolean {
  const start = normalize(snippet).slice(0, 60);
  if (start.length < 20) return false;
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
  return normalize(text).slice(0, 1200).includes(start);
}

/**
 * Deja presentable el resumen que manda la fuente: llega cortado a 360 letras, a veces en mitad de una
 * palabra. Devuelve '' si no aporta nada (repite el titular o es el aviso automático de WordPress).
 */
export function tidySnippet(snippet: string, title: string): string {
  const clean = snippet.trim();
  const plain = normalize(clean);
  const plainTitle = normalize(title);
  if (plain.startsWith(plainTitle) && plain.length - plainTitle.length < 50) return '';
  if (/^la entrada .+ (primero|se publico) en /.test(plain)) return '';
  if (clean.length < 340 || /[.!?…»”")]$/.test(clean)) return clean;
  return `${clean.slice(0, clean.lastIndexOf(' ')).replace(/[\s,;:(-]+$/, '')}…`;
}

/** Ubica una frase dentro de un elemento aunque cruce negritas, enlaces o saltos de línea. */
export function findQuoteRange(container: HTMLElement, quote: string): Range | null {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const spots: Array<{ node: Text; offset: number }> = [];
  let flat = '';
  // Se compara sin espacios: entre párrafos la selección trae un salto que el HTML no tiene.
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (let offset = 0; offset < node.data.length; offset += 1) {
      if (/\s/.test(node.data[offset])) continue;
      flat += node.data[offset];
      spots.push({ node, offset });
    }
  }
  const target = quote.replace(/\s+/g, '');
  const at = target ? flat.indexOf(target) : -1;
  if (at === -1) return null;
  const first = spots[at];
  const last = spots[at + target.length - 1];
  const range = document.createRange();
  range.setStart(first.node, first.offset);
  range.setEnd(last.node, last.offset + 1);
  return range;
}
