import type { MarketQuote, MarketSymbolGroup, TickerHeadline, WatchlistEntry } from '../shared/types.js';
import { parseFeedXml } from './collectors/rss.js';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedQuotes: { at: number; key: string; quotes: MarketQuote[] } | null = null;

export function invalidateMarketCache(): void {
  cachedQuotes = null;
}

export function computeDailyChange(
  price: number | null,
  closes: Array<number | null | undefined>,
  fallbackPrev: number | null,
): { previousClose: number | null; change: number | null; changePercent: number | null } {
  if (price === null || !Number.isFinite(price)) {
    return { previousClose: fallbackPrev, change: null, changePercent: null };
  }
  const valid = closes.filter((c): c is number => typeof c === 'number' && Number.isFinite(c) && c > 0);
  // Yahoo's range=5d closes end with the latest session close/price; penultimate close is the true prior day.
  let previousClose: number | null = fallbackPrev;
  if (valid.length >= 2) {
    previousClose = valid[valid.length - 2];
  } else if (valid.length === 1 && fallbackPrev === null) {
    previousClose = valid[0];
  }

  if (previousClose === null || !Number.isFinite(previousClose) || previousClose <= 0) {
    return { previousClose: null, change: null, changePercent: null };
  }
  const change = price - previousClose;
  const changePercent = (change / previousClose) * 100;
  return {
    previousClose: Math.round(previousClose * 10000) / 10000,
    change: Math.round(change * 10000) / 10000,
    changePercent: Math.round(changePercent * 100) / 100,
  };
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        currency?: string;
        regularMarketPrice?: number;
        previousClose?: number;
        chartPreviousClose?: number;
        regularMarketTime?: number;
      };
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

async function fetchSingleYahooQuote(entry: WatchlistEntry): Promise<{
  quote: MarketQuote;
  shortName?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(entry.symbol)}?interval=1d&range=5d`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as YahooChartResponse;
    const result = data.chart?.result?.[0];
    const meta = result?.meta;
    const rawCloses = result?.indicators?.quote?.[0]?.close ?? [];
    const sparkline = rawCloses
      .filter((c): c is number => typeof c === 'number' && Number.isFinite(c))
      .map((c) => Math.round(c * 1000) / 1000);

    const price =
      typeof meta?.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
        ? meta.regularMarketPrice
        : sparkline.length > 0
          ? sparkline[sparkline.length - 1]
          : null;

    const fallbackPrev =
      typeof meta?.previousClose === 'number' && Number.isFinite(meta.previousClose)
        ? meta.previousClose
        : typeof meta?.chartPreviousClose === 'number' && Number.isFinite(meta.chartPreviousClose)
          ? meta.chartPreviousClose
          : null;

    const delta = computeDailyChange(price, rawCloses, fallbackPrev);
    const currency = meta?.currency || (entry.symbol.endsWith('.SN') && entry.symbol !== 'SPIPSA.SN' ? 'CLP' : 'USD');

    return {
      shortName: meta?.shortName || meta?.longName,
      quote: {
        symbol: entry.symbol,
        label: entry.label,
        group: entry.group,
        price,
        previousClose: delta.previousClose,
        change: delta.change,
        changePercent: delta.changePercent,
        currency,
        sparkline,
        marketTime: meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
        ok: price !== null,
      },
    };
  } catch {
    return {
      quote: {
        symbol: entry.symbol,
        label: entry.label,
        group: entry.group,
        price: null,
        previousClose: null,
        change: null,
        changePercent: null,
        currency: entry.symbol.endsWith('.SN') ? 'CLP' : 'USD',
        sparkline: [],
        marketTime: null,
        ok: false,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency<T, R>(list: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const idx = cursor++;
      out[idx] = await fn(list[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, () => worker()));
  return out;
}

export async function fetchMarketQuotes(
  watchlist: WatchlistEntry[],
  forceRefresh = false,
): Promise<{ quotes: MarketQuote[]; updatedAt: string; cached: boolean }> {
  const key = watchlist.map((w) => `${w.symbol}:${w.label}`).join('|');
  if (!forceRefresh && cachedQuotes && cachedQuotes.key === key && Date.now() - cachedQuotes.at < CACHE_TTL_MS) {
    return {
      quotes: cachedQuotes.quotes,
      updatedAt: new Date(cachedQuotes.at).toISOString(),
      cached: true,
    };
  }

  const fetched = await mapWithConcurrency(watchlist, 6, (entry) => fetchSingleYahooQuote(entry));
  const quotes = fetched.map((f) => f.quote);
  const now = Date.now();
  cachedQuotes = { at: now, key, quotes };
  return { quotes, updatedAt: new Date(now).toISOString(), cached: false };
}

export async function lookupAndValidateTicker(
  rawInput: string,
  preferredGroup?: MarketSymbolGroup,
): Promise<{ entry: WatchlistEntry; quote: MarketQuote }> {
  const cleaned = rawInput.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Escribe un símbolo bursátil (ej: AMD, NFLX o FALABELLA.SN).');
  }

  const candidates: string[] = [cleaned];
  if (!cleaned.includes('.') && !cleaned.includes('^') && !cleaned.includes('=')) {
    candidates.push(`${cleaned}.SN`);
  }

  for (const sym of candidates) {
    const group: MarketSymbolGroup =
      preferredGroup ??
      (sym.startsWith('^') || sym.includes('=') || sym === 'SPIPSA.SN'
        ? 'indices'
        : sym.endsWith('.SN')
          ? 'santiago'
          : 'ny');
    const tempEntry: WatchlistEntry = { symbol: sym, label: sym, group };
    const { quote, shortName } = await fetchSingleYahooQuote(tempEntry);
    if (quote.ok) {
      const niceLabel = shortName
        ? shortName
            .replace(/,?\s+(Inc\.?|Corp\.?|Corporation|S\.A\.?|PLC|Ltd\.?|Class\s+[A-Z])$/i, '')
            .replace(/[,.\s]+$/, '')
            .trim()
        : sym.replace(/\.SN$/, '');
      const entry: WatchlistEntry = { symbol: sym, label: niceLabel, group };
      return { entry, quote: { ...quote, label: niceLabel } };
    }
  }

  throw new Error(
    `No encontramos cotizaciones para "${cleaned}". Prueba con el ticker exacto (ej. AMD, NFLX, ENELCHILE.SN).`,
  );
}

export async function fetchTickerHeadlines(entry: WatchlistEntry): Promise<TickerHeadline[]> {
  const isYahooDirect =
    !entry.symbol.endsWith('.SN') && !entry.symbol.startsWith('^') && !entry.symbol.includes('=');

  const feedUrl = isYahooDirect
    ? `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(entry.symbol)}&region=US&lang=en-US`
    : `https://news.google.com/rss/search?q=${encodeURIComponent(`"${entry.label}" bolsa OR acciones OR resultados`)}&hl=es-419&gl=CL&ceid=CL:es-419`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(feedUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RadarEditorial/2.0)' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const parsed = parseFeedXml(
      xml,
      {
        id: `ticker-${entry.symbol}`,
        name: isYahooDirect ? 'Yahoo Finance' : 'Google News Chile',
        url: feedUrl,
        section: 'bolsa',
        enabled: true,
        isTopic: !isYahooDirect,
      },
      8,
    );
    return parsed.map((p) => ({
      title: p.title,
      url: p.url,
      source: p.source.label,
      publishedAt: p.publishedAt ?? null,
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function buildWatchlistYahooFeedUrl(watchlist: WatchlistEntry[]): string | null {
  const syms = new Set<string>();
  for (const w of watchlist) {
    if (w.symbol === 'SQM-B.SN') {
      syms.add('SQM');
    } else if (!w.symbol.endsWith('.SN') && !w.symbol.startsWith('^') && !w.symbol.includes('=')) {
      syms.add(w.symbol);
    }
  }
  if (syms.size === 0) return null;
  const list = Array.from(syms).slice(0, 15).join(',');
  return `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(list)}&region=US&lang=en-US`;
}
