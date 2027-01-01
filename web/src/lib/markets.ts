import type { ExchangeStatus, MarketHistoryRange, MarketQuote, MarketSymbolGroup } from '../../../shared/types';

export const MARKET_GROUPS: Array<{ id: MarketSymbolGroup; title: string; currency: string | null; unit: string }> = [
  { id: 'indices', title: 'Índices y materias primas', currency: null, unit: 'Valor' },
  { id: 'ny', title: 'Nueva York', currency: 'USD', unit: 'US$' },
  { id: 'santiago', title: 'Santiago', currency: 'CLP', unit: 'Pesos' },
  { id: 'custom', title: 'Otros', currency: null, unit: 'Valor' },
];

export const HISTORY_RANGES: Array<{ id: MarketHistoryRange; label: string }> = [
  { id: '1w', label: '1 semana' },
  { id: '1m', label: '1 mes' },
  { id: '6m', label: '6 meses' },
  { id: '1y', label: '1 año' },
];

/** Qué es cada indicador, en vez de su código (^GSPC no le dice nada a nadie). */
const SYMBOL_HINTS: Record<string, string> = {
  '^GSPC': 'EE.UU.',
  '^IXIC': 'EE.UU., tecnología',
  'SPIPSA.SN': 'Chile',
  'CLP=X': 'Pesos por dólar',
  'HG=F': 'US$ por libra',
};

export function symbolHint(symbol: string): string {
  return SYMBOL_HINTS[symbol] ?? symbol.replace(/\.SN$/, '');
}

const isIndex = (symbol: string): boolean => symbol.startsWith('^') || symbol === 'SPIPSA.SN';

function decimalsFor(price: number, currency: string, symbol: string): number {
  if (isIndex(symbol) || symbol === 'CLP=X') return 1;
  if (currency === 'CLP') return price >= 1000 ? 0 : price >= 100 ? 1 : 2;
  return 2;
}

export function formatNumber(value: number, decimals: number): string {
  return value.toLocaleString('es-CL', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Solo el número, para columnas donde la moneda va en el encabezado. */
export function formatPriceNumber(price: number | null, currency: string, symbol: string): string {
  if (price === null || !Number.isFinite(price)) return '—';
  return formatNumber(price, decimalsFor(price, currency, symbol));
}

export function formatPrice(price: number | null, currency: string, symbol: string): string {
  const number = formatPriceNumber(price, currency, symbol);
  if (number === '—' || isIndex(symbol)) return number;
  if (currency === 'CLP') return `$${number}`;
  return currency === 'USD' ? `US$${number}` : `${currency} ${number}`;
}

export function priceUnit(symbol: string): string {
  if (isIndex(symbol)) return 'puntos';
  return symbol === 'HG=F' ? 'por libra' : '';
}

function withSign(value: number, text: string): string {
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text;
}

export function formatPercent(percent: number): string {
  return `${withSign(percent, formatNumber(Math.abs(percent), 2))}%`;
}

export function formatChange(change: number, quote: Pick<MarketQuote, 'price' | 'currency' | 'symbol'>): string {
  const decimals = decimalsFor(quote.price ?? 0, quote.currency, quote.symbol);
  return withSign(change, formatNumber(Math.abs(change), decimals));
}

export function formatShares(volume: number): string {
  if (volume >= 1_000_000) {
    const millions = volume / 1_000_000;
    return `${formatNumber(millions, millions >= 100 ? 0 : 1)} millones`;
  }
  return formatNumber(volume, 0);
}

type DayStyle = 'short' | 'weekday' | 'dated' | 'long' | 'full';

const DAY_STYLES: Record<DayStyle, Intl.DateTimeFormatOptions> = {
  short: { day: 'numeric', month: 'short' },
  weekday: { weekday: 'short', day: 'numeric', month: 'short' },
  dated: { day: 'numeric', month: 'short', year: 'numeric' },
  long: { weekday: 'long', day: 'numeric', month: 'long' },
  full: { day: 'numeric', month: 'long', year: 'numeric' },
};

/** Fecha YYYY-MM-DD como texto, sin que la zona horaria del aparato la corra un día. */
export function formatDay(dateKey: string, style: DayStyle = 'short'): string {
  const text = new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('es-CL', { ...DAY_STYLES[style], timeZone: 'UTC' });
  return text.replace(/\./g, '').replace(/-/g, ' ').replace(',', '');
}

export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/** "a las 14:32", o "el 31 dic a las 14:32" si fue otro día. */
export function formatMoment(iso: string): string {
  const day = (date: Date) => new Intl.DateTimeFormat('en-CA').format(date);
  const obtained = day(new Date(iso));
  return `${obtained === day(new Date()) ? '' : `el ${formatDay(obtained)} `}a las ${formatClock(iso)}`;
}

function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

const EXCHANGE_ZONES = { ny: 'America/New_York', santiago: 'America/Santiago' } as const;

/** ¿El precio es de la jornada de hoy? Si no, hay que hablar de "última sesión". */
export function isFromToday(quote: MarketQuote): boolean {
  if (!quote.sessionDate) return false;
  return quote.sessionDate >= todayIn(EXCHANGE_ZONES[quote.symbol.endsWith('.SN') ? 'santiago' : 'ny']);
}

function exchangePhrase(exchange: ExchangeStatus, plural: boolean): string {
  const today = todayIn(EXCHANGE_ZONES[exchange.id]);
  const [is, closed, opens] = plural ? ['están abiertas', 'están cerradas', 'abren'] : ['está abierta', 'está cerrada', 'abre'];
  if (exchange.state === 'open') return is;
  if (!exchange.opensOn) return closed;
  if (exchange.opensOn === today) return `${opens} hoy`;
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  const when = exchange.opensOn === tomorrow ? 'mañana' : `el ${formatDay(exchange.opensOn, 'long')}`;
  return `${closed} y ${opens} ${when}`;
}

const exchangeName = (exchange: ExchangeStatus): string => (exchange.id === 'ny' ? 'Nueva York' : 'Santiago');

/** "Nueva York y Santiago están cerradas y abren el lunes 4 de enero." */
export function describeExchanges(exchanges: ExchangeStatus[]): string {
  if (exchanges.length === 0) return '';
  const phrases = exchanges.map((ex) => exchangePhrase(ex, false));
  if (exchanges.length > 1 && phrases.every((p) => p === phrases[0])) {
    return `${exchanges.map(exchangeName).join(' y ')} ${exchangePhrase(exchanges[0], true)}.`;
  }
  return `${exchanges.map((ex, i) => `${exchangeName(ex)} ${phrases[i]}`).join('; ')}.`;
}

/** Versión de dos palabras para la franja de la portada. */
export function summarizeExchanges(exchanges: ExchangeStatus[]): string {
  const open = exchanges.filter((ex) => ex.state === 'open');
  if (open.length === 0) return 'Bolsas cerradas';
  return open.length === exchanges.length ? 'Bolsas abiertas' : `${exchangeName(open[0])} abierta`;
}
