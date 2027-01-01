import { useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type { ExchangeStatus, MarketHistoryRange, MarketQuote } from '../../../shared/types';
import {
  describeExchanges,
  formatDay,
  formatMoment,
  formatPrice,
  formatPriceNumber,
  isFromToday,
  MARKET_GROUPS,
  symbolHint,
} from '../lib/markets';
import { formatRelativeTime } from '../lib/sections';
import { PriceChange } from './PriceChange';
import { QuoteSheet } from './QuoteSheet';
import { Sparkline } from './Sparkline';

interface BolsaDashboardProps {
  quotes: MarketQuote[];
  exchanges?: ExchangeStatus[];
  updatedAt: string | null;
  refreshing: boolean;
  onRefresh: () => Promise<void>;
  onAddTicker: (symbol: string) => Promise<void>;
  onRemoveTicker: (symbol: string) => Promise<void>;
}

type SortOrder = 'list' | 'up' | 'down';
type OpenQuote = (quote: MarketQuote, event: MouseEvent<HTMLElement>) => void;

const SORT_OPTIONS: Array<{ id: SortOrder; label: string }> = [
  { id: 'list', label: 'Mi lista' },
  { id: 'up', label: 'Más suben' },
  { id: 'down', label: 'Más bajan' },
];

function sortQuotes(quotes: MarketQuote[], order: SortOrder): MarketQuote[] {
  if (order === 'list') return quotes;
  const direction = order === 'up' ? -1 : 1;
  // Los que no tienen variación van siempre al final.
  return [...quotes].sort((a, b) => {
    if (a.changePercent === null || b.changePercent === null) {
      return Number(a.changePercent === null) - Number(b.changePercent === null);
    }
    return (a.changePercent - b.changePercent) * direction;
  });
}

/** La jornada que comparten casi todos los precios del grupo; las excepciones se marcan en su fila. */
function mainSession(quotes: MarketQuote[]): string | null {
  const counts = new Map<string, number>();
  for (const { sessionDate } of quotes) if (sessionDate) counts.set(sessionDate, (counts.get(sessionDate) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function BolsaDashboard({
  quotes,
  exchanges = [],
  updatedAt,
  refreshing,
  onRefresh,
  onAddTicker,
  onRemoveTicker,
}: BolsaDashboardProps) {
  const [order, setOrder] = useState<SortOrder>('list');
  const [openSymbol, setOpenSymbol] = useState<string | null>(null);
  const [range, setRange] = useState<MarketHistoryRange>('1m');
  const openerRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const openQuote = quotes.find((q) => q.symbol === openSymbol) ?? null;
  const keptCount = quotes.filter((q) => q.keptFrom).length;

  const handleOpen: OpenQuote = (quote, event) => {
    openerRef.current = event.currentTarget;
    setOpenSymbol(quote.symbol);
  };

  const handleClose = () => {
    setOpenSymbol(null);
    // La ficha se desmonta primero. Si la fila ya no existe (se quitó de la lista), el foco va al título.
    requestAnimationFrame(() => {
      (openerRef.current?.isConnected ? openerRef.current : titleRef.current)?.focus();
    });
  };

  return (
    <section aria-labelledby="bolsa-title" className="space-y-6">
      <h2 id="bolsa-title" ref={titleRef} tabIndex={-1} className="sr-only">
        Precios
      </h2>
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-1">
          <MarketSummary quotes={quotes} exchanges={exchanges} onOpen={handleOpen} />
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={refreshing}
            className="inline-flex min-h-11 items-center gap-2 text-[13px] text-[var(--ink-soft)] hover:text-[var(--ink)]"
          >
            <span>{updatedAt ? `Precios de ${formatRelativeTime(updatedAt).toLowerCase()}` : 'Sin precios aún'}</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`}
                aria-hidden="true"
              />
              {refreshing ? 'Actualizando…' : 'Actualizar'}
            </span>
          </button>
        </div>
        {keptCount > 0 && (
          <p className="text-sm text-[var(--warn)]">
            Yahoo Finance no respondió por {keptCount === 1 ? 'un valor' : `${keptCount} valores`}. Mostramos su último precio, con
            la hora en que lo obtuvimos.
          </p>
        )}
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-x-5 text-[13px]" role="group" aria-label="Ordenar por cambio">
          <span className="text-[var(--ink-soft)]">Orden</span>
          {SORT_OPTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={order === id}
              onClick={() => setOrder(id)}
              className={`min-h-11 underline-offset-[6px] ${
                order === id
                  ? 'font-semibold text-[var(--ink)] underline decoration-[var(--accent)] decoration-2'
                  : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-1 grid items-start gap-x-8 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
          {MARKET_GROUPS.map((group) => {
            const inGroup = quotes.filter((q) => q.group === group.id);
            if (inGroup.length === 0) return null;
            const session = mainSession(inGroup);
            const today = inGroup.some((q) => q.sessionDate === session && isFromToday(q));
            return (
              <div key={group.id} className="border-t-2 border-[var(--ink)] pt-2.5">
                <h3 className="text-[15px] font-semibold">{group.title}</h3>
                <p className="text-[13px] text-[var(--ink-soft)]">
                  {session && (today ? 'Precios de hoy' : `Última sesión: ${formatDay(session, 'long')}`)}
                </p>
                <div
                  aria-hidden="true"
                  className="mt-2 grid grid-cols-[minmax(0,1fr)_3rem_4.25rem_4.25rem] gap-x-2.5 pb-1 text-right text-[11px] text-[var(--ink-soft)]"
                >
                  <span className="text-left">Nombre</span>
                  <span className="text-center">10 días</span>
                  <span>{group.unit}</span>
                  <span>Cambio</span>
                </div>
                <ul>
                  {sortQuotes(inGroup, order).map((q) => (
                    <QuoteRow key={q.symbol} quote={q} groupCurrency={group.currency} groupSession={session} onOpen={handleOpen} />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        {quotes.length === 0 && (
          <p className="border-t border-[var(--line)] py-6 text-sm text-[var(--ink-soft)]">
            Todavía no hay precios. Toca “Actualizar” o agrega una acción.
          </p>
        )}
      </div>

      <AddTicker onAdd={onAddTicker} />

      {openQuote && (
        <QuoteSheet
          key={openQuote.symbol}
          quote={openQuote}
          range={range}
          onRangeChange={setRange}
          onClose={handleClose}
          onRemove={onRemoveTicker}
        />
      )}
    </section>
  );
}

function MarketSummary({ quotes, exchanges, onOpen }: { quotes: MarketQuote[]; exchanges: ExchangeStatus[]; onOpen: OpenQuote }) {
  const summary = useMemo(() => {
    const valid = quotes.filter((q) => q.changePercent !== null);
    if (valid.length === 0) return null;
    const [best] = sortQuotes(valid, 'up');
    const [worst] = sortQuotes(valid, 'down');
    return {
      today: valid.every(isFromToday),
      up: valid.filter((q) => (q.changePercent ?? 0) > 0).length,
      down: valid.filter((q) => (q.changePercent ?? 0) < 0).length,
      best: (best.changePercent ?? 0) > 0 ? best : null,
      worst: (worst.changePercent ?? 0) < 0 ? worst : null,
    };
  }, [quotes]);

  const leader = (title: string, quote: MarketQuote) => (
    <button type="button" onClick={(event) => onOpen(quote, event)} className="group min-h-11 text-left">
      {title}:{' '}
      <span className="font-semibold text-[var(--ink)] underline decoration-[var(--line)] decoration-2 underline-offset-4 group-hover:decoration-[var(--accent)]">
        {quote.label}
      </span>
      <PriceChange percent={quote.changePercent} className="ml-1.5" />
    </button>
  );

  return (
    <div className="max-w-3xl text-[15px] leading-relaxed text-[var(--ink-soft)]">
      <p>
        {describeExchanges(exchanges)}{' '}
        {summary &&
          (summary.today
            ? `Hoy suben ${summary.up} de tus valores y bajan ${summary.down}.`
            : `En la última sesión subieron ${summary.up} de tus valores y bajaron ${summary.down}.`)}
      </p>
      {summary && (
        <div className="flex flex-wrap gap-x-7">
          {summary.best && leader('Mayor alza', summary.best)}
          {summary.worst && leader('Mayor baja', summary.worst)}
        </div>
      )}
    </div>
  );
}

function QuoteRow({
  quote,
  groupCurrency,
  groupSession,
  onOpen,
}: {
  quote: MarketQuote;
  groupCurrency: string | null;
  groupSession: string | null;
  onOpen: OpenQuote;
}) {
  const otherCurrency = groupCurrency !== null && quote.price !== null && quote.currency !== groupCurrency;
  const otherDate = quote.sessionDate && quote.sessionDate !== groupSession ? formatDay(quote.sessionDate) : null;
  const details = [symbolHint(quote.symbol), otherCurrency ? quote.currency : null, otherDate].filter(Boolean).join(', ');
  const warning = quote.keptFrom ? `Obtenido ${formatMoment(quote.keptFrom)}` : !quote.ok ? 'Sin datos por ahora' : null;

  return (
    <li className="border-t border-[var(--line)]">
      <button
        type="button"
        onClick={(event) => onOpen(quote, event)}
        className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_3rem_4.25rem_4.25rem] items-center gap-x-2.5 py-1.5 text-left transition-colors hover:bg-[var(--paper-muted)]/60"
      >
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-sm font-semibold">{quote.label}</span>
          <span className={`block truncate text-xs ${warning || quote.stale ? 'text-[var(--warn)]' : 'text-[var(--ink-soft)]'}`}>
            {warning ?? details}
          </span>
        </span>
        <span className="flex justify-center">
          <Sparkline values={quote.sparkline} width={48} height={22} />
        </span>
        <span className="text-right text-sm tabular-nums">
          <span aria-hidden="true">{formatPriceNumber(quote.price, quote.currency, quote.symbol)}</span>
          <span className="sr-only">{formatPrice(quote.price, quote.currency, quote.symbol)}</span>
        </span>
        <span className="text-right text-[13px]">
          <PriceChange percent={quote.changePercent} />
        </span>
      </button>
    </li>
  );
}

function AddTicker({ onAdd }: { onAdd: (symbol: string) => Promise<void> }) {
  const [symbol, setSymbol] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!symbol.trim()) {
      setError('Escribe el código de la acción, por ejemplo ENELCHILE o AMD.');
      return;
    }
    setAdding(true);
    setError(null);
    try {
      await onAdd(symbol.trim());
      setSymbol('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar esa acción.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="border-t border-[var(--line)] pt-4">
      <label htmlFor="add-ticker" className="text-[15px] font-semibold">
        Agregar una acción
      </label>
      <p id="add-ticker-help" className="mt-0.5 max-w-xl text-[13px] leading-relaxed text-[var(--ink-soft)]">
        Escribe su código de bolsa: ENELCHILE en Santiago, AMD en Nueva York. Si está en las dos, agrega .SN para elegir Santiago
        (LTM.SN).
      </p>
      <div className="mt-2 flex gap-2">
        <input
          id="add-ticker"
          type="text"
          value={symbol}
          onChange={(event) => {
            setSymbol(event.target.value);
            setError(null);
          }}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
          aria-describedby={error ? 'add-ticker-error' : 'add-ticker-help'}
          aria-invalid={error !== null}
          className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 text-base uppercase sm:max-w-60 sm:text-sm"
        />
        <button
          type="submit"
          disabled={adding}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 text-sm font-semibold text-[var(--paper)] disabled:opacity-60"
        >
          {adding && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {adding ? 'Buscando…' : 'Agregar'}
        </button>
      </div>
      {error && (
        <p id="add-ticker-error" role="alert" className="mt-2 text-sm text-[var(--accent)]">
          {error}
        </p>
      )}
    </form>
  );
}
