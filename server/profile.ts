import fs from 'node:fs';
import { DATA_DIR, PROFILE_PATH } from './paths.js';
import type { SectionId, UserProfile, WatchlistEntry } from '../shared/types.js';

export const SECTION_ORDER: SectionId[] = [
  'actualidad',
  'bolsa',
  'economia',
  'tecnologia',
  'ciencia',
  'entretenimiento',
];

export const DEFAULT_WATCHLIST: WatchlistEntry[] = [
  // Índices y referencias clave
  { symbol: '^GSPC', label: 'S&P 500', group: 'indices' },
  { symbol: '^IXIC', label: 'Nasdaq', group: 'indices' },
  { symbol: 'SPIPSA.SN', label: 'IPSA Santiago', group: 'indices' },
  { symbol: 'CLP=X', label: 'Dólar CLP', group: 'indices' },
  { symbol: 'HG=F', label: 'Cobre', group: 'indices' },
  // Big Tech EE.UU. (Wall Street / NY)
  { symbol: 'NVDA', label: 'Nvidia', group: 'ny' },
  { symbol: 'AAPL', label: 'Apple', group: 'ny' },
  { symbol: 'MSFT', label: 'Microsoft', group: 'ny' },
  { symbol: 'GOOGL', label: 'Alphabet', group: 'ny' },
  { symbol: 'AMZN', label: 'Amazon', group: 'ny' },
  { symbol: 'META', label: 'Meta', group: 'ny' },
  { symbol: 'TSLA', label: 'Tesla', group: 'ny' },
  // Bolsa de Santiago (IPSA)
  { symbol: 'SQM-B.SN', label: 'SQM-B', group: 'santiago' },
  { symbol: 'FALABELLA.SN', label: 'Falabella', group: 'santiago' },
  { symbol: 'CHILE.SN', label: 'Banco de Chile', group: 'santiago' },
  { symbol: 'COPEC.SN', label: 'Copec', group: 'santiago' },
  { symbol: 'CENCOSUD.SN', label: 'Cencosud', group: 'santiago' },
  { symbol: 'LTM.SN', label: 'Latam', group: 'santiago' },
];

export const DEFAULT_PROFILE: UserProfile = {
  sections: {
    actualidad: {
      enabled: true,
      weight: 1.4,
      label: 'Actualidad (Chile y Mundo)',
      shortLabel: 'Actualidad',
      description: 'Las noticias más relevantes del día en Chile, Latinoamérica y el mundo.',
    },
    bolsa: {
      enabled: true,
      weight: 1.3,
      label: 'Bolsa y Mercados',
      shortLabel: 'Bolsa',
      description: 'Wall Street, Bolsa de Santiago (IPSA), reportes de ganancias y tus acciones seguidas.',
    },
    economia: {
      enabled: true,
      weight: 1.2,
      label: 'Economía y Finanzas',
      shortLabel: 'Economía',
      description: 'Dólar, consumo, finanzas personales, tasas y tendencias que afectan el bolsillo.',
    },
    tecnologia: {
      enabled: true,
      weight: 1.3,
      label: 'Tecnología e IA',
      shortLabel: 'Tecnología e IA',
      description: 'Innovación, gadgets, IA y videos en español explicados en simple.',
    },
    ciencia: {
      enabled: true,
      weight: 1.2,
      label: 'Ciencia y Salud',
      shortLabel: 'Ciencia y Salud',
      description: 'Descubrimientos, espacio, bienestar y videos divulgativos en español.',
    },
    entretenimiento: {
      enabled: true,
      weight: 1.0,
      label: 'Cultura, Juegos y Deportes',
      shortLabel: 'Cultura y Deportes',
      description: 'Fútbol chileno, cine, series, videojuegos y cultura pop.',
    },
  },
  feeds: [
    // Actualidad (Chile y Mundo)
    {
      id: 'elpais-chile',
      name: 'El País Chile',
      url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/chile/portada',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'cooperativa',
      name: 'Cooperativa',
      url: 'https://www.cooperativa.cl/noticias/site/tax/port/all/rss_3___1.xml',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'ciper-chile',
      name: 'CIPER Chile',
      url: 'https://www.ciperchile.cl/feed/',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'ex-ante',
      name: 'Ex-Ante',
      url: 'https://www.ex-ante.cl/feed/',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'the-clinic',
      name: 'The Clinic',
      url: 'https://www.theclinic.cl/feed/',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'bbc-mundo',
      name: 'BBC Mundo',
      url: 'https://feeds.bbci.co.uk/mundo/rss.xml',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'dw-espanol',
      name: 'DW Español',
      url: 'https://rss.dw.com/xml/rss-sp-all',
      section: 'actualidad',
      enabled: true,
    },
    {
      id: 'yt-visualpolitik',
      name: 'VisualPolitik',
      url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCJQQVLyM6wtPleV4wFBK06g',
      section: 'actualidad',
      enabled: true,
      isYoutube: true,
    },
    // Bolsa y Mercados (Wall Street, Earnings y Santiago IPSA)
    {
      id: 'investing-earnings',
      name: 'Investing ES Ganancias',
      url: 'https://es.investing.com/rss/news_356.rss',
      section: 'bolsa',
      enabled: true,
    },
    {
      id: 'investing-stocks',
      name: 'Investing ES Bolsa',
      url: 'https://es.investing.com/rss/news_25.rss',
      section: 'bolsa',
      enabled: true,
    },
    {
      id: 'investing-analysis',
      name: 'Investing ES Análisis',
      url: 'https://es.investing.com/rss/market_overview.rss',
      section: 'bolsa',
      enabled: true,
    },
    {
      id: 'bolsa-santiago-gnews',
      name: 'Bolsa de Santiago / IPSA',
      url: 'https://news.google.com/rss/search?q=%22Bolsa+de+Santiago%22+OR+IPSA+OR+%22resultados+trimestrales%22+Chile&hl=es-419&gl=CL&ceid=CL:es-419',
      section: 'bolsa',
      enabled: true,
      isTopic: true,
    },
    {
      id: 'seekingalpha-earnings',
      name: 'Seeking Alpha Earnings',
      url: 'https://seekingalpha.com/tag/earnings.xml',
      section: 'bolsa',
      enabled: true,
    },
    {
      id: 'cnbc-earnings',
      name: 'CNBC Earnings',
      url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839135',
      section: 'bolsa',
      enabled: true,
    },
    {
      id: 'nasdaq-earnings',
      name: 'Nasdaq Earnings',
      url: 'https://www.nasdaq.com/feed/rssoutbound?category=Earnings',
      section: 'bolsa',
      enabled: true,
    },
    // Economía y Finanzas
    {
      id: 'diario-financiero',
      name: 'Diario Financiero',
      url: 'https://www.df.cl/noticias/site/list/port/rss.xml',
      section: 'economia',
      enabled: true,
    },
    {
      id: 'chocale',
      name: 'Chocale',
      url: 'https://chocale.cl/feed/',
      section: 'economia',
      enabled: true,
    },
    {
      id: 'elpais-economia',
      name: 'El País Economía',
      url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/economia/portada',
      section: 'economia',
      enabled: true,
    },
    // Tecnología e IA
    {
      id: 'fayerwayer',
      name: 'FayerWayer',
      url: 'https://www.fayerwayer.com/arc/outboundfeeds/rss/',
      section: 'tecnologia',
      enabled: true,
    },
    {
      id: 'xataka',
      name: 'Xataka',
      url: 'https://www.xataka.com/index.xml',
      section: 'tecnologia',
      enabled: true,
    },
    {
      id: 'wired-es',
      name: 'Wired en Español',
      url: 'https://es.wired.com/feed/rss',
      section: 'tecnologia',
      enabled: true,
    },
    {
      id: 'hipertextual',
      name: 'Hipertextual',
      url: 'https://hipertextual.com/feed',
      section: 'tecnologia',
      enabled: true,
    },
    {
      id: 'yt-dotcsv',
      name: 'Dot CSV',
      url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCy5znSnfMsDwaLlROnZ7Qbg',
      section: 'tecnologia',
      enabled: true,
      isYoutube: true,
    },
    // Ciencia y Salud
    {
      id: 'elpais-ciencia',
      name: 'El País Ciencia',
      url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/ciencia/portada',
      section: 'ciencia',
      enabled: true,
    },
    {
      id: 'elpais-salud',
      name: 'El País Salud',
      url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/salud-y-bienestar/portada',
      section: 'ciencia',
      enabled: true,
    },
    {
      id: 'yt-kurzgesagt-es',
      name: 'En Pocas Palabras – Kurzgesagt',
      url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCZcvCpFcLxOKGbMocVgLjEA',
      section: 'ciencia',
      enabled: true,
      isYoutube: true,
    },
    // Cultura, Juegos y Deportes
    {
      id: 'redgol',
      name: 'RedGol',
      url: 'https://redgol.cl/rss/feed.xml',
      section: 'entretenimiento',
      enabled: true,
    },
    {
      id: 'as-chile',
      name: 'AS Chile',
      url: 'https://feeds.as.com/mrss-s/pages/as/site/chile.as.com/portada/',
      section: 'entretenimiento',
      enabled: true,
    },
    {
      id: 'espinof',
      name: 'Espinof',
      url: 'https://www.espinof.com/index.xml',
      section: 'entretenimiento',
      enabled: true,
    },
    {
      id: 'vidaextra',
      name: 'VidaExtra',
      url: 'https://www.vidaextra.com/index.xml',
      section: 'entretenimiento',
      enabled: true,
    },
    {
      id: 'elpais-cultura',
      name: 'El País Cultura',
      url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/cultura/portada',
      section: 'entretenimiento',
      enabled: true,
    },
  ],
  watchlist: DEFAULT_WATCHLIST,
  interests: [
    { keyword: 'chile', weight: 1.6 },
    { keyword: 'latinoamérica', weight: 1.2 },
    { keyword: 'inteligencia artificial', weight: 1.4 },
    { keyword: 'earnings', weight: 1.5 },
    { keyword: 'ganancias', weight: 1.4 },
    { keyword: 'resultados trimestrales', weight: 1.5 },
    { keyword: 'ipsa', weight: 1.5 },
    { keyword: 'economía', weight: 1.2 },
    { keyword: 'dólar', weight: 1.3 },
    { keyword: 'ciencia', weight: 1.2 },
    { keyword: 'salud', weight: 1.1 },
    { keyword: 'videojuegos', weight: 1.1 },
    { keyword: 'espacio', weight: 1.2 },
  ],
  mutedKeywords: ['horóscopo', 'farándula', 'apuestas', 'apuesta', 'código promocional', 'casino', 'sorteo'],
  readingPreferences: {
    storiesPerSection: 3,
    showImages: true,
    tone: 'cercano',
  },
};

export function buildGoogleNewsTopicUrl(topic: string): string {
  const q = encodeURIComponent(topic.trim());
  return `https://news.google.com/rss/search?q=${q}&hl=es-419&gl=CL&ceid=CL:es-419`;
}

export function loadProfile(filePath = PROFILE_PATH): UserProfile {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(filePath)) {
    saveProfile(DEFAULT_PROFILE, filePath);
    return structuredClone(DEFAULT_PROFILE);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<UserProfile>;
    const existingFeeds = Array.isArray(raw.feeds) && raw.feeds.length > 0 ? raw.feeds : [];
    const existingIds = new Set(existingFeeds.map((f) => f.id));
    const mergedFeeds =
      existingFeeds.length > 0
        ? [...existingFeeds, ...DEFAULT_PROFILE.feeds.filter((f) => f.section === 'bolsa' && !existingIds.has(f.id))]
        : structuredClone(DEFAULT_PROFILE.feeds);

    return {
      sections: {
        actualidad: { ...DEFAULT_PROFILE.sections.actualidad, ...raw.sections?.actualidad },
        bolsa: { ...DEFAULT_PROFILE.sections.bolsa, ...raw.sections?.bolsa },
        economia: { ...DEFAULT_PROFILE.sections.economia, ...raw.sections?.economia },
        tecnologia: { ...DEFAULT_PROFILE.sections.tecnologia, ...raw.sections?.tecnologia },
        ciencia: { ...DEFAULT_PROFILE.sections.ciencia, ...raw.sections?.ciencia },
        entretenimiento: { ...DEFAULT_PROFILE.sections.entretenimiento, ...raw.sections?.entretenimiento },
      },
      feeds: mergedFeeds,
      watchlist:
        Array.isArray(raw.watchlist) && raw.watchlist.length > 0
          ? raw.watchlist
          : structuredClone(DEFAULT_WATCHLIST),
      interests: Array.isArray(raw.interests) ? raw.interests : structuredClone(DEFAULT_PROFILE.interests),
      mutedKeywords: Array.isArray(raw.mutedKeywords) ? raw.mutedKeywords : structuredClone(DEFAULT_PROFILE.mutedKeywords),
      readingPreferences: { ...DEFAULT_PROFILE.readingPreferences, ...raw.readingPreferences },
    };
  } catch {
    return structuredClone(DEFAULT_PROFILE);
  }
}

export function saveProfile(profile: UserProfile, filePath = PROFILE_PATH): UserProfile {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(profile, null, 2), 'utf-8');
  return profile;
}
