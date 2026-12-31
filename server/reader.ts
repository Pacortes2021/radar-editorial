import net from 'node:net';
import * as cheerio from 'cheerio';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import type { CleanArticle } from '../shared/types.js';
import { canonicalizeUrl } from './scoring.js';

const ALLOWED_TAGS = new Set([
  'p', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i',
  'a', 'figure', 'img', 'figcaption', 'hr',
]);

export function isSafePublicUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }

  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return false;
    if (parts[0] === 169 && parts[1] === 254) return false;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
    if (parts[0] === 192 && parts[1] === 168) return false;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return false;
  } else if (ipType === 6) {
    if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
      return false;
    }
  }
  return true;
}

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

export async function fetchCleanArticle(targetUrl: string): Promise<CleanArticle> {
  const canonicalUrl = canonicalizeUrl(targetUrl);
  const now = new Date().toISOString();

  if (!isSafePublicUrl(targetUrl)) {
    return {
      canonicalUrl,
      title: '',
      byline: null,
      siteName: null,
      imageUrl: null,
      contentHtml: '',
      wordCount: 0,
      readingMinutes: 1,
      blocked: true,
      blockedReason: 'La dirección de esta noticia no es accesible desde el lector limpio.',
      fetchedAt: now,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(targetUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-CL,es;q=0.9,en;q=0.7',
      },
    });

    if (!res.ok) {
      return {
        canonicalUrl,
        title: '',
        byline: null,
        siteName: null,
        imageUrl: null,
        contentHtml: '',
        wordCount: 0,
        readingMinutes: 1,
        blocked: true,
        blockedReason: BLOCKED_MESSAGE,
        fetchedAt: now,
      };
    }

    const html = await res.text();
    const { document } = parseHTML(html);

    const ogImg =
      document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
      document.querySelector('meta[name="twitter:image"]')?.getAttribute('content') ||
      null;
    const safeOgImage = ogImg ? toAbsoluteUrl(ogImg, res.url || targetUrl) : null;

    const reader = new Readability(document as unknown as Document);
    const parsed = reader.parse();

    if (!parsed || !parsed.content) {
      return {
        canonicalUrl,
        title: document.title || '',
        byline: null,
        siteName: null,
        imageUrl: safeOgImage,
        contentHtml: '',
        wordCount: 0,
        readingMinutes: 1,
        blocked: true,
        blockedReason: BLOCKED_MESSAGE,
        fetchedAt: now,
      };
    }

    const sanitized = sanitizeArticleHtml(parsed.content, res.url || targetUrl);
    const wordCount = sanitized.text ? sanitized.text.split(/\s+/).filter(Boolean).length : 0;

    if (sanitized.text.length < 220 || wordCount < 40) {
      return {
        canonicalUrl,
        title: parsed.title || document.title || '',
        byline: parsed.byline || null,
        siteName: parsed.siteName || null,
        imageUrl: safeOgImage,
        contentHtml: '',
        wordCount,
        readingMinutes: 1,
        blocked: true,
        blockedReason: BLOCKED_MESSAGE,
        fetchedAt: now,
      };
    }

    return {
      canonicalUrl,
      title: parsed.title || document.title || '',
      byline: parsed.byline || null,
      siteName: parsed.siteName || null,
      imageUrl: safeOgImage,
      contentHtml: sanitized.html,
      wordCount,
      readingMinutes: Math.max(1, Math.ceil(wordCount / 210)),
      blocked: false,
      blockedReason: null,
      fetchedAt: now,
    };
  } catch {
    return {
      canonicalUrl,
      title: '',
      byline: null,
      siteName: null,
      imageUrl: null,
      contentHtml: '',
      wordCount: 0,
      readingMinutes: 1,
      blocked: true,
      blockedReason: BLOCKED_MESSAGE,
      fetchedAt: now,
    };
  } finally {
    clearTimeout(timer);
  }
}
