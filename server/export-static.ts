import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureRuntimeDirs, RadarDB } from './db.js';
import { PROJECT_ROOT } from './paths.js';
import { loadProfile, SECTION_ORDER } from './profile.js';
import { fetchCleanArticle } from './reader.js';
import type { CleanArticle, RadarItem, UserProfile } from '../shared/types.js';

export const DEFAULT_PUBLISHED_DIR = path.join(PROJECT_ROOT, 'web', 'public', 'published');

export interface ExportStaticOptions {
  maxEditions?: number;
  maxPrebakeArticles?: number;
  fetchMissingArticles?: boolean;
  concurrency?: number;
}

export function articleHash(canonicalUrl: string): string {
  return crypto.createHash('sha1').update(canonicalUrl).digest('hex').slice(0, 16);
}

function selectArticlesToPrebake(items: RadarItem[], maxCount: number): RadarItem[] {
  const candidates = items.filter((item) => item.mediaType !== 'video' && Boolean(item.url));
  const picked: RadarItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: RadarItem) => {
    if (picked.length >= maxCount || seen.has(item.canonicalUrl)) return;
    seen.add(item.canonicalUrl);
    picked.push(item);
  };

  // Primero la portada y todas las noticias curadas (las que el usuario abre primero).
  for (const item of candidates) {
    if (item.isFeatured || item.summarySimpleEs) pushUnique(item);
  }

  // Luego las mejores de cada sección en turnos para cubrir todo el diario offline.
  const queues = SECTION_ORDER.map((section) => candidates.filter((it) => it.section === section));
  let added = true;
  while (picked.length < maxCount && added) {
    added = false;
    for (const q of queues) {
      while (q.length > 0 && seen.has(q[0].canonicalUrl)) q.shift();
      const next = q.shift();
      if (next) {
        pushUnique(next);
        added = true;
      }
      if (picked.length >= maxCount) break;
    }
  }

  return picked;
}

async function mapWithConcurrency<T, R>(list: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const idx = cursor++;
      out[idx] = await fn(list[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), list.length) }, () => worker()));
  return out;
}

export async function exportStaticBundle(
  db: RadarDB,
  profile: UserProfile,
  outDir = DEFAULT_PUBLISHED_DIR,
  options: ExportStaticOptions = {},
): Promise<{ editions: number; articles: number }> {
  const maxEditions = options.maxEditions ?? 5;
  const maxPrebakeArticles = options.maxPrebakeArticles ?? 25;
  const fetchMissingArticles = options.fetchMissingArticles ?? true;
  const concurrency = options.concurrency ?? 4;

  const articlesDir = path.join(outDir, 'articles');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(articlesDir, { recursive: true });

  const editions = db.listEditions(maxEditions);
  const generatedAt = new Date().toISOString();

  fs.writeFileSync(
    path.join(outDir, 'editions.json'),
    JSON.stringify({ generatedAt, editions }),
    'utf-8',
  );

  // Solo configuración pública del diario; jamás incluye access-key.txt ni saved_articles.
  fs.writeFileSync(
    path.join(outDir, 'profile.json'),
    JSON.stringify({ profile }),
    'utf-8',
  );

  let latestItems: RadarItem[] = [];
  for (const [index, summary] of editions.entries()) {
    const detail = db.getEdition(summary.id);
    if (!detail) continue;
    const sanitized = {
      ...detail,
      // No filtramos qué noticias ya leyó el usuario en su computador.
      items: detail.items.map((item) => ({ ...item, isRead: false })),
    };
    if (index === 0) latestItems = sanitized.items;
    fs.writeFileSync(
      path.join(outDir, `edition-${detail.id}.json`),
      JSON.stringify({ edition: sanitized }),
      'utf-8',
    );
  }

  const targets = selectArticlesToPrebake(latestItems, maxPrebakeArticles);
  const articlesIndex: Record<string, string> = {};

  const resolved = await mapWithConcurrency(targets, concurrency, async (item): Promise<CleanArticle | null> => {
    const cached = db.getCachedArticle(item.canonicalUrl);
    if (cached) return cached;
    if (!fetchMissingArticles) return null;
    try {
      const fresh = await fetchCleanArticle(item.url);
      return db.saveCachedArticle({ ...fresh, canonicalUrl: item.canonicalUrl });
    } catch {
      return null;
    }
  });

  let writtenArticles = 0;
  for (const article of resolved) {
    if (!article || article.blocked || !article.contentHtml) continue;
    const filename = `${articleHash(article.canonicalUrl)}.json`;
    fs.writeFileSync(
      path.join(articlesDir, filename),
      JSON.stringify({ article }),
      'utf-8',
    );
    articlesIndex[article.canonicalUrl] = filename;
    writtenArticles += 1;
  }

  fs.writeFileSync(
    path.join(outDir, 'articles-index.json'),
    JSON.stringify({ generatedAt, index: articlesIndex }),
    'utf-8',
  );

  return { editions: editions.length, articles: writtenArticles };
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  (async () => {
    ensureRuntimeDirs();
    const db = new RadarDB();
    try {
      const profile = loadProfile();
      const result = await exportStaticBundle(db, profile, DEFAULT_PUBLISHED_DIR);
      console.log(
        `Exportado paquete estático para Vercel en ${DEFAULT_PUBLISHED_DIR}: ${result.editions} edición(es), ${result.articles} artículo(s) limpios pre-extraídos.`,
      );
    } finally {
      db.close();
    }
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
