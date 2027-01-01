import type {
  ExchangeState,
  ExchangeStatus,
  MarketHistory,
  MarketHistoryPoint,
  MarketHistoryRange,
  MarketQuote,
  MarketSymbolGroup,
  TickerHeadline,
  WatchlistEntry,
} from '../shared/types.js';
import { getTradingSession, nextTradingDay } from './calendar.js';
import { parseFeedXml } from './collectors/rss.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
/** Si a alguna acción le faltó respuesta, se vuelve a intentar antes. */
const RETRY_AFTER_FAILURE_MS = 60 * 1000;

let cachedQuotes: { at: number; key: string; quotes: MarketQuote[] } | null = null;
/** Último precio bueno de cada símbolo, por si Yahoo deja de responder. Sobrevive a invalidateMarketCache(). */
const lastGoodQuotes = new Map<string, { at: number; quote: MarketQuote }>();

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

/**
 * Agrupa barras de Yahoo (diarias o por hora) y deja el último precio válido de cada día.
 * `shiftMs` adelanta el reloj para mercados cuya jornada empieza la tarde anterior (ver futuros).
 */
export function toDailyCloses(
  timestamps: number[],
  closes: Array<number | null | undefined>,
  timeZone: string,
  shiftMs = 0,
): DatedClose[] {
  const byDate = new Map<string, number>();
  timestamps.forEach((ts, i) => {
    const close = closes[i];
    if (typeof close === 'number' && Number.isFinite(close) && close > 0) {
      byDate.set(dateKeyInZone(ts * 1000 + shiftMs, timeZone), close);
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
  exchangeName?: string;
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

interface YahooChart {
  meta?: YahooChartMeta;
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      close?: Array<number | null>;
    }>;
  };
}

interface YahooChartResponse {
  chart?: { result?: YahooChart[] };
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
    const today = dateKeyInZone(nowMs, timeZone);
    const session = getTradingSession(id, today);
    if (!session) {
      return {
        id,
        name,
        state: 'closed',
        label: EXCHANGE_STATE_LABELS.closed,
        localHours: 'Hoy no opera',
        opensOn: nextTradingDay(id, today),
      };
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
      opensOn: minutes < session.open ? today : nextTradingDay(id, today),
    };
  });
}

export function isStaleQuote(marketTimeMs: number | null, nowMs = Date.now()): boolean {
  return marketTimeMs !== null && nowMs - marketTimeMs > STALE_AFTER_DAYS * DAY_MS;
}

class YahooError extends Error {
  constructor(readonly status: number | null) {
    super(`HTTP ${status ?? 'sin respuesta'}`);
  }

  get isUnknownSymbol(): boolean {
    return this.status === 404 || this.status === 400 || this.status === 422;
  }
}

async function fetchYahooChart(symbol: string, params: Record<string, string>): Promise<YahooChart> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${new URLSearchParams(params)}`;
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
  if (!res || !res.ok) throw new YahooError(res?.status ?? null);
  const data = (await res.json()) as YahooChartResponse;
  const chart = data.chart?.result?.[0];
  if (!chart) throw new YahooError(null);
  return chart;
}

/**
 * El 1-9-2026 el IPSA pasó de S&P a MSCI y Yahoo lo siguió en otro símbolo; el antiguo quedó congelado el 31-8.
 * Se pide el nuevo sin cambiar el que el usuario tiene en su lista.
 */
const YAHOO_SUCCESSORS: Record<string, string> = { 'SPIPSA.SN': 'MXIPSAGC.SN' };

const isFuture = (symbol: string): boolean => symbol.endsWith('=F');

/**
 * Las barras diarias de Yahoo no sirven en dos casos: en Santiago el cierre se queda pegado por días o semanas,
 * y en las monedas trae el precio de apertura como si fuera el cierre. Las barras por hora sí calzan.
 */
const needsHourlyBars = (symbol: string): boolean => symbol.endsWith('.SN') || symbol.endsWith('=X');

/** Los futuros abren a las 18:00 de Nueva York y lo transado desde esa hora ya cuenta para el día siguiente. */
const FUTURES_DAY_SHIFT_MS = 6 * 3_600_000;

const MONTH_CODES: Record<string, string> = {
  jan: 'F', feb: 'G', mar: 'H', apr: 'J', may: 'K', jun: 'M',
  jul: 'N', aug: 'Q', sep: 'U', oct: 'V', nov: 'X', dec: 'Z',
};

/** Símbolo del contrato que Yahoo está mostrando: HG=F con nombre "Copper Mar 27" → HGH27.CMX. */
export function futuresContractSymbol(
  symbol: string,
  shortName: string | undefined,
  exchangeName: string | undefined,
): string | null {
  const match = shortName?.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[\s-]+(?:20)?(\d{2})$/i);
  if (!isFuture(symbol) || !match || !exchangeName) return null;
  return `${symbol.slice(0, -2)}${MONTH_CODES[match[1].toLowerCase()]}${match[2]}.${exchangeName}`;
}

/**
 * En los futuros, Yahoo mezcla contratos: el precio es del mes más transado, pero los cierres diarios son del que
 * vence primero. Comparar uno con otro infla o achica la variación, así que se piden los cierres del mismo contrato.
 */
async function fetchContractChart(symbol: string, continuous: YahooChart): Promise<YahooChart> {
  const contract = futuresContractSymbol(symbol, continuous.meta?.shortName, continuous.meta?.exchangeName);
  try {
    if (contract) return await fetchYahooChart(contract, { interval: '1d', range: '1mo' });
  } catch {
    // Sin el contrato se muestra el precio, pero no una variación dudosa.
  }
  return { meta: continuous.meta };
}

async function loadYahooQuote(entry: WatchlistEntry): Promise<{ quote: MarketQuote; name?: string }> {
  const source = YAHOO_SUCCESSORS[entry.symbol] ?? entry.symbol;
  const main = await fetchYahooChart(source, { interval: needsHourlyBars(source) ? '1h' : '1d', range: '1mo' });
  const chart = isFuture(source) ? await fetchContractChart(source, main) : main;
  const shiftMs = isFuture(source) ? FUTURES_DAY_SHIFT_MS : 0;
  const meta = chart.meta;
  const timeZone = meta?.exchangeTimezoneName ?? 'America/New_York';
  const dailyCloses = toDailyCloses(
    chart.timestamp ?? [],
    chart.indicators?.quote?.[0]?.close ?? [],
    timeZone,
    shiftMs,
  );

  const price = positiveFinite(meta?.regularMarketPrice) ?? dailyCloses.at(-1)?.close ?? null;
  const marketTimeMs = meta?.regularMarketTime ? meta.regularMarketTime * 1000 : null;
  const stale = isStaleQuote(marketTimeMs);
  const sessionDate =
    marketTimeMs !== null ? dateKeyInZone(marketTimeMs + shiftMs, timeZone) : (dailyCloses.at(-1)?.date ?? null);

  const delta = computeDailyChange(stale ? null : price, sessionDate, dailyCloses);
  const sparkline = stale ? [] : dailyCloses.slice(-10).map((c) => Math.round(c.close * 1000) / 1000);
  const currency = meta?.currency || (entry.symbol.endsWith('.SN') && entry.symbol !== 'SPIPSA.SN' ? 'CLP' : 'USD');
  // Del IPSA nuevo Yahoo aún no tiene un año de historia: su "rango de 52 semanas" abarca un solo día.
  const yearMeta = source === entry.symbol ? main.meta : undefined;
  const { shortName, longName } = main.meta ?? {};

  return {
    // Yahoo escribe los nombres cortos de Santiago en mayúsculas ("ENEL CHILE S.A.").
    name: shortName && shortName !== shortName.toUpperCase() ? shortName : longName || shortName,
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
      sessionDate,
      stale,
      ok: price !== null,
      dayHigh: positiveFinite(meta?.regularMarketDayHigh),
      dayLow: positiveFinite(meta?.regularMarketDayLow),
      fiftyTwoWeekHigh: positiveFinite(yearMeta?.fiftyTwoWeekHigh),
      fiftyTwoWeekLow: positiveFinite(yearMeta?.fiftyTwoWeekLow),
      volume: nonNegativeFinite(meta?.regularMarketVolume),
    },
  };
}

function rememberQuote(quote: MarketQuote): void {
  if (quote.ok) lastGoodQuotes.set(quote.symbol, { at: Date.now(), quote });
}

/** Cotización para la lista: si Yahoo falla, entrega el último precio bueno y desde cuándo se conserva. */
async function fetchQuoteOrLastGood(entry: WatchlistEntry): Promise<MarketQuote> {
  const { symbol, label, group } = entry;
  try {
    const { quote } = await loadYahooQuote(entry);
    if (quote.ok) {
      rememberQuote(quote);
      return quote;
    }
  } catch {
    // Sin respuesta de Yahoo: se resuelve abajo igual que una respuesta sin precio.
  }

  const kept = lastGoodQuotes.get(symbol);
  if (kept) {
    const marketTimeMs = kept.quote.marketTime ? Date.parse(kept.quote.marketTime) : null;
    return {
      ...kept.quote,
      label,
      group,
      stale: isStaleQuote(marketTimeMs),
      keptFrom: new Date(kept.at).toISOString(),
    };
  }
  return {
    symbol,
    label,
    group,
    price: null,
    previousClose: null,
    change: null,
    changePercent: null,
    currency: symbol.endsWith('.SN') ? 'CLP' : 'USD',
    sparkline: [],
    marketTime: null,
    ok: false,
  };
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
  const ttl = cachedQuotes?.quotes.some((q) => !q.ok || q.keptFrom) ? RETRY_AFTER_FAILURE_MS : CACHE_TTL_MS;
  if (!forceRefresh && cachedQuotes && cachedQuotes.key === key && Date.now() - cachedQuotes.at < ttl) {
    return {
      quotes: cachedQuotes.quotes,
      exchanges: computeExchangeStatuses(),
      updatedAt: new Date(cachedQuotes.at).toISOString(),
      cached: true,
    };
  }

  const quotes = await mapWithConcurrency(watchlist, 6, fetchQuoteOrLastGood);
  const now = Date.now();
  cachedQuotes = { at: now, key, quotes };
  return { quotes, exchanges: computeExchangeStatuses(now), updatedAt: new Date(now).toISOString(), cached: false };
}

const HISTORY_TTL_MS = 5 * 60 * 1000;
const HISTORY_CACHE_LIMIT = 80;
const historyCache = new Map<string, { at: number; history: MarketHistory }>();

const HISTORY_MONTHS: Record<Exclude<MarketHistoryRange, '1w'>, number> = { '1m': 1, '6m': 6, '1y': 12 };

export function isHistoryRange(value: unknown): value is MarketHistoryRange {
  return value === '1w' || (typeof value === 'string' && Object.hasOwn(HISTORY_MONTHS, value));
}

/** Fecha en que empieza el período: el mismo día de hace una semana, un mes, seis meses o un año. */
function historyStart(today: string, range: MarketHistoryRange): string {
  const [year, month, day] = today.split('-').map(Number);
  if (range === '1w') return new Date(Date.UTC(year, month - 1, day - 7)).toISOString().slice(0, 10);
  const target = month - 1 - HISTORY_MONTHS[range];
  const lastDay = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, target, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

function longDate(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Recorta la serie al período. El primer punto es el último cierre hasta la fecha de inicio, para que el cambio
 * del período se mida contra un precio real. Si Yahoo dejó de informar, la serie termina ahí y la nota lo dice.
 */
export function buildHistory(
  bars: Array<MarketHistoryPoint & { date: string }>,
  range: MarketHistoryRange,
  today: string,
): Pick<MarketHistory, 'from' | 'to' | 'points' | 'change' | 'changePercent' | 'note'> {
  const from = historyStart(today, range);
  const firstInside = bars.findIndex((b) => b.date > from);
  const lastDate = bars.at(-1)?.date;
  const endsEarly = lastDate !== undefined && daysBetween(lastDate, today) > STALE_AFTER_DAYS;
  const lastDataNote = endsEarly ? `Yahoo no tiene precios después del ${longDate(lastDate)}.` : null;

  let window = firstInside === -1 ? [] : bars.slice(firstInside);
  const base = bars[firstInside - 1];
  if (base && daysBetween(base.date, from) <= STALE_AFTER_DAYS) window = [base, ...window];
  if (window.length < 2) {
    return {
      from,
      to: today,
      points: [],
      change: null,
      changePercent: null,
      note: lastDataNote ?? 'Yahoo no tiene precios confiables para este período.',
    };
  }

  const first = window[0];
  const change = window[window.length - 1].price - first.price;
  const startsLate = daysBetween(from, first.date) > STALE_AFTER_DAYS;
  const notes = [startsLate ? `Yahoo solo tiene precios desde el ${longDate(first.date)}.` : null, lastDataNote];
  return {
    from,
    to: today,
    points: window.map(({ at, price }) => ({ at, price })),
    change: Math.round(change * 10000) / 10000,
    changePercent: Math.round((change / first.price) * 10000) / 100,
    note: notes.filter(Boolean).join(' ') || null,
  };
}

async function loadMarketHistory(symbol: string, range: MarketHistoryRange, nowMs: number): Promise<MarketHistory> {
  const source = YAHOO_SUCCESSORS[symbol] ?? symbol;
  const intraday = range === '1w';
  // La serie diaria de un futuro es la del contrato que vence primero; la horaria sigue al más transado, como el precio.
  const interval = intraday || needsHourlyBars(source) || isFuture(source) ? '1h' : '1d';
  const shiftMs = isFuture(source) ? FUTURES_DAY_SHIFT_MS : 0;
  // Margen para encontrar el cierre anterior al período aunque haya un feriado largo.
  const start = Date.parse(historyStart(new Date(nowMs).toISOString().slice(0, 10), range)) - 2 * STALE_AFTER_DAYS * DAY_MS;
  const chart = await fetchYahooChart(source, {
    interval,
    period1: String(Math.floor(start / 1000)),
    period2: String(Math.floor(nowMs / 1000)),
  });
  const timeZone = chart.meta?.exchangeTimezoneName ?? 'America/New_York';
  const timestamps = chart.timestamp ?? [];
  const closes = chart.indicators?.quote?.[0]?.close ?? [];

  const bars = intraday
    ? timestamps.flatMap((ts, i) => {
        const price = positiveFinite(closes[i]);
        const ms = ts * 1000;
        return price === null
          ? []
          : [{ at: new Date(ms).toISOString(), date: dateKeyInZone(ms + shiftMs, timeZone), price }];
      })
    : toDailyCloses(timestamps, closes, timeZone, shiftMs).map(({ date, close }) => ({ at: date, date, price: close }));

  const history = buildHistory(bars, range, dateKeyInZone(nowMs, timeZone));
  if (isFuture(source) && (range === '6m' || range === '1y')) {
    const contractNote = 'Es un precio a futuro: la línea une los contratos más transados de cada momento.';
    history.note = [contractNote, history.note].filter(Boolean).join(' ');
  }
  return { symbol, range, intraday, ...history, fetchedAt: new Date(nowMs).toISOString() };
}

/** Historia de precios de un símbolo ya validado por la ruta. Si Yahoo falla, sirve la última copia en memoria. */
export async function fetchMarketHistory(symbol: string, range: MarketHistoryRange): Promise<MarketHistory> {
  const key = `${symbol}|${range}`;
  const cached = historyCache.get(key);
  const now = Date.now();
  if (cached && now - cached.at < HISTORY_TTL_MS) return cached.history;
  try {
    const history = await loadMarketHistory(symbol, range, now);
    historyCache.delete(key);
    historyCache.set(key, { at: now, history });
    if (historyCache.size > HISTORY_CACHE_LIMIT) historyCache.delete(historyCache.keys().next().value as string);
    return history;
  } catch {
    if (cached) return cached.history;
    throw new Error('Yahoo Finance no respondió. Prueba de nuevo en un momento.');
  }
}

export async function lookupAndValidateTicker(
  rawInput: string,
  preferredGroup?: MarketSymbolGroup,
): Promise<{ entry: WatchlistEntry; quote: MarketQuote }> {
  const cleaned = rawInput.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Escribe el código de la acción, por ejemplo ENELCHILE o AMD.');
  }
  if (!/^\^?[A-Z0-9][A-Z0-9.=-]{0,19}$/.test(cleaned)) {
    throw new Error(`"${rawInput.trim()}" no parece un código. Lleva solo letras y números, por ejemplo ENELCHILE o AMD.`);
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
    let found: Awaited<ReturnType<typeof loadYahooQuote>>;
    try {
      found = await loadYahooQuote({ symbol: sym, label: sym, group });
    } catch (err) {
      if (err instanceof YahooError && err.isUnknownSymbol) continue;
      throw new Error('Yahoo Finance no responde en este momento. Prueba de nuevo en unos minutos.');
    }
    const { quote, name } = found;
    if (quote.ok) {
      const niceLabel = name
        ? name
            .replace(/,?\s+(Inc\.?|Corp\.?|Corporation|S\.A\.?|PLC|Ltd\.?|Class\s+[A-Z])$/i, '')
            .replace(/[,.\s]+$/, '')
            .trim()
        : sym.replace(/\.SN$/, '');
      const entry: WatchlistEntry = { symbol: sym, label: niceLabel, group };
      const labeled = { ...quote, label: niceLabel };
      rememberQuote(labeled);
      return { entry, quote: labeled };
    }
  }

  throw new Error(
    `No encontramos "${cleaned}". Revisa el código: por ejemplo ENELCHILE en Santiago o AMD en Nueva York.`,
  );
}

/** Los indicadores necesitan su propia búsqueda: con el nombre a secas llegan notas viejas, ajenas o ninguna. */
const INDICATOR_NEWS: Record<string, string> = {
  '^GSPC': '"S&P 500" "Wall Street"',
  '^IXIC': 'Nasdaq "Wall Street"',
  'SPIPSA.SN': 'IPSA "Bolsa de Santiago"',
  'CLP=X': '"precio del dólar" Chile OR "dólar hoy en Chile"',
  'HG=F': '"precio del cobre"',
};

export async function fetchTickerHeadlines(entry: WatchlistEntry): Promise<TickerHeadline[]> {
  const isYahooDirect =
    !entry.symbol.endsWith('.SN') && !entry.symbol.startsWith('^') && !entry.symbol.includes('=');

  const feedUrl = isYahooDirect
    ? `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(entry.symbol)}&region=US&lang=en-US`
    : `https://news.google.com/rss/search?q=${encodeURIComponent(INDICATOR_NEWS[entry.symbol] ?? `"${entry.label}" bolsa OR acciones OR resultados`)}&hl=es-419&gl=CL&ceid=CL:es-419`;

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
