import { fetchMarketHistory, isHistoryRange } from '../server/markets.js';

const SYMBOL_RE = /^[A-Z0-9.^=-]{1,20}$/;

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const range = url.searchParams.get('range') ?? '1m';

  if (!SYMBOL_RE.test(symbol)) {
    return Response.json({ error: 'Símbolo inválido.' }, { status: 400 });
  }
  if (!isHistoryRange(range)) {
    return Response.json({ error: 'Período inválido. Usa 1w, 1m, 6m o 1y.' }, { status: 400 });
  }

  try {
    const history = await fetchMarketHistory(symbol, range);
    return Response.json(history, {
      headers: {
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'No se pudo cargar la historia de precios' },
      { status: 502 },
    );
  }
}
