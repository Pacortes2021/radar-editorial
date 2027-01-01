import { XMLParser } from 'fast-xml-parser';
import type { CollectorFeedStatus, FeedConfig, RawCollectedItem } from '../../shared/types.js';
import { safeFetch, type SafeFetchOptions } from '../safe-fetch.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  processEntities: false,
});

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  uuml: 'ü',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  Uuml: 'Ü',
  iexcl: '¡',
  iquest: '¿',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  laquo: '«',
  raquo: '»',
  mdash: '—',
  ndash: '–',
  hellip: '…',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}

export function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') {
    if (raw && typeof raw === 'object' && '#text' in raw) {
      return cleanText((raw as Record<string, unknown>)['#text']);
    }
    return '';
  }
  // Cada expresión avanza sin volver atrás: con etiquetas sin cerrar, una fuente de 3 MB detenía la app por minutos.
  const withoutCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)/g, '$1');
  const decodedOnce = decodeHtmlEntities(withoutCdata);
  const stripped = decodedOnce
    .replace(/<script[\s\S]*?(?:<\/script>|$)/gi, ' ')
    .replace(/<style[\s\S]*?(?:<\/style>|$)/gi, ' ')
    .replace(/<[^<>]+>/g, ' ');
  return decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function safeIsoDate(raw: unknown): string | undefined {
  const txt = cleanText(raw);
  if (!txt) return undefined;
  const ms = Date.parse(txt);
  if (!Number.isFinite(ms)) return undefined;
  return new Date(ms).toISOString();
}

function isUsableImageUrl(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string') return false;
  const url = decodeHtmlEntities(candidate.trim());
  if (!/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase();
  if (
    lower.includes('1x1') ||
    lower.includes('pixel') ||
    lower.includes('tracking') ||
    lower.includes('doubleclick') ||
    lower.includes('spacer') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.svg')
  ) {
    return false;
  }
  return true;
}

function pickBestMediaUrl(node: unknown): string | null {
  const items = asArray(node);
  let bestUrl: string | null = null;
  let bestWidth = -1;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const url = decodeHtmlEntities(String(obj['@_url'] ?? obj['@_href'] ?? '').trim());
    const type = String(obj['@_type'] ?? '').toLowerCase();
    const medium = String(obj['@_medium'] ?? '').toLowerCase();
    if (!isUsableImageUrl(url)) continue;
    if (type && !type.startsWith('image/') && medium !== 'image') continue;
    if (medium === 'video' || type.startsWith('video/')) continue;
    const width = Number(obj['@_width'] ?? 0) || 0;
    if (width >= bestWidth) {
      bestWidth = width;
      bestUrl = url;
    }
  }
  return bestUrl;
}

export function extractImageUrl(entry: Record<string, unknown>, rawHtml = ''): string | null {
  const fromMediaContent = pickBestMediaUrl(entry['media:content']);
  if (fromMediaContent) return fromMediaContent;

  const mediaGroup = entry['media:group'] as Record<string, unknown> | undefined;
  if (mediaGroup) {
    const fromGroup =
      pickBestMediaUrl(mediaGroup['media:thumbnail']) || pickBestMediaUrl(mediaGroup['media:content']);
    if (fromGroup) return fromGroup;
  }

  const fromThumb = pickBestMediaUrl(entry['media:thumbnail']);
  if (fromThumb) return fromThumb;

  const enclosures = asArray(entry.enclosure);
  for (const enc of enclosures) {
    if (!enc || typeof enc !== 'object') continue;
    const obj = enc as Record<string, unknown>;
    const url = decodeHtmlEntities(String(obj['@_url'] ?? '').trim());
    const type = String(obj['@_type'] ?? '').toLowerCase();
    if (isUsableImageUrl(url) && (type.startsWith('image/') || /\.(jpe?g|png|webp)(\?|$)/i.test(url))) {
      return url;
    }
  }

  const decodedHtml = decodeHtmlEntities(rawHtml);
  const imgMatches = decodedHtml.matchAll(/<img[^<>]+src=["']([^"']+)["'][^<>]*>/gi);
  for (const match of imgMatches) {
    const src = decodeHtmlEntities(match[1]);
    if (isUsableImageUrl(src)) return src;
  }

  return null;
}

function extractAtomLink(linkField: unknown): string {
  const list = asArray(linkField);
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) return item.trim();
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const href = String(obj['@_href'] ?? '').trim();
      const rel = String(obj['@_rel'] ?? 'alternate').trim();
      if (href && rel === 'alternate') return href;
    }
  }
  for (const item of list) {
    if (item && typeof item === 'object') {
      const href = String((item as Record<string, unknown>)['@_href'] ?? '').trim();
      if (href) return href;
    }
  }
  return '';
}

function extractYoutubeVideoId(entry: Record<string, unknown>, url: string): string | null {
  const rawId = cleanText(entry['yt:videoId']);
  if (/^[a-zA-Z0-9_-]{11}$/.test(rawId)) return rawId;
  const watchMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (watchMatch) return watchMatch[1];
  const shortMatch = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (shortMatch) return shortMatch[1];
  return null;
}

function parseGoogleNewsTitleAndOutlet(
  title: string,
  fallbackOutlet: string,
  entrySource?: unknown,
): { title: string; outlet: string } {
  const explicitSource = cleanText(entrySource);
  const parts = title.split(' - ');
  if (parts.length >= 2) {
    const maybeOutlet = parts[parts.length - 1].trim();
    if (maybeOutlet.length >= 2 && maybeOutlet.length <= 45) {
      return {
        title: parts.slice(0, -1).join(' - ').trim(),
        outlet: explicitSource || maybeOutlet,
      };
    }
  }
  return { title, outlet: explicitSource || fallbackOutlet };
}

export function parseFeedXml(
  xml: string,
  feed: FeedConfig,
  maxItemsPerFeed = 10,
): RawCollectedItem[] {
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const out: RawCollectedItem[] = [];
  const isGoogleNews = feed.url.includes('news.google.com/rss');
  const isYoutube = Boolean(feed.isYoutube || feed.url.includes('youtube.com/feeds/videos.xml'));
  const cap = isYoutube ? Math.min(5, maxItemsPerFeed) : maxItemsPerFeed;

  const rssChannel = (parsed.rss as Record<string, unknown> | undefined)?.channel as
    | Record<string, unknown>
    | undefined;
  if (rssChannel?.item) {
    for (const entry of asArray(rssChannel.item as Record<string, unknown>[])) {
      if (out.length >= cap) break;
      const rawTitle = cleanText(entry.title);
      const url = cleanText(entry.link);
      if (!rawTitle || !url) continue;
      if (/\/apuestas\//i.test(url)) continue;

      const rawDesc = typeof entry.description === 'string' ? entry.description : '';
      const rawContent = typeof entry['content:encoded'] === 'string' ? entry['content:encoded'] : '';
      const snippet = cleanText(rawDesc || rawContent).slice(0, 360);
      const imageUrl = extractImageUrl(entry, `${rawDesc} ${rawContent}`);
      const publishedAt = safeIsoDate(entry.pubDate || entry['dc:date']);

      const normalized = isGoogleNews
        ? parseGoogleNewsTitleAndOutlet(rawTitle, feed.name, entry.source)
        : { title: rawTitle, outlet: feed.name };

      out.push({
        url,
        title: normalized.title,
        snippet: snippet === normalized.title ? '' : snippet,
        imageUrl,
        section: feed.section,
        mediaType: 'article',
        videoId: null,
        publishedAt,
        source: {
          feedId: feed.id,
          label: normalized.outlet,
          url,
          section: feed.section,
          isTopic: feed.isTopic,
        },
      });
    }
    return out;
  }

  const atomFeed = parsed.feed as Record<string, unknown> | undefined;
  if (atomFeed?.entry) {
    for (const entry of asArray(atomFeed.entry as Record<string, unknown>[])) {
      if (out.length >= cap) break;
      const title = cleanText(entry.title);
      const url = extractAtomLink(entry.link);
      if (!title || !url) continue;

      const mediaGroup = entry['media:group'] as Record<string, unknown> | undefined;
      const ytVideoId = isYoutube ? extractYoutubeVideoId(entry, url) : null;
      const mediaDesc = mediaGroup ? cleanText(mediaGroup['media:description']) : '';
      const rawSummary = typeof entry.summary === 'string' ? entry.summary : '';
      const rawContent = typeof entry.content === 'string' ? entry.content : '';
      const snippet = (mediaDesc || cleanText(entry.summary || entry.content)).slice(0, 360);
      const imageUrl =
        extractImageUrl(entry, `${rawSummary} ${rawContent}`) ||
        (ytVideoId ? `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg` : null);
      const publishedAt = safeIsoDate(entry.published || entry.updated);

      out.push({
        url,
        title,
        snippet,
        imageUrl,
        section: feed.section,
        mediaType: ytVideoId ? 'video' : 'article',
        videoId: ytVideoId,
        publishedAt,
        source: {
          feedId: feed.id,
          label: feed.name,
          url,
          section: feed.section,
          isTopic: feed.isTopic,
          isYoutube: Boolean(ytVideoId || isYoutube),
        },
      });
    }
  }

  return out;
}

/** Una fuente cortada por tamaño queda con la última noticia a medias, y el lector de XML rechazaría todo. */
function dropIncompleteEntry(xml: string): string {
  const end = Math.max(xml.lastIndexOf('</item>') + '</item>'.length, xml.lastIndexOf('</entry>') + '</entry>'.length);
  return xml.slice(0, end);
}

export async function collectSingleFeed(
  feed: FeedConfig,
  maxItemsPerFeed = 10,
  options: SafeFetchOptions = {},
): Promise<{ items: RawCollectedItem[]; status: CollectorFeedStatus }> {
  try {
    const res = await safeFetch(feed.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RadarEditorial/2.0)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      ...options,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const out = parseFeedXml(res.truncated ? dropIncompleteEntry(res.text) : res.text, feed, maxItemsPerFeed);
    return {
      items: out,
      status: { feedId: feed.id, name: feed.name, section: feed.section, ok: true, count: out.length },
    };
  } catch (err) {
    return {
      items: [],
      status: {
        feedId: feed.id,
        name: feed.name,
        section: feed.section,
        ok: false,
        count: 0,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
