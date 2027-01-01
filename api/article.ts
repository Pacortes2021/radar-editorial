import { extractArticle } from '../server/reader.js';
import { SafeFetchError, safeFetch } from '../server/safe-fetch.js';
import { canonicalizeUrl } from '../server/scoring.js';
import type { CleanArticle } from '../shared/types.js';

const BLOCKED_MESSAGE =
  'Este medio limita la lectura completa fuera de su web (suscripción o protección). Puedes leer el resumen de arriba o abrir la nota original.';

const DOWNLOAD_MESSAGES: Partial<Record<SafeFetchError['reason'], string>> = {
  'unsafe-address': 'La dirección de esta noticia no es accesible desde el lector limpio.',
  'unsafe-redirect': 'La redirección de esta noticia no es accesible desde el lector limpio.',
  'too-many-redirects': 'Esta noticia realiza demasiadas redirecciones para abrirse en el lector limpio.',
  timeout: 'Este medio tardó demasiado en responder. Prueba de nuevo o abre la nota original.',
};

function makeBlocked(canonicalUrl: string, reason: string): CleanArticle {
  return {
    canonicalUrl,
    title: '',
    byline: null,
    siteName: null,
    imageUrl: null,
    contentHtml: '',
    wordCount: 0,
    readingMinutes: 1,
    blocked: true,
    blockedReason: reason,
    fetchedAt: new Date().toISOString(),
  };
}

export async function GET(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const targetUrl = (reqUrl.searchParams.get('url') ?? '').trim();
  if (!targetUrl) {
    return Response.json({ error: 'Falta la dirección de la noticia.' }, { status: 400 });
  }

  const canonicalUrl = canonicalizeUrl(targetUrl);
  try {
    const res = await safeFetch(targetUrl, {
      timeoutMs: 10_000,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-CL,es;q=0.9,en;q=0.7',
      },
    });
    if (!res.ok) {
      return Response.json({ article: makeBlocked(canonicalUrl, BLOCKED_MESSAGE) });
    }
    const extracted = extractArticle(res.text, res.url);
    const article: CleanArticle = {
      canonicalUrl,
      ...extracted,
      fetchedAt: new Date().toISOString(),
    };
    return Response.json(
      { article },
      {
        headers: {
          'Cache-Control': article.blocked
            ? 'public, s-maxage=300'
            : 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      },
    );
  } catch (err) {
    if (err instanceof SafeFetchError) {
      const reason = DOWNLOAD_MESSAGES[err.reason];
      if (reason) return Response.json({ article: makeBlocked(canonicalUrl, reason) });
    }
    return Response.json(
      { error: 'No se pudo conectar con ese medio. Revisa tu conexión o abre la nota original.' },
      { status: 502 },
    );
  }
}
