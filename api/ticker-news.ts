import { fetchTickerHeadlines } from '../server/markets.js';
import type { MarketSymbolGroup, WatchlistEntry } from '../shared/types.js';

const SYMBOL_RE = /^[A-Z0-9.^=-]{1,20}$/;
const VALID_GROUPS = new Set<MarketSymbolGroup>(['indices', 'ny', 'santiago', 'custom']);

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
  if (!SYMBOL_RE.test(symbol)) {
    return Response.json({ error: 'Símbolo inválido.' }, { status: 400 });
  }

  const label = (url.searchParams.get('label') ?? symbol.replace(/\.SN$/, '')).trim().slice(0, 48) || symbol;
  const rawGroup = (url.searchParams.get('group') ?? '') as MarketSymbolGroup;
  const group: MarketSymbolGroup = VALID_GROUPS.has(rawGroup)
    ? rawGroup
    : symbol.endsWith('.SN')
      ? 'santiago'
      : 'ny';

  const entry: WatchlistEntry = { symbol, label, group };
  try {
    const headlines = await fetchTickerHeadlines(entry);
    return Response.json(
      { symbol: entry.symbol, label: entry.label, headlines },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=180, stale-while-revalidate=300',
        },
      },
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'No se pudieron obtener noticias del ticker' },
      { status: 500 },
    );
  }
}
