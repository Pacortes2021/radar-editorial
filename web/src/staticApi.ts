import type {
  CleanArticle,
  CollectorFeedStatus,
  ExchangeStatus,
  GlobalSearchItem,
  GlobalSearchResponse,
  MarketHistory,
  MarketHistoryRange,
  MarketQuote,
  MarketSymbolGroup,
  NetworkInfo,
  RadarEdition,
  RadarEditionDetail,
  RadarItem,
  SavedArticle,
  SavedStatus,
  SectionId,
  TickerHeadline,
  UserProfile,
  WatchlistEntry,
} from '../../shared/types';
import { matchesAllTerms } from './lib/textMatch';

const READ_KEY = 'radar-cloud-read-ids';
const SAVED_KEY = 'radar-cloud-saved';
const PROFILE_KEY = 'radar-cloud-profile';

const SECTION_ORDER: SectionId[] = [
  'actualidad',
  'bolsa',
  'economia',
  'tecnologia',
  'ciencia',
  'entretenimiento',
];

let cachedEditions: RadarEdition[] | null = null;
const cachedEditionDetails = new Map<string, RadarEditionDetail>();
const cachedItemsById = new Map<string, RadarItem>();
let cachedArticlesIndex: Record<string, string> | null = null;
let cachedProfile: UserProfile | null = null;

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota/private-mode storage errors
  }
}

function getReadSet(): Set<string> {
  return new Set(readStorage<string[]>(READ_KEY, []));
}

function setReadFlag(id: string, isRead: boolean): void {
  const set = getReadSet();
  if (isRead) set.add(id);
  else set.delete(id);
  writeStorage(READ_KEY, Array.from(set).slice(-2000));
}

function applyReadState(edition: RadarEditionDetail): RadarEditionDetail {
  const readSet = getReadSet();
  const items = edition.items.map((item) => ({ ...item, isRead: readSet.has(item.id) }));
  for (const item of items) cachedItemsById.set(item.id, item);
  return { ...edition, items };
}

function getSavedList(): SavedArticle[] {
  return readStorage<SavedArticle[]>(SAVED_KEY, []);
}

function setSavedList(list: SavedArticle[]): void {
  writeStorage(SAVED_KEY, list);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mapOpmlSection(label: string): SectionId {
  const clean = label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/bolsa|mercado|acciones|earnings/.test(clean)) return 'bolsa';
  if (/econom|finanz|dolar/.test(clean)) return 'economia';
  if (/tecnolog|\b(?:ia|ai)\b|software|tech/.test(clean)) return 'tecnologia';
  if (/ciencia|salud|espacio/.test(clean)) return 'ciencia';
  if (/cultura|deporte|juego|cine|entreten/.test(clean)) return 'entretenimiento';
  return 'actualidad';
}

function parseOpmlInBrowser(xml: string): Array<{ name: string; url: string; section: SectionId }> {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const out: Array<{ name: string; url: string; section: SectionId }> = [];
  const seen = new Set<string>();

  const walk = (node: Element, currentSection: SectionId) => {
    for (const child of Array.from(node.children)) {
      if (child.tagName.toLowerCase() !== 'outline') continue;
      const xmlUrl = (child.getAttribute('xmlUrl') ?? '').trim();
      const title = (child.getAttribute('text') ?? child.getAttribute('title') ?? '').trim();
      if (xmlUrl && /^https?:\/\//i.test(xmlUrl) && !seen.has(xmlUrl)) {
        seen.add(xmlUrl);
        out.push({ name: title || xmlUrl, url: xmlUrl, section: currentSection });
      } else {
        const nextSection = title ? mapOpmlSection(title) : currentSection;
        walk(child, nextSection);
      }
    }
  };

  const body = doc.querySelector('body');
  if (body) walk(body, 'actualidad');
  return out;
}

export function buildSavedMarkdown(saved: SavedArticle[]): string {
  const lines = [
    '# Noticias guardadas — Radar Editorial',
    '',
    `Exportado: ${new Date().toLocaleString('es-CL')}`,
    '',
  ];
  if (saved.length === 0) {
    lines.push('_Todavía no hay noticias guardadas en este navegador._');
  } else {
    for (const a of saved) {
      lines.push(`## ${a.title}`);
      lines.push(`- **Sección:** ${a.section} · **Estado:** ${a.status}`);
      lines.push(`- **Enlace:** ${a.url}`);
      if (a.summarySimpleEs) lines.push(`- **En palabras simples:** ${a.summarySimpleEs}`);
      if (a.notes) lines.push(`- **Mis notas:**\n\n${a.notes}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}

export function buildProfileOpml(profile: UserProfile): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head><title>Radar Editorial — Fuentes</title></head>',
    '  <body>',
  ];
  for (const section of SECTION_ORDER) {
    const feeds = profile.feeds.filter((f) => f.section === section && f.url);
    if (feeds.length === 0) continue;
    const label = profile.sections[section]?.label ?? section;
    lines.push(`    <outline text="${escapeXml(label)}" title="${escapeXml(label)}">`);
    for (const feed of feeds) {
      lines.push(
        `      <outline type="rss" text="${escapeXml(feed.name)}" title="${escapeXml(feed.name)}" xmlUrl="${escapeXml(feed.url)}" />`,
      );
    }
    lines.push('    </outline>');
  }
  lines.push('  </body>', '</opml>');
  return lines.join('\n');
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Error ${res.status}`);
  }
  return (await res.json()) as T;
}

async function loadArticlesIndex(): Promise<Record<string, string>> {
  if (cachedArticlesIndex) return cachedArticlesIndex;
  try {
    const res = await fetchJson<{ index: Record<string, string> }>('/published/articles-index.json');
    cachedArticlesIndex = res.index ?? {};
  } catch {
    cachedArticlesIndex = {};
  }
  return cachedArticlesIndex;
}

async function loadEditionsList(bustCache = false): Promise<RadarEdition[]> {
  if (!bustCache && cachedEditions) return cachedEditions;
  const suffix = bustCache ? `?t=${Date.now()}` : '';
  const res = await fetchJson<{ editions: RadarEdition[] }>(`/published/editions.json${suffix}`);
  cachedEditions = res.editions ?? [];
  return cachedEditions;
}

async function loadEditionDetail(id: string, bustCache = false): Promise<RadarEditionDetail> {
  if (!bustCache && cachedEditionDetails.has(id)) {
    return applyReadState(cachedEditionDetails.get(id)!);
  }
  const suffix = bustCache ? `?t=${Date.now()}` : '';
  const res = await fetchJson<{ edition: RadarEditionDetail }>(
    `/published/edition-${encodeURIComponent(id)}.json${suffix}`,
  );
  cachedEditionDetails.set(id, res.edition);
  return applyReadState(res.edition);
}

async function loadProfileLocal(): Promise<UserProfile> {
  if (cachedProfile) return cachedProfile;
  const stored = readStorage<UserProfile | null>(PROFILE_KEY, null);
  if (stored && stored.sections && Array.isArray(stored.feeds)) {
    cachedProfile = stored;
    return stored;
  }
  const res = await fetchJson<{ profile: UserProfile }>('/published/profile.json');
  cachedProfile = res.profile;
  return res.profile;
}

function saveProfileLocal(next: UserProfile): UserProfile {
  cachedProfile = next;
  writeStorage(PROFILE_KEY, next);
  return next;
}

function makeUuid(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const staticApi = {
  listEditions: async () => ({ editions: await loadEditionsList(false) }),

  getEdition: async (id: string) => ({ edition: await loadEditionDetail(id, false) }),

  collectNow: async (): Promise<{ edition: RadarEditionDetail; statuses: CollectorFeedStatus[] }> => {
    const editions = await loadEditionsList(true);
    cachedArticlesIndex = null;
    if (editions.length === 0) {
      throw new Error('Todavía no hay una edición publicada.');
    }
    const edition = await loadEditionDetail(editions[0].id, true);
    return { edition, statuses: [] };
  },

  setItemRead: async (id: string, isRead: boolean): Promise<{ item: RadarItem }> => {
    setReadFlag(id, isRead);
    const existing = cachedItemsById.get(id);
    if (!existing) throw new Error('Noticia no encontrada');
    const updated = { ...existing, isRead };
    cachedItemsById.set(id, updated);
    return { item: updated };
  },

  getCleanArticle: async (
    id: string,
    refresh = false,
    signal?: AbortSignal,
  ): Promise<{ article: CleanArticle }> => {
    let item = cachedItemsById.get(id);
    if (!item) {
      const editions = await loadEditionsList(false);
      if (editions.length > 0) {
        await loadEditionDetail(editions[0].id, false);
        item = cachedItemsById.get(id);
      }
    }
    if (!item) {
      throw new Error('Noticia no encontrada.');
    }
    if (item.mediaType === 'video') {
      throw new Error('Este elemento es un video de YouTube.');
    }

    if (!refresh) {
      const index = await loadArticlesIndex();
      const filename = index[item.canonicalUrl];
      if (filename) {
        try {
          return await fetchJson<{ article: CleanArticle }>(
            `/published/articles/${encodeURIComponent(filename)}`,
            { signal },
          );
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
        }
      }
    }

    return fetchJson<{ article: CleanArticle }>(
      `/api/article?url=${encodeURIComponent(item.url)}`,
      { signal },
    );
  },

  getMarkets: async (refresh = false) => {
    const profile = await loadProfileLocal().catch(() => null);
    const params = new URLSearchParams();
    if (refresh) params.set('refresh', '1');
    if (profile?.watchlist?.length) {
      params.set('watchlist', JSON.stringify(profile.watchlist));
    }
    return fetchJson<{ quotes: MarketQuote[]; exchanges: ExchangeStatus[]; updatedAt: string; cached: boolean }>(
      `/api/markets?${params.toString()}`,
    );
  },

  addWatchlistTicker: async (symbol: string, group?: MarketSymbolGroup) => {
    const { entry, quote } = await fetchJson<{ entry: WatchlistEntry; quote: MarketQuote }>(
      '/api/markets/watchlist',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, group }),
      },
    );
    const profile = await loadProfileLocal();
    const exists = profile.watchlist.find((w) => w.symbol.toUpperCase() === entry.symbol.toUpperCase());
    if (exists) {
      throw new Error(`${exists.label} (${exists.symbol}) ya está en tu lista.`);
    }
    const next = saveProfileLocal({ ...profile, watchlist: [...profile.watchlist, entry] });
    return { profile: next, entry, quote };
  },

  removeWatchlistTicker: async (symbol: string) => {
    const profile = await loadProfileLocal();
    const upper = symbol.toUpperCase();
    const next = saveProfileLocal({
      ...profile,
      watchlist: profile.watchlist.filter((w) => w.symbol.toUpperCase() !== upper),
    });
    return { profile: next };
  },

  getMarketHistory: (symbol: string, range: MarketHistoryRange) =>
    fetchJson<MarketHistory>(`/api/markets/${encodeURIComponent(symbol)}/history?range=${range}`),

  getTickerNews: async (symbol: string) => {
    const profile = await loadProfileLocal().catch(() => null);
    const found = profile?.watchlist.find((w) => w.symbol.toUpperCase() === symbol.toUpperCase());
    const params = new URLSearchParams();
    if (found?.label) params.set('label', found.label);
    if (found?.group) params.set('group', found.group);
    const qs = params.toString();
    return fetchJson<{ symbol: string; label: string; headlines: TickerHeadline[] }>(
      `/api/markets/ticker-news/${encodeURIComponent(symbol)}${qs ? `?${qs}` : ''}`,
    );
  },

  getProfile: async () => ({ profile: await loadProfileLocal() }),

  saveProfile: async (profile: UserProfile) => ({ profile: saveProfileLocal(profile) }),

  addTopic: async (topic: string, section: SectionId) => {
    const clean = topic.trim();
    if (clean.length < 2) throw new Error('Escribe un tema para seguir (al menos 2 caracteres).');
    const profile = await loadProfileLocal();
    const q = encodeURIComponent(clean);
    const url = `https://news.google.com/rss/search?q=${q}&hl=es-419&gl=CL&ceid=CL:es-419`;
    const slug = clean
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const feeds = profile.feeds.some((f) => f.url === url)
      ? profile.feeds
      : [{ id: `topic-${slug || Date.now()}`, name: `Tema: ${clean}`, url, section, enabled: true, isTopic: true }, ...profile.feeds];
    const interests = profile.interests.some((i) => i.keyword.toLowerCase() === clean.toLowerCase())
      ? profile.interests
      : [{ keyword: clean.toLowerCase(), weight: 1.6 }, ...profile.interests];
    return { profile: saveProfileLocal({ ...profile, feeds, interests }) };
  },

  addYoutubeChannel: async (channel: string, section: SectionId) => {
    const clean = channel.trim();
    const idMatch = clean.match(/channel_id=(UC[\w-]{20,})/i) || clean.match(/\/channel\/(UC[\w-]{20,})/i);
    if (!idMatch) {
      throw new Error('En la versión nube pega la URL con /channel/UC... o agrega el @canal desde tu Mac.');
    }
    const channelId = idMatch[1];
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const name = `YouTube ${channelId.slice(0, 8)}`;
    const profile = await loadProfileLocal();
    const feeds = profile.feeds.some((f) => f.url === feedUrl)
      ? profile.feeds
      : [{ id: `yt-${channelId.toLowerCase()}`, name, url: feedUrl, section, enabled: true, isYoutube: true }, ...profile.feeds];
    return { profile: saveProfileLocal({ ...profile, feeds }), channel: { channelId, name, feedUrl } };
  },

  sendFeedback: async (keyword: string, action: 'boost' | 'mute') => {
    const kw = keyword.trim().toLowerCase();
    const profile = await loadProfileLocal();
    let interests = [...profile.interests];
    let mutedKeywords = [...profile.mutedKeywords];
    if (action === 'boost') {
      const existing = interests.find((i) => i.keyword.toLowerCase() === kw);
      if (existing) {
        existing.weight = Math.min(3, Math.round((existing.weight + 0.4) * 10) / 10);
      } else {
        interests.push({ keyword: kw, weight: 1.4 });
      }
      mutedKeywords = mutedKeywords.filter((k) => k.toLowerCase() !== kw);
    } else {
      if (!mutedKeywords.some((k) => k.toLowerCase() === kw)) mutedKeywords.push(kw);
      interests = interests.filter((i) => i.keyword.toLowerCase() !== kw);
    }
    return { profile: saveProfileLocal({ ...profile, interests, mutedKeywords }) };
  },

  listSaved: async () => ({ saved: getSavedList() }),

  addSaved: async (payload: {
    itemId?: string | null;
    section: SectionId;
    title: string;
    url: string;
    imageUrl?: string | null;
    summarySimpleEs?: string;
  }) => {
    const list = getSavedList();
    const existing = list.find((s) => s.url === payload.url);
    if (existing) return { article: existing };
    const now = new Date().toISOString();
    const article: SavedArticle = {
      id: makeUuid(),
      itemId: payload.itemId ?? null,
      section: payload.section,
      title: payload.title,
      url: payload.url,
      imageUrl: payload.imageUrl ?? null,
      summarySimpleEs: payload.summarySimpleEs ?? '',
      notes: '',
      status: 'por_leer',
      createdAt: now,
      updatedAt: now,
    };
    setSavedList([article, ...list]);
    return { article };
  },

  updateSaved: async (id: string, patch: { notes?: string; status?: SavedStatus }) => {
    const list = getSavedList();
    const idx = list.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error('Noticia guardada no encontrada.');
    const updated: SavedArticle = {
      ...list[idx],
      notes: patch.notes ?? list[idx].notes,
      status: patch.status ?? list[idx].status,
      updatedAt: new Date().toISOString(),
    };
    const next = [...list];
    next[idx] = updated;
    setSavedList(next);
    return { article: updated };
  },

  deleteSaved: async (id: string) => {
    setSavedList(getSavedList().filter((s) => s.id !== id));
    return { ok: true };
  },

  addHighlight: async (payload: {
    itemId?: string | null;
    section: SectionId;
    title: string;
    url: string;
    imageUrl?: string | null;
    summarySimpleEs?: string;
    quote: string;
  }) => {
    const cleanQuote = payload.quote.replace(/\s+/g, ' ').trim().slice(0, 360);
    if (cleanQuote.length < 10) {
      throw new Error('Selecciona una frase un poco más larga (al menos 10 caracteres).');
    }
    const { article: existing } = await staticApi.addSaved(payload);
    if (existing.notes.includes(cleanQuote)) return { article: existing };
    const line = `> "${cleanQuote}"`;
    const nextNotes = existing.notes.trim() ? `${existing.notes.trim()}\n\n${line}` : line;
    return staticApi.updateSaved(existing.id, { notes: nextNotes });
  },

  importOpml: async (xml: string) => {
    const parsed = parseOpmlInBrowser(xml);
    const profile = await loadProfileLocal();
    const normalize = (u: string) => u.trim().replace(/\/+$/, '');
    const seen = new Set(profile.feeds.map((f) => normalize(f.url)));
    let addedCount = 0;
    const feeds = [...profile.feeds];
    for (const feed of parsed) {
      const key = normalize(feed.url);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      feeds.push({
        id: `opml-${Date.now().toString(36)}-${addedCount}`,
        name: feed.name,
        url: feed.url.trim(),
        section: feed.section,
        enabled: true,
        isYoutube: feed.url.includes('youtube.com/feeds/videos.xml'),
      });
      addedCount += 1;
    }
    return { profile: saveProfileLocal({ ...profile, feeds }), addedCount };
  },

  searchGlobal: async (q: string): Promise<GlobalSearchResponse> => {
    const query = q.trim();
    if (query.length < 2) return { query, items: [], saved: [] };

    const editions = await loadEditionsList(false);
    await Promise.all(editions.map((ed) => loadEditionDetail(ed.id, false).catch(() => null)));

    const seenUrls = new Set<string>();
    const items: GlobalSearchItem[] = [];
    for (const ed of editions) {
      const detail = cachedEditionDetails.get(ed.id);
      if (!detail) continue;
      const readSet = getReadSet();
      for (const item of detail.items) {
        if (seenUrls.has(item.canonicalUrl)) continue;
        const haystack = `${item.titleEs ?? ''} ${item.title} ${item.summarySimpleEs ?? ''} ${item.rawSnippet} ${item.tags.join(' ')}`;
        if (matchesAllTerms(haystack, query)) {
          seenUrls.add(item.canonicalUrl);
          items.push({
            ...item,
            isRead: readSet.has(item.id),
            editionTitle: detail.title,
            editionDateKey: detail.dateKey,
          });
          if (items.length >= 25) break;
        }
      }
      if (items.length >= 25) break;
    }

    const saved = getSavedList()
      .filter((s) => matchesAllTerms(`${s.title} ${s.summarySimpleEs} ${s.notes}`, query))
      .slice(0, 20);

    return { query, items, saved };
  },

  getNetworkInfo: async (): Promise<NetworkInfo> => {
    const origin = window.location.origin;
    return {
      localUrl: origin,
      mobileUrl: origin,
      accessUrl: origin,
      accessKey: '',
      ip: window.location.hostname,
      port: Number(window.location.port || 443),
      qrSvg: '',
    };
  },

  getAntigravityPrompt: async () => ({
    projectRoot: 'radar-editorial',
    skillPath: '.agents/skills/radar-editorial/SKILL.md',
    prompt:
      'Usa el skill radar-editorial para recolectar y curar la edición de hoy en español simple, exportarla con `npm run export-static` y subirla a GitHub para que se publique en Vercel.',
    steps: [
      'Esta edición se publica desde tu Mac a Vercel con $0 de costo.',
      'Cuando quieras noticias nuevas, copia este mensaje en Antigravity.',
      'En ~20 segundos vuelve aquí y pulsa "Actualizar".',
    ],
  }),
};
