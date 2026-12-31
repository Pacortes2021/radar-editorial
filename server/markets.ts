import type {
  ExchangeState,
  ExchangeStatus,
  MarketQuote,
  MarketSymbolGroup,
  TickerHeadline,
  WatchlistEntry,
} from '../shared/types.js';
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
  // Yahoo's range=1mo closes end with the latest session close/price; penultimate close is the true prior day.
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

interface YahooTradingPeriod {
  start?: number;
  end?: number;
}

interface YahooChartMeta {
  symbol?: string;
  shortName?: string;
  longName?: string;
  currency?: string;
  regularMarketPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  regularMarketTime?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  currentTradingPeriod?: {
    pre?: YahooTradingPeriod;
    regular?: YahooTradingPeriod;
    post?: YahooTradingPeriod;
  };
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: YahooChartMeta;
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

function positiveFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function nonNegativeFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function isWithinPeriod(period: YahooTradingPeriod | undefined, nowSec: number): boolean {
  return (
    typeof period?.start === 'number' &&
    typeof period?.end === 'number' &&
    Number.isFinite(period.start) &&
    Number.isFinite(period.end) &&
    nowSec >= period.start &&
    nowSec < period.end
  );
}

function resolveMarketState(meta: YahooChartMeta | undefined, nowSec = Math.floor(Date.now() / 1000)): ExchangeState {
  const periods = meta?.currentTradingPeriod;
  if (!periods) return 'closed';
  if (isWithinPeriod(periods.regular, nowSec)) return 'open';
  if (isWithinPeriod(periods.pre, nowSec)) return 'pre';
  if (isWithinPeriod(periods.post, nowSec)) return 'post';
  return 'closed';
}

const EXCHANGE_STATE_LABELS: Record<ExchangeState, string> = {
  open: 'Abierta',
  pre: 'Pre-mercado',
  post: 'Post-mercado',
  closed: 'Cerrada',
};

function getLocalClock(timeZone: string, nowMs: number): { isWeekend: boolean; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));

  let weekday = '';
  let hour = 0;
  let minute = 0;
  for (const part of parts) {
    if (part.type === 'weekday') weekday = part.value;
    else if (part.type === 'hour') hour = Number(part.value);
    else if (part.type === 'minute') minute = Number(part.value);
  }
  if (hour === 24) hour = 0;
  return {
    isWeekend: weekday === 'Sat' || weekday === 'Sun',
    minutes: hour * 60 + minute,
  };
}

export function computeExchangeStatuses(quotes: MarketQuote[], nowMs = Date.now()): ExchangeStatus[] {
  const nyClock = getLocalClock('America/New_York', nowMs);
  let nyState: ExchangeState = 'closed';
  if (!nyClock.isWeekend) {
    if (nyClock.minutes >= 9 * 60 + 30 && nyClock.minutes < 16 * 60) {
      nyState = 'open';
    } else if (nyClock.minutes >= 4 * 60 && nyClock.minutes < 9 * 60 + 30) {
      nyState = 'pre';
    } else if (nyClock.minutes >= 16 * 60 && nyClock.minutes < 20 * 60) {
      nyState = 'post';
    }

    const nyQuote =
      quotes.find((q) => q.symbol === '^GSPC' && q.marketState && q.marketState !== 'closed') ??
      quotes.find((q) => q.group === 'ny' && q.marketState && q.marketState !== 'closed');
    if (nyQuote?.marketState) {
      nyState = nyQuote.marketState;
    }
  }

  const clClock = getLocalClock('America/Santiago', nowMs);
  let clState: ExchangeState = 'closed';
  if (!clClock.isWeekend) {
    if (clClock.minutes >= 9 * 60 + 30 && clClock.minutes < 16 * 60) {
      clState = 'open';
    }

    const clQuote =
      quotes.find((q) => q.symbol === 'SPIPSA.SN' && q.marketState && q.marketState !== 'closed') ??
      quotes.find((q) => (q.group === 'santiago' || q.symbol.endsWith('.SN')) && q.marketState && q.marketState !== 'closed');
    if (clQuote?.marketState) {
      clState = clQuote.marketState;
    }
  }

  return [
    {
      id: 'ny',
      name: 'Wall Street',
      state: nyState,
      label: EXCHANGE_STATE_LABELS[nyState],
      localHours: '09:30–16:00 NY',
    },
    {
      id: 'santiago',
      name: 'Santiago',
      state: clState,
      label: EXCHANGE_STATE_LABELS[clState],
      localHours: '09:30–16:00 CL',
    },
  ];
}

async function fetchSingleYahooQuote(entry: WatchlistEntry): Promise<{
  quote: MarketQuote;
  shortName?: string;
}> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(entry.symbol)}?interval=1d&range=1mo`;
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    };
    let res: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        res = await fetch(url, { signal: controller.signal, headers });
      } finally {
        clearTimeout(timer);
      }
      if (res.ok) break;
      if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
        res.body?.cancel().catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      break;
    }
    if (!res || !res.ok) throw new Error(`HTTP ${res?.status ?? 'unknown'}`);
    const data = (await res.json()) as YahooChartResponse;
    const result = data.chart?.result?.[0];
    const meta = result?.meta;
    const rawCloses = result?.indicators?.quote?.[0]?.close ?? [];
    const sparkline = rawCloses
      .filter((c): c is number => typeof c === 'number' && Number.isFinite(c) && c > 0)
      .slice(-10)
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
        dayHigh: positiveFinite(meta?.regularMarketDayHigh),
        dayLow: positiveFinite(meta?.regularMarketDayLow),
        fiftyTwoWeekHigh: positiveFinite(meta?.fiftyTwoWeekHigh),
        fiftyTwoWeekLow: positiveFinite(meta?.fiftyTwoWeekLow),
        volume: nonNegativeFinite(meta?.regularMarketVolume),
        marketState: resolveMarketState(meta),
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
        dayHigh: null,
        dayLow: null,
        fiftyTwoWeekHigh: null,
        fiftyTwoWeekLow: null,
        volume: null,
        marketState: 'closed',
      },
    };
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
): Promise<{ quotes: MarketQuote[]; exchanges: ExchangeStatus[]; updatedAt: string; cached: boolean }> {
  const key = watchlist.map((w) => `${w.symbol}:${w.label}`).join('|');
  if (!forceRefresh && cachedQuotes && cachedQuotes.key === key && Date.now() - cachedQuotes.at < CACHE_TTL_MS) {
    return {
      quotes: cachedQuotes.quotes,
      exchanges: computeExchangeStatuses(cachedQuotes.quotes),
      updatedAt: new Date(cachedQuotes.at).toISOString(),
      cached: true,
    };
  }

  const fetched = await mapWithConcurrency(watchlist, 6, (entry) => fetchSingleYahooQuote(entry));
  const quotes = fetched.map((f) => f.quote);
  const now = Date.now();
  cachedQuotes = { at: now, key, quotes };
  return { quotes, exchanges: computeExchangeStatuses(quotes, now), updatedAt: new Date(now).toISOString(), cached: false };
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
