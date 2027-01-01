import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { ExternalLink, Loader2, X } from 'lucide-react';
import { api } from '../api';
import type { MarketHistory, MarketHistoryRange, MarketQuote, TickerHeadline } from '../../../shared/types';
import {
  formatChange,
  formatDay,
  formatMoment,
  formatPercent,
  formatPrice,
  formatShares,
  HISTORY_RANGES,
  isFromToday,
  priceUnit,
  symbolHint,
} from '../lib/markets';
import { formatRelativeTime } from '../lib/sections';
import { dayOf, describePoint, PriceChart } from './PriceChart';
import { PriceChange } from './PriceChange';

interface QuoteSheetProps {
  quote: MarketQuote;
  range: MarketHistoryRange;
  onRangeChange: (range: MarketHistoryRange) => void;
  onClose: () => void;
  onRemove: (symbol: string) => Promise<void>;
}

/** Ficha de una acción: ventana en el computador, hoja inferior en el celular. */
export function QuoteSheet({ quote, range, onRangeChange, onClose, onRemove }: QuoteSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const { overflow } = document.body.style;
    dialog?.showModal();
    dialog?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  const closeOnBackdrop = (event: MouseEvent) => {
    if (event.target === dialogRef.current) onClose();
  };

  const price = (value: number | null | undefined) => formatPrice(value ?? null, quote.currency, quote.symbol);
  const session = quote.sessionDate ? formatDay(quote.sessionDate, 'long') : null;
  const facts = [
    { label: 'Cierre anterior', value: quote.previousClose !== null ? price(quote.previousClose) : null },
    {
      label: 'Mínimo y máximo de la jornada',
      value: quote.dayLow && quote.dayHigh && !quote.stale ? `${price(quote.dayLow)} a ${price(quote.dayHigh)}` : null,
    },
    { label: 'Acciones transadas', value: quote.volume && !quote.symbol.startsWith('^') && !quote.stale ? formatShares(quote.volume) : null },
  ].filter((fact) => fact.value !== null);

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-labelledby="quote-sheet-title"
      onClick={closeOnBackdrop}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        // App también escucha el teclado en window: sin esto, Escape cerraría además lo que haya detrás.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      className="animate-modal-in mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none flex-col overflow-hidden rounded-t-2xl bg-[var(--paper-elevated)] text-[var(--ink)] shadow-xl outline-none backdrop:bg-black/50 open:flex sm:m-auto sm:max-w-2xl sm:rounded-2xl"
    >
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--line)] py-3 pr-2 pl-4 sm:pr-3 sm:pl-6">
        <div className="min-w-0 pt-1">
          <h2 id="quote-sheet-title" className="font-editorial text-3xl leading-none">
            {quote.label}
          </h2>
          <p className="mt-1.5 text-[13px] text-[var(--ink-soft)]">
            {quote.symbol.endsWith('=F') ? 'Precio a futuro en Nueva York' : symbolHint(quote.symbol)}
            {quote.group === 'ny' ? ', Nueva York' : quote.group === 'santiago' ? ', Santiago' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ficha"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--ink-soft)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div className="relative space-y-7 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
        <div>
          <p className="text-4xl font-semibold tracking-tight">
            {price(quote.price)}
            <span className="ml-1.5 text-sm font-normal tracking-normal text-[var(--ink-soft)]">{priceUnit(quote.symbol)}</span>
          </p>
          {quote.stale ? (
            <p className="mt-1 text-sm text-[var(--warn)]">Yahoo no actualiza este precio desde el {session}.</p>
          ) : quote.changePercent !== null && quote.change !== null ? (
            <p className="mt-1 text-sm text-[var(--ink-soft)]">
              <PriceChange
                percent={quote.changePercent}
                text={`${formatChange(quote.change, quote)} (${formatPercent(quote.changePercent)})`}
              />{' '}
              {isFromToday(quote) ? 'hoy' : `en la última sesión, ${session}`}
            </p>
          ) : (
            <p className="mt-1 text-sm text-[var(--ink-soft)]">
              {quote.ok ? 'No hay un cierre anterior para comparar.' : 'Yahoo Finance no respondió. Prueba actualizar los precios.'}
            </p>
          )}
          {quote.keptFrom && (
            <p className="mt-1 text-sm text-[var(--warn)]">
              Yahoo Finance no respondió ahora. Este precio lo obtuvimos {formatMoment(quote.keptFrom)}.
            </p>
          )}
        </div>

        <PriceHistory quote={quote} range={range} onRangeChange={onRangeChange} formatValue={price} />

        {facts.length > 0 && (
          <dl className="divide-y divide-[var(--line)] border-y border-[var(--line)] text-sm">
            {facts.map((fact) => (
              <div key={fact.label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
                <dt className="text-[var(--ink-soft)]">{fact.label}</dt>
                <dd className="font-medium tabular-nums">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <TickerNews quote={quote} />
        <RemoveTicker quote={quote} onRemove={onRemove} onClose={onClose} />
      </div>
    </dialog>
  );
}

function PriceHistory({
  quote,
  range,
  onRangeChange,
  formatValue,
}: Pick<QuoteSheetProps, 'quote' | 'range' | 'onRangeChange'> & { formatValue: (price: number) => string }) {
  const [history, setHistory] = useState<MarketHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setError(null);
    api
      .getMarketHistory(quote.symbol, range)
      .then((res) => current && setHistory(res))
      .catch((err) => current && setError(err instanceof Error ? err.message : 'No se pudo cargar el gráfico.'));
    return () => {
      current = false;
    };
  }, [quote.symbol, range, attempt]);

  const loading = !error && history?.range !== range;
  const hasPoints = history !== null && history.points.length > 1;
  const extremes = hasPoints
    ? history.points.reduce(
        (acc, p) => ({ low: p.price < acc.low.price ? p : acc.low, high: p.price > acc.high.price ? p : acc.high }),
        { low: history.points[0], high: history.points[0] },
      )
    : null;

  return (
    <section aria-label="Historia del precio">
      <div role="group" aria-label="Período" className="flex gap-5 border-b border-[var(--line)]">
        {HISTORY_RANGES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={range === id}
            onClick={() => onRangeChange(id)}
            className={`-mb-px min-h-11 border-b-2 text-sm whitespace-nowrap ${
              range === id
                ? 'border-[var(--accent)] font-semibold text-[var(--ink)]'
                : 'border-transparent text-[var(--ink-soft)] hover:text-[var(--ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <div role="alert" className="flex min-h-64 flex-col items-center justify-center gap-2 text-center text-sm text-[var(--ink-soft)]">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="min-h-11 px-3 font-semibold text-[var(--accent)] hover:underline"
          >
            Reintentar
          </button>
        </div>
      ) : !history ? (
        <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-[var(--ink-soft)]">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span>Cargando la historia del precio…</span>
        </div>
      ) : (
        <div aria-busy={loading} className={`transition-opacity motion-reduce:transition-none ${loading ? 'opacity-45' : ''}`}>
          {hasPoints && extremes && history.changePercent !== null ? (
            <>
              <p className="py-3 text-sm text-[var(--ink-soft)]">
                <PriceChange percent={history.changePercent} /> desde el {formatDay(dayOf(history.points[0].at), 'full')},
                cuando estaba en {formatValue(history.points[0].price)}.
              </p>
              <div className="pt-4">
                <PriceChart history={history} name={quote.label} formatValue={formatValue} />
              </div>
              <p className="pt-3 text-[13px] text-[var(--ink-soft)]">
                Más bajo: <span className="font-medium text-[var(--ink)]">{formatValue(extremes.low.price)}</span>,{' '}
                {describePoint(extremes.low.at)}. Más alto:{' '}
                <span className="font-medium text-[var(--ink)]">{formatValue(extremes.high.price)}</span>,{' '}
                {describePoint(extremes.high.at)}.
              </p>
              {history.note && <p className="pt-1 text-[13px] text-[var(--ink-soft)]">{history.note}</p>}
              <details className="pt-1">
                <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-[var(--accent)] hover:underline">
                  Ver los precios en una tabla
                </summary>
                <div className="relative max-h-64 overflow-y-auto">
                  <table className="w-full text-[13px]">
                    <caption className="sr-only">Precio de {quote.label}, del más reciente al más antiguo</caption>
                    <thead className="text-left text-[var(--ink-soft)]">
                      <tr>
                        <th scope="col" className="py-1.5 font-medium">Fecha</th>
                        <th scope="col" className="py-1.5 pr-3 text-right font-medium">Precio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...history.points].reverse().map((p) => (
                        <tr key={p.at} className="border-t border-[var(--line)]">
                          <td className="py-1.5">{history.intraday ? describePoint(p.at) : formatDay(p.at, 'full')}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{formatValue(p.price)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p className="flex min-h-64 items-center justify-center text-center text-sm text-[var(--ink-soft)]">{history.note}</p>
          )}
        </div>
      )}
    </section>
  );
}

function TickerNews({ quote }: { quote: MarketQuote }) {
  const [headlines, setHeadlines] = useState<TickerHeadline[] | null>(null);

  useEffect(() => {
    let current = true;
    api
      .getTickerNews(quote.symbol)
      .then((res) => current && setHeadlines(res.headlines))
      .catch(() => current && setHeadlines([]));
    return () => {
      current = false;
    };
  }, [quote.symbol]);

  return (
    <section>
      <h3 className="font-editorial text-2xl">Noticias sobre {quote.label}</h3>
      {quote.group === 'ny' && <p className="text-[13px] text-[var(--ink-soft)]">En inglés, desde Yahoo Finance.</p>}
      {headlines === null ? (
        <p className="py-3 text-sm text-[var(--ink-soft)]">Buscando titulares…</p>
      ) : headlines.length === 0 ? (
        <p className="py-3 text-sm text-[var(--ink-soft)]">No encontramos titulares recientes.</p>
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {headlines.map((h, i) => (
            <li key={`${h.url}-${i}`}>
              <a href={h.url} target="_blank" rel="noreferrer" className="group flex items-start justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block text-[15px] leading-snug group-hover:text-[var(--accent)]">{h.title}</span>
                  <span className="mt-0.5 block text-xs text-[var(--ink-soft)]">
                    {h.source}, {formatRelativeTime(h.publishedAt).toLowerCase()}
                  </span>
                </span>
                <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)]" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RemoveTicker({ quote, onRemove, onClose }: Pick<QuoteSheetProps, 'quote' | 'onRemove' | 'onClose'>) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'removing'>('idle');
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setStep('removing');
    setError(null);
    try {
      await onRemove(quote.symbol);
      onClose();
    } catch {
      setStep('confirm');
      setError('No se pudo quitar. Prueba de nuevo.');
    }
  };

  return (
    <div className="border-t border-[var(--line)] pt-3 text-sm">
      {step === 'idle' ? (
        <button
          type="button"
          onClick={() => setStep('confirm')}
          className="min-h-11 text-[var(--ink-soft)] underline-offset-4 hover:text-[var(--accent)] hover:underline"
        >
          Quitar de mi lista
        </button>
      ) : (
        <div role="group" aria-label={`Quitar ${quote.label}`}>
          <p>
            ¿Quitar <strong className="font-semibold">{quote.label}</strong> de tu lista? Para volver a tenerla, agrégala con el
            código <strong className="font-semibold">{quote.symbol}</strong>.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setStep('idle')}
              disabled={step === 'removing'}
              className="min-h-11 rounded-xl border border-[var(--line)] px-4 font-semibold hover:border-[var(--ink-soft)]"
            >
              No, dejarla
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={step === 'removing'}
              className="min-h-11 rounded-xl bg-[var(--accent)] px-4 font-semibold text-[var(--accent-ink)] disabled:opacity-60"
            >
              {step === 'removing' ? 'Quitando…' : 'Sí, quitar'}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-[var(--accent)]">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
