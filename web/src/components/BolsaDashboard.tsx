import { useState } from 'react';
import {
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
import type { MarketQuote, MarketSymbolGroup, TickerHeadline } from '../../../shared/types';
import { formatQuotePrice, formatRelativeTime } from '../lib/sections';
import { Sparkline } from './Sparkline';

interface BolsaDashboardProps {
  quotes: MarketQuote[];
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

  const visibleQuotes =
    groupFilter === 'todos' ? quotes : quotes.filter((q) => q.group === groupFilter);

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

  const handleInspectTicker = async (quote: MarketQuote) => {
    if (selectedSymbol?.symbol === quote.symbol) {
      setSelectedSymbol(null);
      return;
    }
    setSelectedSymbol(quote);
    setHeadlines([]);
    setLoadingNews(true);
    try {
      const res = await api.getTickerNews(quote.symbol);
      setHeadlines(res.headlines);
    } catch {
      setHeadlines([]);
    } finally {
      setLoadingNews(false);
    }
  };

  return (
    <section className="space-y-5 rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#0f5257] dark:text-[#7ed4d7]">
            Watchlist y cotizaciones en vivo
          </p>
          <h3 className="font-editorial text-3xl text-[var(--ink)]">
            Wall Street, Santiago (IPSA) y tus acciones
          </h3>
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
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 text-xs text-[var(--ink)] sm:w-52"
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
          const isSelected = selectedSymbol?.symbol === q.symbol;
          return (
            <div
              key={q.symbol}
              onClick={() => void handleInspectTicker(q)}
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
                aria-label={`Quitar ${q.label}`}
                title="Quitar de Watchlist"
                className="absolute top-2.5 right-2.5 rounded-lg p-1 text-[var(--ink-soft)] opacity-0 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>

              <div className="flex items-start justify-between gap-2 pr-5">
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
                  {q.changePercent !== null ? (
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
                    <span className="text-[10px] text-[var(--ink-soft)]">Sin variación</span>
                  )}
                </div>
                <Sparkline values={q.sparkline} positive={positive} width={60} height={26} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected ticker news / earnings drill-down */}
      {selectedSymbol && (
        <div className="rounded-2xl border border-[#0f5257]/35 bg-[var(--paper)] p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h4 className="font-editorial text-2xl text-[var(--ink)]">
                Noticias y reportes de ganancias: {selectedSymbol.label} ({selectedSymbol.symbol})
              </h4>
              <p className="text-[11px] text-[var(--ink-soft)]">
                Titulares recientes obtenidos en directo para esta acción.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSymbol(null)}
              aria-label="Cerrar panel de noticias de acción"
              className="rounded-xl p-1.5 text-[var(--ink-soft)] hover:bg-[var(--paper-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {loadingNews ? (
            <div className="flex items-center gap-2 py-5 text-xs text-[var(--ink-soft)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f5257]" />
              <span>Buscando últimos titulares y reportes de {selectedSymbol.label}...</span>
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
                    <div className="space-y-0.5">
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
