import { TrendingDown, TrendingUp } from 'lucide-react';
import type { ExchangeStatus, MarketQuote } from '../../../shared/types';
import {
  formatQuoteDate,
  formatQuotePrice,
  getExchangeBadgeMeta,
  getExchangeShortName,
} from '../lib/sections';
import { Sparkline } from './Sparkline';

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
      className="max-w-full space-y-2 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2.5 shadow-sm sm:px-4"
    >
      {(exchanges.length > 0 || benchmarks.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {exchanges.map((ex) => {
              const badge = getExchangeBadgeMeta(ex.state);
              const shortName = getExchangeShortName(ex);
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={onOpenBolsa}
                  title={`${ex.name}: ${ex.label} (${ex.localHours})`}
                  aria-label={`${ex.name}: ${ex.label}. ${ex.localHours}`}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition hover:opacity-85 ${badge.pillClass}`}
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${badge.dotClass}`} />
                  <span className="whitespace-nowrap">
                    {shortName} · {ex.label}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenBolsa}
            className="shrink-0 rounded-full bg-[#0f5257]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#0c4246] transition hover:bg-[#0f5257]/20 dark:bg-[#5ec2c6]/15 dark:text-[#8fdde0]"
          >
            Ver Watchlist →
          </button>
        </div>
      )}

      {benchmarks.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-0.5 lg:grid lg:grid-cols-5 lg:gap-2.5 lg:overflow-visible lg:pb-0">
          {benchmarks.map((q) => {
            const pct = q.changePercent ?? 0;
            const positive = pct >= 0;
            return (
              <button
                key={q.symbol}
                type="button"
                onClick={onOpenBolsa}
                className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5 text-left transition hover:border-[#0f5257]/60 hover:bg-[var(--paper-elevated)] lg:min-w-0"
              >
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
                    {q.label}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1">
                    <span className="text-xs font-bold tabular-nums text-[var(--ink)]">
                      {formatQuotePrice(q.price, q.currency, q.symbol)}
                    </span>
                    {q.stale && (
                      <span className="whitespace-nowrap rounded bg-[var(--warn-soft)] px-1 py-0.5 text-[9.5px] font-semibold text-[var(--warn)]">
                        {formatQuoteDate(q.marketTime)}
                      </span>
                    )}
                    {q.changePercent !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9.5px] font-semibold tabular-nums ${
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
                <Sparkline values={q.sparkline} positive={positive} width={38} height={18} />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
