import { fetchMarketQuotes } from '../server/markets.js';
import { DEFAULT_WATCHLIST } from '../server/profile.js';
import type { MarketSymbolGroup, WatchlistEntry } from '../shared/types.js';

const SYMBOL_RE = /^[A-Z0-9.^=-]{1,20}$/;
const VALID_GROUPS = new Set<MarketSymbolGroup>(['indices', 'ny', 'santiago', 'custom']);
const MAX_WATCHLIST_SIZE = 40;

export function parseWatchlistParam(raw: string | null): WatchlistEntry[] {
  if (!raw) return DEFAULT_WATCHLIST;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_WATCHLIST;

    const out: WatchlistEntry[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (out.length >= MAX_WATCHLIST_SIZE) break;
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const symbol = String(obj.symbol ?? '').trim().toUpperCase();
      if (!SYMBOL_RE.test(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      const label = String(obj.label ?? symbol).trim().slice(0, 48) || symbol;
      const rawGroup = String(obj.group ?? '') as MarketSymbolGroup;
      const group: MarketSymbolGroup = VALID_GROUPS.has(rawGroup)
        ? rawGroup
        : symbol.startsWith('^') || symbol.includes('=') || symbol === 'SPIPSA.SN'
          ? 'indices'
          : symbol.endsWith('.SN')
            ? 'santiago'
            : 'ny';
      out.push({ symbol, label, group });
    }
    return out.length > 0 ? out : DEFAULT_WATCHLIST;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const refresh = url.searchParams.get('refresh') === '1';
    const watchlist = parseWatchlistParam(url.searchParams.get('watchlist'));
    const data = await fetchMarketQuotes(watchlist, refresh);
    return Response.json(data, {
      headers: {
        'Cache-Control': refresh ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=240',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Error al consultar cotizaciones' },
      { status: 500 },
    );
  }
}
