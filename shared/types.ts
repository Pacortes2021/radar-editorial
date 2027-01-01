export type SectionId = 'actualidad' | 'bolsa' | 'economia' | 'tecnologia' | 'ciencia' | 'entretenimiento';

export type MarketSymbolGroup = 'indices' | 'ny' | 'santiago' | 'custom';

export type EditionMode = 'collected' | 'antigravity';

export type SavedStatus = 'por_leer' | 'favorita' | 'archivada';

export type MediaType = 'article' | 'video';

export interface WatchlistEntry {
  symbol: string;
  label: string;
  group: MarketSymbolGroup;
}

export type ExchangeState = 'open' | 'pre' | 'post' | 'closed';

export interface ExchangeStatus {
  id: 'ny' | 'santiago';
  name: string;
  state: ExchangeState;
  label: string;
  localHours: string;
}

export interface MarketQuote {
  symbol: string;
  label: string;
  group: MarketSymbolGroup;
  price: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  currency: string;
  sparkline: number[];
  marketTime: string | null;
  /** El último precio de Yahoo tiene más de una semana: no mostrarlo como si fuera de hoy. */
  stale?: boolean;
  ok: boolean;
  dayHigh?: number | null;
  dayLow?: number | null;
  fiftyTwoWeekHigh?: number | null;
  fiftyTwoWeekLow?: number | null;
  volume?: number | null;
}

export interface TickerHeadline {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
}

export interface SectionConfig {
  enabled: boolean;
  weight: number;
  label: string;
  shortLabel: string;
  description: string;
}

export interface FeedConfig {
  id: string;
  name: string;
  url: string;
  section: SectionId;
  enabled: boolean;
  isTopic?: boolean;
  isYoutube?: boolean;
}

export interface InterestRule {
  keyword: string;
  weight: number;
}

export interface ReadingPreferences {
  storiesPerSection: number;
  showImages: boolean;
  tone: 'cercano' | 'directo' | 'profundo';
}

export interface UserProfile {
  sections: Record<SectionId, SectionConfig>;
  feeds: FeedConfig[];
  watchlist: WatchlistEntry[];
  interests: InterestRule[];
  mutedKeywords: string[];
  readingPreferences: ReadingPreferences;
}

export interface SourceBadge {
  feedId: string;
  label: string;
  url: string;
  section: SectionId;
  isTopic?: boolean;
  isYoutube?: boolean;
  articleTitle?: string;
}

export interface RawCollectedItem {
  url: string;
  title: string;
  snippet: string;
  imageUrl: string | null;
  section: SectionId;
  source: SourceBadge;
  mediaType: MediaType;
  videoId: string | null;
  publishedAt?: string;
}

export interface MergedCandidate {
  canonicalUrl: string;
  url: string;
  title: string;
  rawSnippet: string;
  imageUrl: string | null;
  section: SectionId;
  sources: SourceBadge[];
  mediaType: MediaType;
  videoId: string | null;
  publishedAt?: string;
  ruleScore: number;
  matchedInterests: string[];
  matchedMuted: string[];
}

export interface BriefingBullet {
  section: SectionId;
  headline: string;
  summary: string;
}

export interface RadarItem {
  id: string;
  editionId: string;
  section: SectionId;
  canonicalUrl: string;
  url: string;
  title: string;
  titleEs: string | null;
  imageUrl: string | null;
  sources: SourceBadge[];
  rawSnippet: string;
  summarySimpleEs: string | null;
  whyItMattersEs: string | null;
  keyTakeawayEs: string | null;
  tags: string[];
  ruleScore: number;
  aiScore: number | null;
  finalScore: number;
  isFeatured: boolean;
  isRead: boolean;
  mediaType: MediaType;
  videoId: string | null;
  readingMinutes: number;
  publishedAt: string | null;
  createdAt: string;
}

export interface RadarEdition {
  id: string;
  dateKey: string;
  title: string;
  mode: EditionMode;
  summaryIntro: string;
  briefingBullets: BriefingBullet[];
  itemCount?: number;
  curatedCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface RadarEditionDetail extends RadarEdition {
  items: RadarItem[];
}

export interface SavedArticle {
  id: string;
  itemId: string | null;
  section: SectionId;
  title: string;
  url: string;
  imageUrl: string | null;
  summarySimpleEs: string;
  notes: string;
  status: SavedStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CleanArticle {
  canonicalUrl: string;
  title: string;
  byline: string | null;
  siteName: string | null;
  imageUrl: string | null;
  contentHtml: string;
  wordCount: number;
  readingMinutes: number;
  blocked: boolean;
  blockedReason: string | null;
  fetchedAt: string;
}

export interface NetworkInfo {
  localUrl: string;
  mobileUrl: string;
  /** Dirección del celular con la clave incluida (la misma del QR). */
  accessUrl: string;
  accessKey: string;
  ip: string;
  port: number;
  qrSvg: string;
}

export interface CollectorFeedStatus {
  feedId: string;
  name: string;
  section: SectionId;
  ok: boolean;
  count: number;
  error?: string;
}

export interface CuratedItemInput {
  canonicalUrl?: string;
  url?: string;
  section?: SectionId;
  title?: string;
  title_es: string;
  summary_simple_es: string;
  why_it_matters_es: string;
  key_takeaway_es?: string;
  tags?: string[];
  ai_score: number;
  is_featured?: boolean;
}

export interface CuratedEditionInput {
  editionId?: string;
  title: string;
  summary_intro: string;
  briefing_bullets?: BriefingBullet[];
  items: CuratedItemInput[];
}

export interface GlobalSearchItem extends RadarItem {
  editionTitle: string;
  editionDateKey: string;
}

export interface GlobalSearchResponse {
  query: string;
  items: GlobalSearchItem[];
  saved: SavedArticle[];
}
