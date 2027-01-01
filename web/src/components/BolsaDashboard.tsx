import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  ExchangeStatus,
  MarketQuote,
  MarketSymbolGroup,
  TickerHeadline,
} from '../../../shared/types';
import {
  formatQuoteDate,
  formatQuotePrice,
  formatRelativeTime,
  formatVolume,
  getExchangeBadgeMeta,
} from '../lib/sections';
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

const GROUP_TABS: Array<{ id: 'todos' | MarketSymbolGroup; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'indices', label: 'Índices y Cobre' },
  { id: 'ny', label: 'Wall Street (NY)' },
  { id: 'santiago', label: 'Bolsa de Santiago' },
];

export function BolsaDashboard({
  quotes,
  exchanges = [],
  updatedAt,
  refreshing,
  onRefresh,
  onAddTicker,
  onRemoveTicker,
}: BolsaDashboardProps) {
  const [groupFilter, setGroupFilter] = useState<'todos' | MarketSymbolGroup>('todos');
  const [newSymbol, setNewSymbol] = useState('');
  const [adding, setAdding] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<MarketQuote | null>(null);
  const [headlines, setHeadlines] = useState<TickerHeadline[]>([]);
  const [loadingNews, setLoadingNews] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);

  const visibleQuotes =
    groupFilter === 'todos' ? quotes : quotes.filter((q) => q.group === groupFilter);

  const activeQuote = selectedSymbol
    ? quotes.find((q) => q.symbol === selectedSymbol.symbol) ?? selectedSymbol
    : null;

  const pulse = useMemo(() => {
    const valid = quotes.filter(
      (q) => q.ok && q.changePercent !== null && Number.isFinite(q.changePercent),
    );
    if (valid.length === 0) return null;

    let up = 0;
    let down = 0;
    let flat = 0;
    let best: MarketQuote | null = null;
    let worst: MarketQuote | null = null;

    for (const q of valid) {
      const pct = q.changePercent as number;
      if (pct > 0) {
        up += 1;
        if (!best || pct > (best.changePercent as number)) best = q;
      } else if (pct < 0) {
        down += 1;
        if (!worst || pct < (worst.changePercent as number)) worst = q;
      } else {
        flat += 1;
      }
    }

    const total = valid.length;
    return {
      total,
      up,
      down,
      flat,
      best,
      worst,
    };
  }, [quotes]);

  const handleAdd = async () => {
    const clean = newSymbol.trim();
    if (!clean) return;
    setAdding(true);
    try {
      await onAddTicker(clean);
      setNewSymbol('');
    } finally {
      setAdding(false);
    }
  };

  const openTickerDetails = async (quote: MarketQuote, shouldScroll = false) => {
    setSelectedSymbol(quote);
    setHeadlines([]);
    setLoadingNews(true);
    if (shouldScroll) {
      window.requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
    try {
      const res = await api.getTickerNews(quote.symbol);
      setHeadlines(res.headlines);
    } catch {
      setHeadlines([]);
    } finally {
      setLoadingNews(false);
    }
  };

  const handleInspectTicker = async (quote: MarketQuote) => {
    if (selectedSymbol?.symbol === quote.symbol) {
      setSelectedSymbol(null);
      return;
    }
    await openTickerDetails(quote);
  };

  const has52WeekRange =
    activeQuote !== null &&
    typeof activeQuote.fiftyTwoWeekLow === 'number' &&
    typeof activeQuote.fiftyTwoWeekHigh === 'number' &&
    Number.isFinite(activeQuote.fiftyTwoWeekLow) &&
    Number.isFinite(activeQuote.fiftyTwoWeekHigh) &&
    activeQuote.fiftyTwoWeekHigh > activeQuote.fiftyTwoWeekLow;

  const hasDayRange =
    activeQuote !== null &&
    typeof activeQuote.dayLow === 'number' &&
    typeof activeQuote.dayHigh === 'number' &&
    Number.isFinite(activeQuote.dayLow) &&
    Number.isFinite(activeQuote.dayHigh);

  const hasVolume =
    activeQuote !== null &&
    typeof activeQuote.volume === 'number' &&
    Number.isFinite(activeQuote.volume) &&
    activeQuote.volume > 0;

  const showContextCard = Boolean(activeQuote && (has52WeekRange || hasDayRange || hasVolume));

  const fiftyTwoWeekPosition = (() => {
    if (!activeQuote || !has52WeekRange || activeQuote.price === null) return null;
    const low = activeQuote.fiftyTwoWeekLow as number;
    const high = activeQuote.fiftyTwoWeekHigh as number;
    return Math.min(100, Math.max(0, ((activeQuote.price - low) / (high - low)) * 100));
  })();

  return (
    <section className="space-y-5 rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#0f5257] dark:text-[#7ed4d7]">
            Watchlist y cotizaciones en vivo
          </p>
          <h3 className="font-editorial text-3xl text-[var(--ink)]">
            Wall Street, Santiago (IPSA) y tus acciones
          </h3>
          {exchanges.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {exchanges.map((ex) => {
                const badge = getExchangeBadgeMeta(ex.state);
                return (
                  <span
                    key={ex.id}
                    className={`inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${badge.pillClass}`}
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${badge.dotClass}`} />
                    <span>{ex.name}:</span>
                    <span>{ex.label}</span>
                    <span className="font-normal opacity-80">· {ex.localHours}</span>
                  </span>
                );
              })}
            </div>
          )}
          <p className="text-xs text-[var(--ink-soft)]">
            Haz clic en cualquier acción para ver sus últimos titulares y reportes de ganancias.
            {updatedAt ? ` · Actualizado ${formatRelativeTime(updatedAt).toLowerCase()}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={refreshing}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[#0f5257] disabled:opacity-60"
        >
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          <span>Actualizar precios</span>
        </button>
      </div>

      {/* Pulso de hoy en tu Watchlist */}
      {pulse && (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
              <Activity className="h-3.5 w-3.5 text-[#0f5257] dark:text-[#7ed4d7]" />
              <span>Pulso de hoy en tu Watchlist</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium tabular-nums text-[var(--ink-soft)]">
              <span className="text-[var(--ok)]">{pulse.up} al alza</span>
              <span>·</span>
              <span className="text-[#b42318] dark:text-[#f87171]">{pulse.down} a la baja</span>
              {pulse.flat > 0 && (
                <>
                  <span>·</span>
                  <span>{pulse.flat} sin cambio</span>
                </>
              )}
            </div>
          </div>

          <div
            role="img"
            aria-label={`${pulse.up} acciones al alza, ${pulse.down} a la baja y ${pulse.flat} sin cambio`}
            className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--paper-muted)]"
          >
            {pulse.up > 0 && (
              <div
                style={{ width: `${(pulse.up / pulse.total) * 100}%` }}
                className="h-full bg-[var(--ok)] transition-all"
              />
            )}
            {pulse.flat > 0 && (
              <div
                style={{ width: `${(pulse.flat / pulse.total) * 100}%` }}
                className="h-full bg-[var(--line)] transition-all"
              />
            )}
            {pulse.down > 0 && (
              <div
                style={{ width: `${(pulse.down / pulse.total) * 100}%` }}
                className="h-full bg-[#b42318] transition-all dark:bg-[#f87171]"
              />
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {pulse.best ? (
              <button
                type="button"
                onClick={() => void openTickerDetails(pulse.best as MarketQuote, true)}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ok)]/25 bg-[var(--ok-soft)]/55 px-3 py-2.5 text-left transition hover:border-[var(--ok)]/60"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--ok)]">
                    Mayor alza del día
                  </p>
                  <p className="truncate text-xs font-bold text-[var(--ink)]">
                    {pulse.best.label}{' '}
                    <span className="font-normal text-[var(--ink-soft)]">
                      ({pulse.best.symbol.replace('.SN', '')})
                    </span>
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--ok-soft)] px-2 py-1 text-xs font-bold tabular-nums text-[var(--ok)]">
                  <TrendingUp className="h-3 w-3" />
                  +{(pulse.best.changePercent as number).toFixed(2)}%
                </span>
              </button>
            ) : (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2.5 text-xs text-[var(--ink-soft)]">
                Sin alzas registradas hoy en tu Watchlist.
              </div>
            )}

            {pulse.worst ? (
              <button
                type="button"
                onClick={() => void openTickerDetails(pulse.worst as MarketQuote, true)}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#b42318]/20 bg-[#b42318]/8 px-3 py-2.5 text-left transition hover:border-[#b42318]/50 dark:border-[#f87171]/25 dark:bg-[#f87171]/10"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#b42318] dark:text-[#f87171]">
                    Mayor baja del día
                  </p>
                  <p className="truncate text-xs font-bold text-[var(--ink)]">
                    {pulse.worst.label}{' '}
                    <span className="font-normal text-[var(--ink-soft)]">
                      ({pulse.worst.symbol.replace('.SN', '')})
                    </span>
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[#b42318]/12 px-2 py-1 text-xs font-bold tabular-nums text-[#b42318] dark:bg-[#f87171]/15 dark:text-[#f87171]">
                  <TrendingDown className="h-3 w-3" />
                  {(pulse.worst.changePercent as number).toFixed(2)}%
                </span>
              </button>
            ) : (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2.5 text-xs text-[var(--ink-soft)]">
                Sin bajas registradas hoy en tu Watchlist.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Group pills + quick add ticker */}
      <div className="flex flex-col gap-3 border-y border-[var(--line)] py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {GROUP_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setGroupFilter(t.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                groupFilter === t.id
                  ? 'bg-[#0f5257] text-white dark:bg-[#5ec2c6] dark:text-[#111]'
                  : 'border border-[var(--line)] bg-[var(--paper)] text-[var(--ink-soft)] hover:text-[var(--ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newSymbol}
            onChange={(e) => setNewSymbol(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleAdd()}
            placeholder="Ej: AMD, NFLX, ENELCHILE"
            aria-label="Agregar acción a tu Watchlist"
            className="w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 text-xs text-[var(--ink)] sm:w-52"
          />
          <button
            type="button"
            onClick={() => void handleAdd()}
            disabled={adding || !newSymbol.trim()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#0f5257] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 dark:bg-[#5ec2c6] dark:text-[#111]"
          >
            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span>Agregar</span>
          </button>
        </div>
      </div>

      {/* Quotes grid */}
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {visibleQuotes.map((q) => {
          const pct = q.changePercent ?? 0;
          const positive = pct >= 0;
          const isSelected = activeQuote?.symbol === q.symbol;
          return (
            <div
              key={q.symbol}
              role="button"
              tabIndex={0}
              onClick={() => void handleInspectTicker(q)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void handleInspectTicker(q);
                }
              }}
              className={`group relative cursor-pointer rounded-2xl border p-3.5 transition ${
                isSelected
                  ? 'border-[#0f5257] bg-[#0f5257]/8 ring-2 ring-[#0f5257]/15 dark:border-[#5ec2c6]'
                  : 'border-[var(--line)] bg-[var(--paper)] hover:border-[#0f5257]/50'
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onRemoveTicker(q.symbol);
                  if (isSelected) setSelectedSymbol(null);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                aria-label={`Quitar ${q.label}`}
                title="Quitar de Watchlist"
                className="absolute top-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-xl text-[var(--ink-soft)] opacity-70 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>

              <div className="flex items-start justify-between gap-2 pr-8">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[var(--ink)]">{q.label}</p>
                  <p className="text-[10px] font-medium text-[var(--ink-soft)]">
                    {q.symbol.replace('.SN', '')}
                    {q.group === 'santiago' ? ' · Santiago' : q.group === 'ny' ? ' · NY' : ''}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-end justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-base font-bold tabular-nums text-[var(--ink)]">
                    {formatQuotePrice(q.price, q.currency, q.symbol)}
                  </p>
                  {q.stale ? (
                    <span className="inline-flex rounded-md bg-[var(--warn-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--warn)]">
                      {formatQuoteDate(q.marketTime)}
                    </span>
                  ) : q.changePercent !== null ? (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        positive
                          ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                          : 'bg-[#b42318]/12 text-[#b42318] dark:text-[#f87171]'
                      }`}
                    >
                      {positive ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                      {positive ? '+' : ''}
                      {pct.toFixed(2)}%
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--ink-soft)]">Variación no disponible</span>
                  )}
                </div>
                <Sparkline values={q.sparkline} positive={positive} width={60} height={26} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected ticker news / earnings drill-down */}
      {activeQuote && (
        <div
          ref={detailRef}
          className="space-y-4 rounded-2xl border border-[#0f5257]/35 bg-[var(--paper)] p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="font-editorial text-2xl text-[var(--ink)]">
                Noticias y reportes de ganancias: {activeQuote.label} ({activeQuote.symbol})
              </h4>
              <p className="text-[11px] text-[var(--ink-soft)]">
                Titulares recientes obtenidos en directo para esta acción.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSymbol(null)}
              aria-label="Cerrar panel de noticias de acción"
              className="shrink-0 rounded-xl p-1.5 text-[var(--ink-soft)] hover:bg-[var(--paper-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {showContextCard && (
            <div className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-3.5 sm:grid-cols-[1.4fr_1fr]">
              {has52WeekRange && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                      Rango de 52 semanas
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--ink)]">
                      Actual: {formatQuotePrice(activeQuote.price, activeQuote.currency, activeQuote.symbol)}
                    </span>
                  </div>
                  <div className="relative h-2.5 w-full rounded-full bg-[var(--paper-muted)]">
                    <div className="absolute inset-0 rounded-full bg-gradient-to-r from-[#b42318]/25 via-[#0f5257]/25 to-[var(--ok)]/40" />
                    {fiftyTwoWeekPosition !== null && (
                      <div
                        style={{ left: `${fiftyTwoWeekPosition}%` }}
                        aria-hidden="true"
                        className="absolute top-1/2 h-4 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--paper-elevated)] bg-[var(--accent)] shadow-sm"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-[var(--ink-soft)]">
                    <span>
                      Mín: {formatQuotePrice(activeQuote.fiftyTwoWeekLow ?? null, activeQuote.currency, activeQuote.symbol)}
                    </span>
                    <span>
                      Máx: {formatQuotePrice(activeQuote.fiftyTwoWeekHigh ?? null, activeQuote.currency, activeQuote.symbol)}
                    </span>
                  </div>
                </div>
              )}

              {(hasDayRange || hasVolume) && (
                <div className="flex flex-wrap items-center gap-4 border-t border-[var(--line)] pt-2.5 sm:flex-col sm:items-start sm:justify-center sm:gap-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                  {hasDayRange && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                        Rango del día
                      </p>
                      <p className="text-xs font-semibold tabular-nums text-[var(--ink)]">
                        {formatQuotePrice(activeQuote.dayLow ?? null, activeQuote.currency, activeQuote.symbol)} –{' '}
                        {formatQuotePrice(activeQuote.dayHigh ?? null, activeQuote.currency, activeQuote.symbol)}
                      </p>
                    </div>
                  )}
                  {hasVolume && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                        Volumen
                      </p>
                      <p className="text-xs font-semibold tabular-nums text-[var(--ink)]">
                        {formatVolume(activeQuote.volume)}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {loadingNews ? (
            <div className="flex items-center gap-2 py-5 text-xs text-[var(--ink-soft)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f5257]" />
              <span>Buscando últimos titulares y reportes de {activeQuote.label}...</span>
            </div>
          ) : headlines.length === 0 ? (
            <p className="py-3 text-xs text-[var(--ink-soft)]">
              No encontramos titulares recientes para esta acción ahora mismo.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {headlines.map((h, i) => (
                <li key={`${h.url}-${i}`} className="py-2.5">
                  <a
                    href={h.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-[var(--ink)] group-hover:text-[var(--accent)]">
                        {h.title}
                      </p>
                      <p className="text-[11px] text-[var(--ink-soft)]">
                        {h.source} · {formatRelativeTime(h.publishedAt)}
                      </p>
                    </div>
                    <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)] opacity-60 group-hover:text-[var(--accent)]" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
