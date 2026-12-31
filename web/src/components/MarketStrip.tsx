import { TrendingDown, TrendingUp } from 'lucide-react';
import type { MarketQuote } from '../../../shared/types';
import { formatQuotePrice } from '../lib/sections';
import { Sparkline } from './Sparkline';

interface MarketStripProps {
  quotes: MarketQuote[];
  onOpenBolsa: () => void;
}

export function MarketStrip({ quotes, onOpenBolsa }: MarketStripProps) {
  const benchmarks = quotes.filter((q) => q.group === 'indices' && q.ok).slice(0, 5);
  if (benchmarks.length === 0) return null;

  return (
    <section
      aria-label="Indicadores de mercado"
      className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2.5 shadow-sm sm:px-4"
    >
      <div className="flex items-center gap-3 overflow-x-auto pb-0.5">
        <div className="flex flex-1 items-center gap-2.5 sm:gap-3">
          {benchmarks.map((q) => {
            const pct = q.changePercent ?? 0;
            const positive = pct >= 0;
            return (
              <button
                key={q.symbol}
                type="button"
                onClick={onOpenBolsa}
                className="flex shrink-0 items-center gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 text-left transition hover:border-[#0f5257]/60 hover:bg-[var(--paper-elevated)]"
              >
                <div className="leading-tight">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
                    {q.label}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span className="text-xs font-bold tabular-nums text-[var(--ink)]">
                      {formatQuotePrice(q.price, q.currency, q.symbol)}
                    </span>
                    {q.changePercent !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold tabular-nums ${
                          positive
                            ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                            : 'bg-[#b42318]/12 text-[#b42318] dark:text-[#f87171]'
                        }`}
                      >
                        {positive ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                        {positive ? '+' : ''}
                        {pct.toFixed(2)}%
                      </span>
                    )}
                  </div>
                </div>
                <Sparkline values={q.sparkline} positive={positive} width={44} height={18} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenBolsa}
          className="hidden shrink-0 rounded-xl bg-[#0f5257]/10 px-3 py-2 text-[11px] font-semibold text-[#0c4246] transition hover:bg-[#0f5257]/20 dark:bg-[#5ec2c6]/15 dark:text-[#8fdde0] lg:inline-flex"
        >
          Ver Watchlist →
        </button>
      </div>
    </section>
  );
}
