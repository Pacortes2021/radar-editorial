import { ChevronRight } from 'lucide-react';
import type { ExchangeStatus, MarketQuote } from '../../../shared/types';
import { describeExchanges, formatDay, formatMoment, formatPrice, summarizeExchanges } from '../lib/markets';
import { PriceChange } from './PriceChange';

interface MarketStripProps {
  quotes: MarketQuote[];
  exchanges?: ExchangeStatus[];
  onOpenBolsa: () => void;
}

export function MarketStrip({ quotes, exchanges = [], onOpenBolsa }: MarketStripProps) {
  const benchmarks = quotes.filter((q) => q.group === 'indices' && q.ok).slice(0, 5);
  if (benchmarks.length === 0 && exchanges.length === 0) return null;

  return (
    <section
      aria-label="Indicadores de mercado"
      className="flex items-stretch gap-x-5 overflow-x-auto border-y border-[var(--line)] text-[13px] [scrollbar-width:none] lg:justify-between lg:gap-x-3 [&::-webkit-scrollbar]:hidden"
    >
      {benchmarks.map((q) => (
        <button
          key={q.symbol}
          type="button"
          onClick={onOpenBolsa}
          className="group flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap"
        >
          <span className="text-[var(--ink-soft)] group-hover:text-[var(--ink)]">{q.label}</span>
          <span className="font-semibold tabular-nums text-[var(--ink)]">{formatPrice(q.price, q.currency, q.symbol)}</span>
          {q.stale ? (
            <span className="text-[var(--warn)]">{q.sessionDate ? `del ${formatDay(q.sessionDate)}` : 'dato antiguo'}</span>
          ) : (
            q.changePercent !== null && <PriceChange percent={q.changePercent} />
          )}
          {q.keptFrom && !q.stale && <span className="text-[var(--warn)]">obtenido {formatMoment(q.keptFrom)}</span>}
        </button>
      ))}
      <button
        type="button"
        onClick={onOpenBolsa}
        title={describeExchanges(exchanges)}
        className="flex min-h-11 shrink-0 items-center gap-0.5 font-semibold whitespace-nowrap text-[var(--accent)] hover:underline"
      >
        <span>{exchanges.length > 0 ? summarizeExchanges(exchanges) : 'Ver la bolsa'}</span>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </section>
  );
}
