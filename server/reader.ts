import dns from 'node:dns/promises';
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

export function isPrivateIpAddress(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!cleaned) return true;

  const ipType = net.isIP(cleaned);
  if (ipType === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true;
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }

  if (ipType === 6) {
    if (cleaned === '::' || cleaned === '::1' || /^(?:0+:){7}0*1?$/.test(cleaned)) return true;

    const mappedPrefix = cleaned.startsWith('::ffff:')
      ? '::ffff:'
      : cleaned.startsWith('0:0:0:0:0:ffff:')
        ? '0:0:0:0:0:ffff:'
        : null;
    if (mappedPrefix) {
      const rest = cleaned.slice(mappedPrefix.length);
      if (net.isIP(rest) === 4) return isPrivateIpAddress(rest);
      const hexMatch = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIpAddress(ipv4);
      }
    }

    const firstHextet = cleaned.split(':')[0] || '0';
    const firstVal = parseInt(firstHextet, 16);
    if (Number.isFinite(firstVal)) {
      // Link-local fe80::/10 and Unique Local Address fc00::/7
      if ((firstVal & 0xffc0) === 0xfe80) return true;
      if ((firstVal & 0xfe00) === 0xfc00) return true;
    }
    return false;
  }

  return false;
}

export function isSafePublicUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0].replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }

  if (net.isIP(host) !== 0) {
    return !isPrivateIpAddress(host);
  }
  return true;
}

export async function isSafePublicHost(rawUrl: string): Promise<boolean> {
  if (!isSafePublicUrl(rawUrl)) return false;
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0].replace(/\.$/, '');
  if (net.isIP(host) !== 0) {
    return !isPrivateIpAddress(host);
  }
  try {
    const addresses = await dns.lookup(host, { all: true, verbatim: true });
    if (addresses.length === 0) return false;
    return addresses.every((addr) => !isPrivateIpAddress(addr.address));
  } catch {
    return false;
  }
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

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 4;

export async function fetchCleanArticle(targetUrl: string): Promise<CleanArticle> {
  const canonicalUrl = canonicalizeUrl(targetUrl);
  const now = new Date().toISOString();

  const blockedResponse = (reason: string): CleanArticle => ({
    canonicalUrl,
    title: '',
    byline: null,
    siteName: null,
    imageUrl: null,
    contentHtml: '',
    wordCount: 0,
    readingMinutes: 1,
    blocked: true,
    blockedReason: reason,
    fetchedAt: now,
  });

  if (!isSafePublicUrl(targetUrl) || !(await isSafePublicHost(targetUrl))) {
    return blockedResponse('La dirección de esta noticia no es accesible desde el lector limpio.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'es-CL,es;q=0.9,en;q=0.7',
    };

    let currentUrl = targetUrl;
    let res: Response | null = null;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers,
      });

      if (REDIRECT_STATUSES.has(res.status)) {
        const location = res.headers.get('location');
        res.body?.cancel().catch(() => {});
        if (!location || redirects === MAX_REDIRECTS) {
          return blockedResponse(
            location
              ? 'Esta noticia realiza demasiadas redirecciones para abrirse en el lector limpio.'
              : BLOCKED_MESSAGE,
          );
        }
        let nextUrl: string;
        try {
          nextUrl = new URL(location, currentUrl).toString();
        } catch {
          return blockedResponse('La redirección de esta noticia no es accesible desde el lector limpio.');
        }
        if (!isSafePublicUrl(nextUrl) || !(await isSafePublicHost(nextUrl))) {
          return blockedResponse('La redirección de esta noticia no es accesible desde el lector limpio.');
        }
        currentUrl = nextUrl;
        continue;
      }
      break;
    }

    if (!res || !res.ok) {
      return blockedResponse(BLOCKED_MESSAGE);
    }

    const finalUrl = res.url || currentUrl;
    const html = await res.text();
    const { document } = parseHTML(html);

    const ogImg =
      document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
      document.querySelector('meta[name="twitter:image"]')?.getAttribute('content') ||
      null;
    const safeOgImage = ogImg ? toAbsoluteUrl(ogImg, finalUrl) : null;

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

    const sanitized = sanitizeArticleHtml(parsed.content, finalUrl);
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
    return blockedResponse(BLOCKED_MESSAGE);
  } finally {
    clearTimeout(timer);
  }
}
