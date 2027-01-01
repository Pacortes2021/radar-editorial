import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { createAccessGuard, loadOrCreateAccessKey } from './access.js';
import { collectAllFeeds } from './collectors/index.js';
import { ensureRuntimeDirs, RadarDB } from './db.js';
import {
  fetchMarketHistory,
  fetchMarketQuotes,
  fetchTickerHeadlines,
  invalidateMarketCache,
  isHistoryRange,
  lookupAndValidateTicker,
} from './markets.js';
import { PROJECT_ROOT, SAVED_EXPORT_PATH, WEB_DIST_DIR } from './paths.js';
import { exportProfileToOpml, parseOpmlFeeds } from './opml.js';
import { buildGoogleNewsTopicUrl, DEFAULT_PROFILE, loadProfile, saveProfile } from './profile.js';
import { ArticleUnreachableError, fetchCleanArticle } from './reader.js';
import { deduplicateAndScore } from './scoring.js';
import { resolveYoutubeChannel } from './youtube.js';
import type { CleanArticle, MarketSymbolGroup, SavedStatus, SectionId, UserProfile } from '../shared/types.js';

ensureRuntimeDirs();
const db = new RadarDB();
const app = express();
const PORT = Number(process.env.PORT || 4173);
const ACCESS_KEY = loadOrCreateAccessKey();

function getLanIp(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const netInfo of interfaces[name] ?? []) {
      if (netInfo.family === 'IPv4' && !netInfo.internal) {
        return netInfo.address;
      }
    }
  }
  return '127.0.0.1';
}

app.use(createAccessGuard(ACCESS_KEY));
app.use(express.json({ limit: '2mb' }));

app.get('/api/editions', (_req, res) => {
  res.json({ editions: db.listEditions(50) });
});

app.get('/api/editions/:id', (req, res) => {
  const edition = db.getEdition(req.params.id);
  if (!edition) {
    res.status(404).json({ error: 'Edición no encontrada' });
    return;
  }
  res.json({ edition });
});

app.post('/api/collect', async (_req, res) => {
  try {
    const profile = loadProfile();
    const { items, statuses } = await collectAllFeeds(profile, 10);
    const candidates = deduplicateAndScore(items, profile);
    const edition = db.createCollectedEdition(candidates);
    res.json({ edition, statuses });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error al actualizar noticias' });
  }
});

app.patch('/api/items/:id/read', (req, res) => {
  const isRead = Boolean(req.body?.isRead);
  const updated = db.setItemRead(req.params.id, isRead);
  if (!updated) {
    res.status(404).json({ error: 'Noticia no encontrada' });
    return;
  }
  res.json({ item: updated });
});

app.get('/api/items/:id/article', async (req, res) => {
  try {
    const item = db.getItemById(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Noticia no encontrada' });
      return;
    }
    if (item.mediaType === 'video') {
      res.status(400).json({ error: 'Este elemento es un video de YouTube.' });
      return;
    }

    const forceRefresh = req.query.refresh === '1';
    if (!forceRefresh) {
      const cached = db.getCachedArticle(item.canonicalUrl);
      if (cached) {
        if (cached.imageUrl && !item.imageUrl) {
          db.updateItemImage(item.id, cached.imageUrl);
        }
        res.json({ article: cached });
        return;
      }
    }

    let article: CleanArticle;
    try {
      article = db.saveCachedArticle({ ...(await fetchCleanArticle(item.url)), canonicalUrl: item.canonicalUrl });
    } catch (err) {
      const kept = db.getCachedArticle(item.canonicalUrl);
      if (kept && !kept.blocked) {
        res.json({ article: kept });
        return;
      }
      if (!(err instanceof ArticleUnreachableError)) throw err;
      res.status(502).json({ error: err.message });
      return;
    }
    if (article.imageUrl && !item.imageUrl) {
      db.updateItemImage(item.id, article.imageUrl);
    }
    res.json({ article });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'No se pudo cargar el artículo' });
  }
});

// Markets & Watchlist API
app.get('/api/markets', async (req, res) => {
  try {
    const profile = loadProfile();
    const refresh = req.query.refresh === '1';
    const data = await fetchMarketQuotes(profile.watchlist, refresh);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error al consultar cotizaciones' });
  }
});

app.post('/api/markets/watchlist', async (req, res) => {
  try {
    const rawSymbol = String(req.body?.symbol ?? '');
    const preferredGroup = req.body?.group as MarketSymbolGroup | undefined;
    const { entry, quote } = await lookupAndValidateTicker(rawSymbol, preferredGroup);
    const profile = loadProfile();
    const existing = profile.watchlist.find((w) => w.symbol.toUpperCase() === entry.symbol.toUpperCase());
    if (existing) {
      res.status(409).json({ error: `${existing.label} (${existing.symbol}) ya está en tu lista.` });
      return;
    }
    profile.watchlist.push(entry);
    saveProfile(profile);
    invalidateMarketCache();
    res.status(201).json({ profile, entry, quote });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo agregar la acción' });
  }
});

app.delete('/api/markets/watchlist/:symbol', (req, res) => {
  const sym = decodeURIComponent(req.params.symbol).toUpperCase();
  const profile = loadProfile();
  profile.watchlist = profile.watchlist.filter((w) => w.symbol.toUpperCase() !== sym);
  saveProfile(profile);
  invalidateMarketCache();
  res.json({ profile });
});

app.get('/api/markets/ticker-news/:symbol', async (req, res) => {
  try {
    const sym = decodeURIComponent(req.params.symbol).toUpperCase();
    const profile = loadProfile();
    const found = profile.watchlist.find((w) => w.symbol.toUpperCase() === sym) ?? {
      symbol: sym,
      label: sym.replace(/\.SN$/, ''),
      group: sym.endsWith('.SN') ? ('santiago' as const) : ('ny' as const),
    };
    const headlines = await fetchTickerHeadlines(found);
    res.json({ symbol: found.symbol, label: found.label, headlines });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'No se pudieron obtener noticias del ticker' });
  }
});

app.get('/api/markets/:symbol/history', async (req, res) => {
  const range = req.query.range ?? '1m';
  if (!isHistoryRange(range)) {
    res.status(400).json({ error: 'Período inválido. Usa 1w, 1m, 6m o 1y.' });
    return;
  }
  const sym = req.params.symbol.toUpperCase();
  const allowed = [...loadProfile().watchlist, ...DEFAULT_PROFILE.watchlist.filter((w) => w.group === 'indices')];
  const found = allowed.find((w) => w.symbol.toUpperCase() === sym);
  if (!found) {
    res.status(404).json({ error: 'Esa acción no está en tu lista.' });
    return;
  }
  try {
    res.json(await fetchMarketHistory(found.symbol, range));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo cargar la historia de precios' });
  }
});

app.get('/api/search', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) {
    res.json({ query: q, items: [], saved: [] });
    return;
  }
  res.json(db.searchAll(q));
});

app.get('/api/profile', (_req, res) => {
  res.json({ profile: loadProfile() });
});

app.put('/api/profile', (req, res) => {
  const next = req.body?.profile as UserProfile | undefined;
  if (!next || !next.sections || !Array.isArray(next.feeds)) {
    res.status(400).json({ error: 'Perfil inválido' });
    return;
  }
  invalidateMarketCache();
  res.json({ profile: saveProfile(next) });
});

app.get('/api/profile/opml', (_req, res) => {
  const opml = exportProfileToOpml(loadProfile());
  res.setHeader('Content-Type', 'text/xml; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="radar-editorial-fuentes.opml"');
  res.send(opml);
});

app.post('/api/profile/opml', (req, res) => {
  const xml = typeof req.body?.xml === 'string' ? req.body.xml.trim() : '';
  if (!xml) {
    res.status(400).json({ error: 'Envía un contenido OPML válido.' });
    return;
  }
  const parsedFeeds = parseOpmlFeeds(xml);
  const profile = loadProfile();
  const normalizeFeedUrl = (u: string) => u.trim().replace(/\/+$/, '');
  const existingUrls = new Set(profile.feeds.map((f) => normalizeFeedUrl(f.url)));
  let addedCount = 0;

  for (const feed of parsedFeeds) {
    const normalized = normalizeFeedUrl(feed.url);
    if (!normalized || existingUrls.has(normalized)) continue;
    existingUrls.add(normalized);
    const slug = feed.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    profile.feeds.push({
      id: `opml-${slug || 'feed'}-${Date.now().toString(36)}-${addedCount}`,
      name: feed.name,
      url: feed.url.trim(),
      section: feed.section,
      enabled: true,
      isYoutube: feed.url.includes('youtube.com/feeds/videos.xml'),
    });
    addedCount += 1;
  }

  saveProfile(profile);
  res.json({ profile, addedCount });
});

app.post('/api/profile/topic', (req, res) => {
  const topic = String(req.body?.topic ?? '').trim();
  const section = (req.body?.section as SectionId | undefined) ?? 'actualidad';
  if (!topic || topic.length < 2) {
    res.status(400).json({ error: 'Escribe un tema para seguir (al menos 2 caracteres).' });
    return;
  }
  const profile = loadProfile();
  if (!profile.sections[section]) {
    res.status(400).json({ error: 'Sección inválida.' });
    return;
  }
  const slug = topic
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const id = `topic-${slug || Date.now()}`;
  const url = buildGoogleNewsTopicUrl(topic);

  if (!profile.feeds.some((f) => f.url === url)) {
    profile.feeds.unshift({
      id,
      name: `Tema: ${topic}`,
      url,
      section,
      enabled: true,
      isTopic: true,
    });
  }
  if (!profile.interests.some((i) => i.keyword.toLowerCase() === topic.toLowerCase())) {
    profile.interests.unshift({ keyword: topic.toLowerCase(), weight: 1.6 });
  }
  saveProfile(profile);
  res.status(201).json({ profile });
});

app.post('/api/profile/youtube', async (req, res) => {
  try {
    const channelInput = String(req.body?.channel ?? '').trim();
    const section = (req.body?.section as SectionId | undefined) ?? 'tecnologia';
    const profile = loadProfile();
    if (!profile.sections[section]) {
      res.status(400).json({ error: 'Sección inválida.' });
      return;
    }

    const resolved = await resolveYoutubeChannel(channelInput);
    const id = `yt-${resolved.channelId.toLowerCase()}`;
    if (!profile.feeds.some((f) => f.url === resolved.feedUrl)) {
      profile.feeds.unshift({
        id,
        name: resolved.name,
        url: resolved.feedUrl,
        section,
        enabled: true,
        isYoutube: true,
      });
    }
    saveProfile(profile);
    res.status(201).json({ profile, channel: resolved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo agregar el canal de YouTube' });
  }
});

app.post('/api/profile/feedback', (req, res) => {
  const keyword = String(req.body?.keyword ?? '').trim().toLowerCase();
  const action = req.body?.action as 'boost' | 'mute' | undefined;
  if (!keyword || !action) {
    res.status(400).json({ error: 'Falta palabra clave o acción' });
    return;
  }
  const profile = loadProfile();
  if (action === 'boost') {
    const existing = profile.interests.find((i) => i.keyword.toLowerCase() === keyword);
    if (existing) {
      existing.weight = Math.min(3, Math.round((existing.weight + 0.4) * 10) / 10);
    } else {
      profile.interests.push({ keyword, weight: 1.4 });
    }
    profile.mutedKeywords = profile.mutedKeywords.filter((k) => k.toLowerCase() !== keyword);
  } else {
    if (!profile.mutedKeywords.some((k) => k.toLowerCase() === keyword)) {
      profile.mutedKeywords.push(keyword);
    }
    profile.interests = profile.interests.filter((i) => i.keyword.toLowerCase() !== keyword);
  }
  saveProfile(profile);
  res.json({ profile });
});

app.get('/api/saved', (_req, res) => {
  res.json({ saved: db.listSaved() });
});

app.post('/api/saved', (req, res) => {
  const { itemId, section, title, url, imageUrl, summarySimpleEs, notes, status } = req.body ?? {};
  if (!title || !url) {
    res.status(400).json({ error: 'Título y URL son obligatorios' });
    return;
  }
  const article = db.addSaved({
    itemId: itemId ?? null,
    section: (section as SectionId) ?? 'actualidad',
    title: String(title),
    url: String(url),
    imageUrl: imageUrl ? String(imageUrl) : null,
    summarySimpleEs: summarySimpleEs ? String(summarySimpleEs) : '',
    notes: notes ? String(notes) : '',
    status: (status as SavedStatus) ?? 'por_leer',
  });
  res.status(201).json({ article });
});

app.post('/api/saved/highlight', (req, res) => {
  const { itemId, section, title, url, imageUrl, summarySimpleEs, quote } = req.body ?? {};
  const cleanTitle = String(title ?? '').trim();
  const cleanUrl = String(url ?? '').trim();
  const cleanQuote = String(quote ?? '').replace(/\s+/g, ' ').trim();
  if (!cleanTitle || !cleanUrl || cleanQuote.length < 10) {
    res.status(400).json({ error: 'Título, URL y cita (mínimo 10 caracteres) son obligatorios.' });
    return;
  }
  const article = db.appendHighlightToSaved({
    itemId: itemId ?? null,
    section: (section as SectionId) ?? 'actualidad',
    title: cleanTitle,
    url: cleanUrl,
    imageUrl: imageUrl ? String(imageUrl) : null,
    summarySimpleEs: summarySimpleEs ? String(summarySimpleEs) : '',
    quote: cleanQuote,
  });
  res.status(201).json({ article });
});

app.patch('/api/saved/:id', (req, res) => {
  const updated = db.updateSaved(req.params.id, {
    notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
    status: req.body?.status as SavedStatus | undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Noticia guardada no encontrada' });
    return;
  }
  res.json({ article: updated });
});

app.delete('/api/saved/:id', (req, res) => {
  const removed = db.deleteSaved(req.params.id);
  if (!removed) {
    res.status(404).json({ error: 'Noticia guardada no encontrada' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/saved/export', (_req, res) => {
  const md = db.exportSavedMarkdown();
  fs.writeFileSync(SAVED_EXPORT_PATH, md, 'utf-8');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="noticias_guardadas.md"');
  res.send(md);
});

app.get('/api/network-info', async (_req, res) => {
  try {
    const ip = getLanIp();
    const localUrl = `http://127.0.0.1:${PORT}`;
    const mobileUrl = `http://${ip}:${PORT}`;
    const accessUrl = `${mobileUrl}/?clave=${ACCESS_KEY}`;
    const qrSvg = await QRCode.toString(accessUrl, {
      type: 'svg',
      margin: 1,
      color: { dark: '#1b1814', light: '#fffdf9' },
    });
    res.json({ localUrl, mobileUrl, accessUrl, accessKey: ACCESS_KEY, ip, port: PORT, qrSvg });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'No se pudo generar el código QR' });
  }
});

app.get('/api/antigravity-prompt', (_req, res) => {
  const prompt = `Usa el skill radar-editorial en ${PROJECT_ROOT} para actualizar mi diario personal en español con noticias de mis 6 secciones (Actualidad, Bolsa y Mercados con reportes de ganancias, Economía, Tecnología e IA, Ciencia y Salud, y Cultura/Deportes) y videos de YouTube, armar "Las 6 claves de hoy" y resumir todo en palabras simples.`;
  res.json({
    projectRoot: PROJECT_ROOT,
    skillPath: path.join(PROJECT_ROOT, '.agents', 'skills', 'radar-editorial', 'SKILL.md'),
    prompt,
    steps: [
      'Copia el mensaje de abajo.',
      'Pégalo en Antigravity, con el modelo que prefieras.',
      'Cuando termine, vuelve aquí y recarga: tu portada tendrá las 6 claves del día y resúmenes en palabras simples.',
    ],
  });
});

if (fs.existsSync(WEB_DIST_DIR)) {
  app.use(
    '/assets',
    express.static(path.join(WEB_DIST_DIR, 'assets'), { immutable: true, maxAge: '1y' }),
    // Sin esto, pedir un archivo de una versión anterior devolvía la portada en HTML y la app quedaba en blanco.
    (_req, res) => {
      res.status(404).type('text/plain').send('Archivo no encontrado');
    },
  );
  app.use(express.static(WEB_DIST_DIR));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'Ruta API no encontrada' });
      return;
    }
    res.sendFile(path.join(WEB_DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const ip = getLanIp();
  console.log(`Radar Editorial escuchando en http://127.0.0.1:${PORT} y en tu Wi-Fi: http://${ip}:${PORT}`);
});
