import type {
  ExchangeState,
  ExchangeStatus,
  MarketQuote,
  MarketSymbolGroup,
  TickerHeadline,
  WatchlistEntry,
} from '../shared/types.js';
import { getTradingSession } from './calendar.js';
import { parseFeedXml } from './collectors/rss.js';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedQuotes: { at: number; key: string; quotes: MarketQuote[] } | null = null;

export function invalidateMarketCache(): void {
  cachedQuotes = null;
}

// Más que cualquier feriado largo (Fiestas Patrias suma hasta 6 días sin operar).
const STALE_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;

export interface DatedClose {
  date: string;
  close: number;
}

function dateKeyInZone(epochMs: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(epochMs));
}

/** Agrupa barras de Yahoo (diarias o por hora) y deja el último precio válido de cada día. */
export function toDailyCloses(
  timestamps: number[],
  closes: Array<number | null | undefined>,
  timeZone: string,
): DatedClose[] {
  const byDate = new Map<string, number>();
  timestamps.forEach((ts, i) => {
    const close = closes[i];
    if (typeof close === 'number' && Number.isFinite(close) && close > 0) {
      byDate.set(dateKeyInZone(ts * 1000, timeZone), close);
    }
  });
  return Array.from(byDate, ([date, close]) => ({ date, close }));
}

/**
 * Variación contra el cierre de la sesión anterior a la del precio (se compara por fecha, no por posición).
 * Si ese cierre no existe o es muy antiguo, devuelve null en vez de mostrar una variación de varios días como diaria.
 */
export function computeDailyChange(
  price: number | null,
  priceDate: string | null,
  closes: DatedClose[],
): { previousClose: number | null; change: number | null; changePercent: number | null } {
  const unknown = { previousClose: null, change: null, changePercent: null };
  if (price === null || !Number.isFinite(price) || !priceDate) return unknown;

  const previous = closes.filter((c) => c.date < priceDate).at(-1);
  if (!previous) return unknown;
  if (Date.parse(priceDate) - Date.parse(previous.date) > STALE_AFTER_DAYS * DAY_MS) return unknown;

  const change = price - previous.close;
  return {
    previousClose: Math.round(previous.close * 10000) / 10000,
    change: Math.round(change * 10000) / 10000,
    changePercent: Math.round((change / previous.close) * 10000) / 100,
  };
}

interface YahooChartMeta {
  symbol?: string;
  shortName?: string;
  longName?: string;
  currency?: string;
  regularMarketPrice?: number;
  exchangeTimezoneName?: string;
  regularMarketTime?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: YahooChartMeta;
      timestamp?: number[];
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

const EXCHANGE_STATE_LABELS: Record<ExchangeState, string> = {
  open: 'Abierta',
  pre: 'Pre-mercado',
  post: 'Post-mercado',
  closed: 'Cerrada',
};

function getLocalMinutes(timeZone: string, nowMs: number): number {
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date(nowMs))
    .split(':')
    .map(Number);
  return hour * 60 + minute;
}

function formatMinutes(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

const EXCHANGES = [
  // Wall Street opera además fuera de horario: desde las 04:00 y hasta 4 horas después del cierre.
  { id: 'ny', name: 'Wall Street', timeZone: 'America/New_York', zoneLabel: 'NY', extendedHours: true },
  { id: 'santiago', name: 'Santiago', timeZone: 'America/Santiago', zoneLabel: 'CL', extendedHours: false },
] as const;

/**
 * El estado sale del calendario propio y no de Yahoo: su horario de Santiago marca cierre a las 17:00,
 * cuando la bolsa deja de transar a las 16:00.
 */
export function computeExchangeStatuses(nowMs = Date.now()): ExchangeStatus[] {
  return EXCHANGES.map(({ id, name, timeZone, zoneLabel, extendedHours }) => {
    const session = getTradingSession(id, dateKeyInZone(nowMs, timeZone));
    if (!session) {
      return { id, name, state: 'closed', label: EXCHANGE_STATE_LABELS.closed, localHours: 'Hoy no opera' };
    }

    const minutes = getLocalMinutes(timeZone, nowMs);
    let state: ExchangeState = 'closed';
    if (minutes >= session.open && minutes < session.close) state = 'open';
    else if (extendedHours && minutes >= 4 * 60 && minutes < session.open) state = 'pre';
    else if (extendedHours && minutes >= session.close && minutes < session.close + 4 * 60) state = 'post';

    const hours = `${formatMinutes(session.open)}–${formatMinutes(session.close)} ${zoneLabel}`;
    return {
      id,
      name,
      state,
      label: EXCHANGE_STATE_LABELS[state],
      localHours: session.isHalfDay ? `${hours} (cierre anticipado)` : hours,
    };
  });
}

export function isStaleQuote(marketTimeMs: number | null, nowMs = Date.now()): boolean {
  return marketTimeMs !== null && nowMs - marketTimeMs > STALE_AFTER_DAYS * DAY_MS;
}

async function fetchSingleYahooQuote(entry: WatchlistEntry): Promise<{
  quote: MarketQuote;
  shortName?: string;
}> {
  try {
    // En Santiago, los cierres diarios de Yahoo se quedan pegados por semanas; los datos por hora sí están al día.
    const interval = entry.symbol.endsWith('.SN') ? '1h' : '1d';
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(entry.symbol)}?interval=${interval}&range=1mo`;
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
    const timeZone = meta?.exchangeTimezoneName ?? 'America/New_York';
    const dailyCloses = toDailyCloses(
      result?.timestamp ?? [],
      result?.indicators?.quote?.[0]?.close ?? [],
      timeZone,
    );

    const price = positiveFinite(meta?.regularMarketPrice) ?? dailyCloses.at(-1)?.close ?? null;
    const marketTimeMs = meta?.regularMarketTime ? meta.regularMarketTime * 1000 : null;
    const stale = isStaleQuote(marketTimeMs);
    const priceDate =
      marketTimeMs !== null ? dateKeyInZone(marketTimeMs, timeZone) : (dailyCloses.at(-1)?.date ?? null);

    const delta = computeDailyChange(stale ? null : price, priceDate, dailyCloses);
    const sparkline = stale ? [] : dailyCloses.slice(-10).map((c) => Math.round(c.close * 1000) / 1000);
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
        marketTime: marketTimeMs !== null ? new Date(marketTimeMs).toISOString() : null,
        stale,
        ok: price !== null,
        dayHigh: positiveFinite(meta?.regularMarketDayHigh),
        dayLow: positiveFinite(meta?.regularMarketDayLow),
        fiftyTwoWeekHigh: positiveFinite(meta?.fiftyTwoWeekHigh),
        fiftyTwoWeekLow: positiveFinite(meta?.fiftyTwoWeekLow),
        volume: nonNegativeFinite(meta?.regularMarketVolume),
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
      exchanges: computeExchangeStatuses(),
      updatedAt: new Date(cachedQuotes.at).toISOString(),
      cached: true,
    };
  }

  const fetched = await mapWithConcurrency(watchlist, 6, (entry) => fetchSingleYahooQuote(entry));
  const quotes = fetched.map((f) => f.quote);
  const now = Date.now();
  cachedQuotes = { at: now, key, quotes };
  return { quotes, exchanges: computeExchangeStatuses(now), updatedAt: new Date(now).toISOString(), cached: false };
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
