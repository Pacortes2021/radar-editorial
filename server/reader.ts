import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import * as cheerio from 'cheerio';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import type { CleanArticle } from '../shared/types.js';
import { SafeFetchError, safeFetch, type SafeFetchOptions, type SafeResponse } from './safe-fetch.js';
import { canonicalizeUrl } from './scoring.js';

const ALLOWED_TAGS = new Set([
  'p', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i',
  'a', 'figure', 'img', 'figcaption', 'hr', 'br',
]);

function toAbsoluteUrl(maybeRelative: string | undefined, baseUrl: string): string | null {
  if (!maybeRelative) return null;
  const trimmed = maybeRelative.trim();
  if (!trimmed || /^javascript:/i.test(trimmed) || /^data:/i.test(trimmed)) return null;
  try {
    const abs = new URL(trimmed, baseUrl);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return null;
    return abs.toString();
  } catch {
    return null;
  }
}

export function sanitizeArticleHtml(rawHtml: string, baseUrl: string): { html: string; text: string } {
  const $ = cheerio.load(`<div id="radar-root">${rawHtml}</div>`);
  const root = $('#radar-root');

  root.find('script, style, iframe, object, embed, form, input, button, nav, aside, svg, noscript').remove();

  root.find('*').each((_, el) => {
    const node = $(el);
    const tag = (el.type === 'tag' ? el.tagName : '').toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      node.replaceWith(node.contents());
      return;
    }

    const attrs = el.type === 'tag' ? Object.keys(el.attribs ?? {}) : [];
    for (const attr of attrs) {
      const lower = attr.toLowerCase();
      if (tag === 'a' && lower === 'href') {
        const abs = toAbsoluteUrl(node.attr('href'), baseUrl);
        if (abs) {
          node.attr('href', abs);
          node.attr('target', '_blank');
          node.attr('rel', 'noreferrer');
        } else {
          node.removeAttr('href');
        }
        continue;
      }
      if (tag === 'img' && (lower === 'src' || lower === 'alt')) {
        if (lower === 'src') {
          const abs = toAbsoluteUrl(node.attr('src'), baseUrl);
          if (abs) {
            node.attr('src', abs);
            node.attr('loading', 'lazy');
          } else {
            node.remove();
            return;
          }
        }
        continue;
      }
      node.removeAttr(attr);
    }
  });

  // Remove empty paragraphs
  root.find('p').each((_, el) => {
    if (!$(el).text().replace(/\s+/g, '').trim() && $(el).find('img').length === 0) {
      $(el).remove();
    }
  });

  return {
    html: (root.html() ?? '').trim(),
    text: root.text().replace(/\s+/g, ' ').trim(),
  };
}

const BLOCKED_MESSAGE =
  'Este medio limita la lectura completa fuera de su web (suscripción o protección). Puedes leer el resumen de arriba o abrir la nota original.';

const DOWNLOAD_MESSAGES: Partial<Record<SafeFetchError['reason'], string>> = {
  'unsafe-address': 'La dirección de esta noticia no es accesible desde el lector limpio.',
  'unsafe-redirect': 'La redirección de esta noticia no es accesible desde el lector limpio.',
  'too-many-redirects': 'Esta noticia realiza demasiadas redirecciones para abrirse en el lector limpio.',
  timeout: 'Este medio tardó demasiado en responder. Prueba de nuevo o abre la nota original.',
};

const DOWNLOAD_TIMEOUT_MS = 12_000;
const PARSE_TIMEOUT_MS = 6_000;

export type ExtractedArticle = Omit<CleanArticle, 'canonicalUrl' | 'fetchedAt'>;

function blockedArticle(reason: string, partial: Partial<ExtractedArticle> = {}): ExtractedArticle {
  return {
    title: '',
    byline: null,
    siteName: null,
    imageUrl: null,
    contentHtml: '',
    wordCount: 0,
    readingMinutes: 1,
    ...partial,
    blocked: true,
    blockedReason: reason,
  };
}

/** Saca el texto de la noticia. Puede tardar mucho con páginas enormes: desde el servidor, usar `extractInWorker`. */
export function extractArticle(html: string, finalUrl: string): ExtractedArticle {
  const { document } = parseHTML(html);

  const ogImg =
    document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
    document.querySelector('meta[name="twitter:image"]')?.getAttribute('content') ||
    undefined;
  // Google News pone su propio logo como imagen de todas las noticias.
  const imageUrl = new URL(finalUrl).hostname === 'news.google.com' ? null : toAbsoluteUrl(ogImg, finalUrl);
  const pageTitle = document.title || '';

  const parsed = new Readability(document as unknown as Document).parse();
  if (!parsed || !parsed.content) {
    return blockedArticle(BLOCKED_MESSAGE, { title: pageTitle, imageUrl });
  }

  const sanitized = sanitizeArticleHtml(parsed.content, finalUrl);
  const wordCount = sanitized.text ? sanitized.text.split(/\s+/).filter(Boolean).length : 0;
  const details = {
    title: parsed.title || pageTitle,
    byline: parsed.byline || null,
    siteName: parsed.siteName || null,
    imageUrl,
    wordCount,
  };
  if (sanitized.text.length < 220 || wordCount < 40) {
    return blockedArticle(BLOCKED_MESSAGE, details);
  }

  return {
    ...details,
    contentHtml: sanitized.html,
    readingMinutes: Math.max(1, Math.ceil(wordCount / 210)),
    blocked: false,
    blockedReason: null,
  };
}

let parserWorker: Worker | null = null;
let lastExtraction: Promise<unknown> = Promise.resolve();

/**
 * Procesa las páginas en otro hilo, de a una, y lo corta si se demora: hay páginas de 1 MB que toman medio
 * minuto y, en el hilo principal, dejarían toda la app detenida.
 */
function extractInWorker(html: string, finalUrl: string): Promise<ExtractedArticle> {
  const extraction = lastExtraction.then(() => runExtraction(html, finalUrl));
  lastExtraction = extraction.catch(() => {});
  return extraction;
}

function startParserWorker(): Worker {
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const worker = new Worker(new URL(`./reader-worker.${extension}`, import.meta.url), {
    resourceLimits: { maxOldGenerationSizeMb: 512 },
  });
  // Sin este aviso, un error del hilo mientras nadie lo espera cerraría el servidor.
  worker.on('error', () => {});
  worker.once('exit', () => {
    if (parserWorker === worker) parserWorker = null;
  });
  return worker;
}

async function runExtraction(html: string, finalUrl: string): Promise<ExtractedArticle> {
  const worker = (parserWorker ??= startParserWorker());
  worker.ref();
  worker.postMessage({ html, finalUrl });
  try {
    const [article] = await once(worker, 'message', { signal: AbortSignal.timeout(PARSE_TIMEOUT_MS) });
    worker.unref();
    return article as ExtractedArticle;
  } catch (err) {
    parserWorker = null;
    void worker.terminate();
    throw err;
  }
}

/** No se pudo llegar al medio: puede ser la conexión de este computador, así que no cuenta como bloqueo. */
export class ArticleUnreachableError extends Error {
  constructor() {
    super('No pudimos conectar con este medio. Revisa tu conexión a internet y prueba de nuevo.');
    this.name = 'ArticleUnreachableError';
  }
}

async function downloadPage(url: string, options: SafeFetchOptions): Promise<SafeResponse | string> {
  try {
    return await safeFetch(url, {
      timeoutMs: DOWNLOAD_TIMEOUT_MS,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-CL,es;q=0.9,en;q=0.7',
      },
      ...options,
    });
  } catch (err) {
    if (err instanceof SafeFetchError) return DOWNLOAD_MESSAGES[err.reason] ?? BLOCKED_MESSAGE;
    throw new ArticleUnreachableError();
  }
}

export async function fetchCleanArticle(targetUrl: string, options: SafeFetchOptions = {}): Promise<CleanArticle> {
  const page = await downloadPage(targetUrl, options);
  let article: ExtractedArticle;
  if (typeof page === 'string') {
    article = blockedArticle(page);
  } else if (!page.ok) {
    article = blockedArticle(BLOCKED_MESSAGE);
  } else {
    article = await extractInWorker(page.text, page.url).catch(() => blockedArticle(BLOCKED_MESSAGE));
  }
  return { canonicalUrl: canonicalizeUrl(targetUrl), ...article, fetchedAt: new Date().toISOString() };
}
