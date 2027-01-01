import { lookupAndValidateTicker } from '../server/markets.js';
import type { MarketSymbolGroup } from '../shared/types.js';

const VALID_GROUPS = new Set<MarketSymbolGroup>(['indices', 'ny', 'santiago', 'custom']);

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json().catch(() => ({}))) as { symbol?: unknown; group?: unknown };
    const rawSymbol = String(body.symbol ?? '');
    const preferredGroup =
      typeof body.group === 'string' && VALID_GROUPS.has(body.group as MarketSymbolGroup)
        ? (body.group as MarketSymbolGroup)
        : undefined;
    const { entry, quote } = await lookupAndValidateTicker(rawSymbol, preferredGroup);
    return Response.json({ entry, quote }, { status: 201 });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'No se pudo agregar la acción' },
      { status: 400 },
    );
  }
}
