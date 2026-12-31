export interface ResolvedYoutubeChannel {
  channelId: string;
  name: string;
  feedUrl: string;
}

function feedUrlFromId(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
}

export async function resolveYoutubeChannel(rawInput: string): Promise<ResolvedYoutubeChannel> {
  const input = rawInput.trim();
  if (!input) {
    throw new Error('Escribe el @usuario o enlace del canal de YouTube.');
  }

  // Case 1: direct feed URL with channel_id
  const feedMatch = input.match(/channel_id=(UC[a-zA-Z0-9_-]{20,})/);
  if (feedMatch) {
    const channelId = feedMatch[1];
    return { channelId, name: await fetchFeedTitle(feedUrlFromId(channelId)), feedUrl: feedUrlFromId(channelId) };
  }

  // Case 2: direct channel ID or /channel/UC...
  const directIdMatch = input.match(/(?:^|\/channel\/)(UC[a-zA-Z0-9_-]{20,})(?:[/?#]|$)/);
  if (directIdMatch) {
    const channelId = directIdMatch[1];
    return { channelId, name: await fetchFeedTitle(feedUrlFromId(channelId)), feedUrl: feedUrlFromId(channelId) };
  }

  // Case 3: @handle or full YouTube channel URL
  let pageUrl = input;
  if (input.startsWith('@')) {
    pageUrl = `https://www.youtube.com/${input}`;
  } else if (!/^https?:\/\//i.test(input)) {
    pageUrl = `https://www.youtube.com/@${input.replace(/^\/+/, '')}`;
  }

  const parsed = new URL(pageUrl);
  if (!/^(www\.|m\.)?youtube\.com$/i.test(parsed.hostname)) {
    throw new Error('Ingresa un enlace válido de youtube.com o un @usuario (ej: @DotCSV).');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        'Accept-Language': 'es-CL,es;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) throw new Error(`No se encontró el canal en YouTube (HTTP ${res.status}).`);
    const html = await res.text();

    const idMatch =
      html.match(/https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,})/) ||
      html.match(/"externalId":"(UC[a-zA-Z0-9_-]{20,})"/) ||
      html.match(/"channelId":"(UC[a-zA-Z0-9_-]{20,})"/);

    if (!idMatch) {
      throw new Error('No pudimos encontrar el identificador de ese canal. Prueba con el enlace completo o @usuario.');
    }
    const channelId = idMatch[1];
    const titleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
    const name = titleMatch?.[1]?.trim() || (await fetchFeedTitle(feedUrlFromId(channelId)));
    return {
      channelId,
      name,
      feedUrl: feedUrlFromId(channelId),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFeedTitle(feedUrl: string): Promise<string> {
  try {
    const res = await fetch(feedUrl, { headers: { 'User-Agent': 'RadarEditorial/2.0' } });
    if (!res.ok) return 'Canal de YouTube';
    const xml = await res.text();
    const m = xml.match(/<feed[\s\S]*?<title>([^<]+)<\/title>/i);
    return m?.[1]?.trim() || 'Canal de YouTube';
  } catch {
    return 'Canal de YouTube';
  }
}
