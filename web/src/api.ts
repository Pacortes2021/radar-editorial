import type {
  CleanArticle,
  CollectorFeedStatus,
  ExchangeStatus,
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
import { staticApi } from './staticApi';

export const IS_CLOUD_MODE = import.meta.env.VITE_STATIC_MODE === '1';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Error ${res.status}`);
  }
  return (await res.json()) as T;
}

const localApi = {
  listEditions: () => request<{ editions: RadarEdition[] }>('/api/editions'),
  getEdition: (id: string) =>
    request<{ edition: RadarEditionDetail }>(`/api/editions/${encodeURIComponent(id)}`),
  collectNow: () =>
    request<{ edition: RadarEditionDetail; statuses: CollectorFeedStatus[] }>('/api/collect', {
      method: 'POST',
    }),
  setItemRead: (id: string, isRead: boolean) =>
    request<{ item: RadarItem }>(`/api/items/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      body: JSON.stringify({ isRead }),
    }),
  getCleanArticle: (id: string, refresh = false, signal?: AbortSignal) =>
    request<{ article: CleanArticle }>(
      `/api/items/${encodeURIComponent(id)}/article${refresh ? '?refresh=1' : ''}`,
      { signal },
    ),
  getMarkets: (refresh = false) =>
    request<{ quotes: MarketQuote[]; exchanges: ExchangeStatus[]; updatedAt: string; cached: boolean }>(
      `/api/markets${refresh ? '?refresh=1' : ''}`,
    ),
  addWatchlistTicker: (symbol: string, group?: MarketSymbolGroup) =>
    request<{ profile: UserProfile; entry: WatchlistEntry; quote: MarketQuote }>('/api/markets/watchlist', {
      method: 'POST',
      body: JSON.stringify({ symbol, group }),
    }),
  removeWatchlistTicker: (symbol: string) =>
    request<{ profile: UserProfile }>(`/api/markets/watchlist/${encodeURIComponent(symbol)}`, {
      method: 'DELETE',
    }),
  getMarketHistory: (symbol: string, range: MarketHistoryRange) =>
    request<MarketHistory>(`/api/markets/${encodeURIComponent(symbol)}/history?range=${range}`),
  getTickerNews: (symbol: string) =>
    request<{ symbol: string; label: string; headlines: TickerHeadline[] }>(
      `/api/markets/ticker-news/${encodeURIComponent(symbol)}`,
    ),
  getProfile: () => request<{ profile: UserProfile }>('/api/profile'),
  saveProfile: (profile: UserProfile) =>
    request<{ profile: UserProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ profile }),
    }),
  addTopic: (topic: string, section: SectionId) =>
    request<{ profile: UserProfile }>('/api/profile/topic', {
      method: 'POST',
      body: JSON.stringify({ topic, section }),
    }),
  addYoutubeChannel: (channel: string, section: SectionId) =>
    request<{ profile: UserProfile; channel: { channelId: string; name: string; feedUrl: string } }>(
      '/api/profile/youtube',
      {
        method: 'POST',
        body: JSON.stringify({ channel, section }),
      },
    ),
  sendFeedback: (keyword: string, action: 'boost' | 'mute') =>
    request<{ profile: UserProfile }>('/api/profile/feedback', {
      method: 'POST',
      body: JSON.stringify({ keyword, action }),
    }),
  listSaved: () => request<{ saved: SavedArticle[] }>('/api/saved'),
  addSaved: (payload: {
    itemId?: string | null;
    section: SectionId;
    title: string;
    url: string;
    imageUrl?: string | null;
    summarySimpleEs?: string;
  }) =>
    request<{ article: SavedArticle }>('/api/saved', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSaved: (id: string, patch: { notes?: string; status?: SavedStatus }) =>
    request<{ article: SavedArticle }>(`/api/saved/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteSaved: (id: string) =>
    request<{ ok: boolean }>(`/api/saved/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getNetworkInfo: () => request<NetworkInfo>('/api/network-info'),
  searchGlobal: (q: string) =>
    request<GlobalSearchResponse>(`/api/search?q=${encodeURIComponent(q)}`),
  addHighlight: (payload: {
    itemId?: string | null;
    section: SectionId;
    title: string;
    url: string;
    imageUrl?: string | null;
    summarySimpleEs?: string;
    quote: string;
  }) =>
    request<{ article: SavedArticle }>('/api/saved/highlight', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importOpml: (xml: string) =>
    request<{ profile: UserProfile; addedCount: number }>('/api/profile/opml', {
      method: 'POST',
      body: JSON.stringify({ xml }),
    }),
  getAntigravityPrompt: () =>
    request<{ projectRoot: string; skillPath: string; prompt: string; steps: string[] }>(
      '/api/antigravity-prompt',
    ),
};

export const api: typeof localApi = IS_CLOUD_MODE ? staticApi : localApi;
