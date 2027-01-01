import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH } from './paths.js';
import { canonicalizeUrl } from './scoring.js';
import type {
  BriefingBullet,
  CleanArticle,
  CuratedEditionInput,
  EditionMode,
  GlobalSearchItem,
  GlobalSearchResponse,
  MediaType,
  MergedCandidate,
  RadarEdition,
  RadarEditionDetail,
  RadarItem,
  SavedArticle,
  SavedStatus,
  SectionId,
  SourceBadge,
} from '../shared/types.js';

function estimateReadingMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.min(6, Math.ceil(words / 110)));
}

interface SearchIndex {
  name: string;
  source: string;
  columns: string[];
  titleColumns: string[];
}

const ITEMS_INDEX: SearchIndex = {
  name: 'items_fts',
  source: 'items',
  columns: ['title', 'title_es', 'summary_simple_es', 'raw_snippet', 'tags_json'],
  titleColumns: ['title', 'title_es'],
};

const SAVED_INDEX: SearchIndex = {
  name: 'saved_articles_fts',
  source: 'saved_articles',
  columns: ['title', 'summary_simple_es', 'notes'],
  titleColumns: ['title'],
};

const MAX_SEARCH_WORDS = 12;

/** Un medio que no abrió puede haber fallado solo un momento: después de este plazo se vuelve a intentar. */
const BLOCKED_ARTICLE_TTL_MS = 60 * 60 * 1000;

/** "chile inflación" → todas las palabras, en cualquier orden y como comienzo de palabra. Null si no hay palabras. */
function buildMatchQuery(query: string): string | null {
  const words = query.normalize('NFC').match(/[\p{L}\p{N}]+/gu)?.slice(0, MAX_SEARCH_WORDS);
  if (!words) return null;
  // Una letra suelta ("S&P 500") calza con casi todo si se toma como comienzo de palabra, salvo que aún se esté escribiendo.
  return words
    .map((word, index) => (word.length > 1 || index === words.length - 1 ? `"${word}"*` : `"${word}"`))
    .join(' AND ');
}

export class RadarDB {
  public readonly db: DatabaseSync;

  constructor(dbPath = DB_PATH) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    // El servidor y `npm run collect` pueden escribir a la vez: esperar en vez de fallar.
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS editions (
        id TEXT PRIMARY KEY,
        date_key TEXT NOT NULL,
        title TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'collected',
        summary_intro TEXT NOT NULL DEFAULT '',
        briefing_bullets_json TEXT NOT NULL DEFAULT '[]',
        podcast_script TEXT,
        audio_path TEXT,
        audio_voice TEXT,
        audio_duration_sec REAL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        edition_id TEXT NOT NULL,
        section TEXT NOT NULL DEFAULT 'actualidad',
        canonical_url TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        title_es TEXT,
        image_url TEXT,
        sources_json TEXT NOT NULL DEFAULT '[]',
        raw_snippet TEXT NOT NULL DEFAULT '',
        summary_simple_es TEXT,
        why_it_matters_es TEXT,
        key_takeaway_es TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        rule_score REAL NOT NULL DEFAULT 0,
        ai_score REAL,
        final_score REAL NOT NULL DEFAULT 0,
        is_featured INTEGER NOT NULL DEFAULT 0,
        is_read INTEGER NOT NULL DEFAULT 0,
        media_type TEXT NOT NULL DEFAULT 'article',
        video_id TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (edition_id) REFERENCES editions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_items_edition_score ON items (edition_id, section, final_score DESC);
      CREATE INDEX IF NOT EXISTS idx_items_canonical_url ON items (canonical_url);

      CREATE TABLE IF NOT EXISTS saved_articles (
        id TEXT PRIMARY KEY,
        item_id TEXT,
        section TEXT NOT NULL DEFAULT 'actualidad',
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        image_url TEXT,
        summary_simple_es TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'por_leer',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS article_cache (
        canonical_url TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        byline TEXT,
        site_name TEXT,
        image_url TEXT,
        content_html TEXT NOT NULL DEFAULT '',
        word_count INTEGER NOT NULL DEFAULT 0,
        reading_minutes INTEGER NOT NULL DEFAULT 1,
        blocked INTEGER NOT NULL DEFAULT 0,
        blocked_reason TEXT,
        fetched_at TEXT NOT NULL
      );
    `);

    // Safe forward migrations for existing databases
    const cols = this.db.prepare('PRAGMA table_info(items)').all() as Array<{ name: string }>;
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('media_type')) {
      this.db.exec("ALTER TABLE items ADD COLUMN media_type TEXT NOT NULL DEFAULT 'article'");
    }
    if (!names.has('video_id')) {
      this.db.exec('ALTER TABLE items ADD COLUMN video_id TEXT');
    }

    this.ensureSearchIndex(ITEMS_INDEX);
    this.ensureSearchIndex(SAVED_INDEX);
  }

  /** Crea el índice de búsqueda la primera vez, con lo que ya hay guardado; los triggers lo mantienen al día. */
  private ensureSearchIndex({ name, source, columns }: SearchIndex): void {
    const exists = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    if (exists) {
      // El índice apunta al rowid, que en tablas con clave de texto SQLite puede renumerar (VACUUM, respaldos).
      // Comprobarlo toma pocos milisegundos y evita resultados equivocados.
      try {
        this.db.exec(`INSERT INTO ${name}(${name}, rank) VALUES ('integrity-check', 1)`);
      } catch {
        this.db.exec(`INSERT INTO ${name}(${name}) VALUES ('rebuild')`);
      }
      return;
    }

    const list = columns.join(', ');
    const values = (row: 'new' | 'old') => [`${row}.rowid`, ...columns.map((column) => `${row}.${column}`)].join(', ');
    const add = `INSERT INTO ${name}(rowid, ${list}) VALUES (${values('new')});`;
    const remove = `INSERT INTO ${name}(${name}, rowid, ${list}) VALUES ('delete', ${values('old')});`;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE ${name} USING fts5(
          ${list}, content='${source}', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
        );
        CREATE TRIGGER ${name}_insert AFTER INSERT ON ${source} BEGIN ${add} END;
        CREATE TRIGGER ${name}_delete AFTER DELETE ON ${source} BEGIN ${remove} END;
        CREATE TRIGGER ${name}_update AFTER UPDATE OF ${list} ON ${source} BEGIN ${remove} ${add} END;
        INSERT INTO ${name}(${name}) VALUES ('rebuild');
      `);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private mapEdition(row: Record<string, unknown>, counts?: { total: number; curated: number }): RadarEdition {
    return {
      id: String(row.id),
      dateKey: String(row.date_key),
      title: String(row.title),
      mode: (row.mode as EditionMode) ?? 'collected',
      summaryIntro: String(row.summary_intro ?? ''),
      briefingBullets: safeParseJson<BriefingBullet[]>(String(row.briefing_bullets_json ?? '[]'), []),
      itemCount: counts?.total,
      curatedCount: counts?.curated,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapItem(row: Record<string, unknown>): RadarItem {
    const summarySimpleEs = (row.summary_simple_es as string | null) ?? null;
    const rawSnippet = String(row.raw_snippet ?? '');
    const whyItMattersEs = (row.why_it_matters_es as string | null) ?? null;
    return {
      id: String(row.id),
      editionId: String(row.edition_id),
      section: (row.section as SectionId) ?? 'actualidad',
      canonicalUrl: String(row.canonical_url),
      url: String(row.url),
      title: String(row.title),
      titleEs: (row.title_es as string | null) ?? null,
      imageUrl: (row.image_url as string | null) ?? null,
      sources: safeParseJson<SourceBadge[]>(String(row.sources_json ?? '[]'), []),
      rawSnippet,
      summarySimpleEs,
      whyItMattersEs,
      keyTakeawayEs: (row.key_takeaway_es as string | null) ?? null,
      tags: safeParseJson<string[]>(String(row.tags_json ?? '[]'), []),
      ruleScore: Number(row.rule_score ?? 0),
      aiScore: row.ai_score === null || row.ai_score === undefined ? null : Number(row.ai_score),
      finalScore: Number(row.final_score ?? 0),
      isFeatured: Number(row.is_featured ?? 0) === 1,
      isRead: Number(row.is_read ?? 0) === 1,
      mediaType: (row.media_type as MediaType) ?? 'article',
      videoId: (row.video_id as string | null) ?? null,
      readingMinutes: estimateReadingMinutes(`${summarySimpleEs ?? rawSnippet} ${whyItMattersEs ?? ''}`),
      publishedAt: (row.published_at as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  }

  private mapSaved(row: Record<string, unknown>): SavedArticle {
    return {
      id: String(row.id),
      itemId: (row.item_id as string | null) ?? null,
      section: (row.section as SectionId) ?? 'actualidad',
      title: String(row.title),
      url: String(row.url),
      imageUrl: (row.image_url as string | null) ?? null,
      summarySimpleEs: String(row.summary_simple_es ?? ''),
      notes: String(row.notes ?? ''),
      status: (row.status as SavedStatus) ?? 'por_leer',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapCachedArticle(row: Record<string, unknown>): CleanArticle {
    return {
      canonicalUrl: String(row.canonical_url),
      title: String(row.title ?? ''),
      byline: (row.byline as string | null) ?? null,
      siteName: (row.site_name as string | null) ?? null,
      imageUrl: (row.image_url as string | null) ?? null,
      contentHtml: String(row.content_html ?? ''),
      wordCount: Number(row.word_count ?? 0),
      readingMinutes: Number(row.reading_minutes ?? 1),
      blocked: Number(row.blocked ?? 0) === 1,
      blockedReason: (row.blocked_reason as string | null) ?? null,
      fetchedAt: String(row.fetched_at),
    };
  }

  public nextEditionId(dateKey = todayDateKey()): string {
    const rows = this.db
      .prepare('SELECT id FROM editions WHERE date_key = ?')
      .all(dateKey) as Array<{ id: string }>;
    let maxIdx = 0;
    for (const r of rows) {
      const m = r.id.match(/-(\d+)$/);
      if (m) maxIdx = Math.max(maxIdx, Number(m[1]));
    }
    return `${dateKey}-${maxIdx + 1}`;
  }

  public createCollectedEdition(candidates: MergedCandidate[], title?: string): RadarEditionDetail {
    const now = new Date().toISOString();
    const dateKey = todayDateKey();
    const editionId = this.nextEditionId(dateKey);
    const editionTitle = title ?? `Edición del ${formatSpanishDate(dateKey)}`;
    const intro = `Se reunieron ${candidates.length} noticias y videos frescos en tus 6 secciones, priorizando Chile y Latinoamérica.`;

    this.db
      .prepare(`
        INSERT INTO editions (id, date_key, title, mode, summary_intro, briefing_bullets_json, created_at, updated_at)
        VALUES (?, ?, ?, 'collected', ?, '[]', ?, ?)
      `)
      .run(editionId, dateKey, editionTitle, intro, now, now);

    const insertItem = this.db.prepare(`
      INSERT INTO items (
        id, edition_id, section, canonical_url, url, title, image_url, sources_json, raw_snippet,
        tags_json, rule_score, final_score, is_featured, is_read, media_type, video_id, published_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)
    `);

    for (const c of candidates) {
      insertItem.run(
        crypto.randomUUID(),
        editionId,
        c.section,
        c.canonicalUrl,
        c.url,
        c.title,
        c.imageUrl,
        JSON.stringify(c.sources),
        c.rawSnippet,
        JSON.stringify(c.matchedInterests.slice(0, 4)),
        c.ruleScore,
        c.ruleScore,
        c.mediaType,
        c.videoId,
        c.publishedAt ?? null,
        now,
      );
    }

    return this.getEdition(editionId)!;
  }

  public applyCuratedEdition(input: CuratedEditionInput): RadarEditionDetail {
    const now = new Date().toISOString();
    const targetId = input.editionId || this.listEditions(1)[0]?.id;
    let edition = targetId ? this.getEdition(targetId) : null;

    if (!edition) {
      const dateKey = todayDateKey();
      const newId = this.nextEditionId(dateKey);
      this.db
        .prepare(`
          INSERT INTO editions (id, date_key, title, mode, summary_intro, briefing_bullets_json, created_at, updated_at)
          VALUES (?, ?, ?, 'antigravity', ?, ?, ?, ?)
        `)
        .run(newId, dateKey, input.title, input.summary_intro, JSON.stringify(input.briefing_bullets ?? []), now, now);
      edition = this.getEdition(newId)!;
    }

    const existingItems = this.getItemsForEdition(edition.id);
    const byCanonical = new Map<string, RadarItem>();
    for (const it of existingItems) byCanonical.set(it.canonicalUrl, it);

    this.db.prepare('UPDATE items SET is_featured = 0 WHERE edition_id = ?').run(edition.id);

    const updateStmt = this.db.prepare(`
      UPDATE items
      SET section = ?, title_es = ?, summary_simple_es = ?, why_it_matters_es = ?, key_takeaway_es = ?,
          tags_json = ?, ai_score = ?, final_score = ?, is_featured = ?
      WHERE id = ?
    `);

    const insertStmt = this.db.prepare(`
      INSERT INTO items (
        id, edition_id, section, canonical_url, url, title, title_es, image_url, sources_json, raw_snippet,
        summary_simple_es, why_it_matters_es, key_takeaway_es, tags_json, rule_score, ai_score, final_score,
        is_featured, is_read, media_type, video_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '[]', '', ?, ?, ?, ?, ?, ?, ?, ?, 0, 'article', NULL, ?)
    `);

    for (const curated of input.items) {
      const canon = curated.canonicalUrl
        ? canonicalizeUrl(curated.canonicalUrl)
        : curated.url
          ? canonicalizeUrl(curated.url)
          : '';
      const matched = canon ? byCanonical.get(canon) : undefined;
      const aiScore = Math.max(0, Math.min(10, Math.round(curated.ai_score * 10) / 10));
      const isFeatured = curated.is_featured ? 1 : 0;

      if (matched) {
        const finalScore = Math.round((matched.ruleScore * 0.3 + aiScore * 0.7) * 10) / 10;
        const mergedTags = curated.tags && curated.tags.length > 0 ? curated.tags : matched.tags;
        updateStmt.run(
          curated.section ?? matched.section,
          curated.title_es,
          curated.summary_simple_es,
          curated.why_it_matters_es,
          curated.key_takeaway_es ?? null,
          JSON.stringify(mergedTags),
          aiScore,
          finalScore,
          isFeatured,
          matched.id,
        );
      } else {
        const url = curated.url || curated.canonicalUrl || '';
        const finalCanon = canon || canonicalizeUrl(url || curated.title_es);
        insertStmt.run(
          crypto.randomUUID(),
          edition.id,
          curated.section ?? 'actualidad',
          finalCanon,
          url,
          curated.title || curated.title_es,
          curated.title_es,
          curated.summary_simple_es,
          curated.why_it_matters_es,
          curated.key_takeaway_es ?? null,
          JSON.stringify(curated.tags ?? []),
          aiScore,
          aiScore,
          aiScore,
          isFeatured,
          now,
        );
      }
    }

    this.db
      .prepare(`
        UPDATE editions
        SET title = ?, mode = 'antigravity', summary_intro = ?, briefing_bullets_json = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(input.title, input.summary_intro, JSON.stringify(input.briefing_bullets ?? []), now, edition.id);

    return this.getEdition(edition.id)!;
  }

  public getItemById(id: string): RadarItem | null {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapItem(row) : null;
  }

  public updateItemImage(id: string, imageUrl: string): void {
    this.db
      .prepare(`UPDATE items SET image_url = ? WHERE id = ? AND (image_url IS NULL OR image_url = '')`)
      .run(imageUrl, id);
  }

  public setItemRead(id: string, isRead: boolean): RadarItem | null {
    const res = this.db.prepare('UPDATE items SET is_read = ? WHERE id = ?').run(isRead ? 1 : 0, id);
    if (Number(res.changes) === 0) return null;
    return this.getItemById(id);
  }

  public getCachedArticle(canonicalUrl: string, nowMs = Date.now()): CleanArticle | null {
    const row = this.db
      .prepare('SELECT * FROM article_cache WHERE canonical_url = ?')
      .get(canonicalUrl) as Record<string, unknown> | undefined;
    if (!row) return null;
    const article = this.mapCachedArticle(row);
    const expired = article.blocked && !(nowMs - Date.parse(article.fetchedAt) < BLOCKED_ARTICLE_TTL_MS);
    return expired ? null : article;
  }

  /** Guarda el artículo y devuelve el que quedó: un intento fallido no reemplaza una copia que sí se pudo leer. */
  public saveCachedArticle(article: CleanArticle): CleanArticle {
    this.db
      .prepare(`
        INSERT INTO article_cache (
          canonical_url, title, byline, site_name, image_url, content_html,
          word_count, reading_minutes, blocked, blocked_reason, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(canonical_url) DO UPDATE SET
          title = excluded.title,
          byline = excluded.byline,
          site_name = excluded.site_name,
          image_url = excluded.image_url,
          content_html = excluded.content_html,
          word_count = excluded.word_count,
          reading_minutes = excluded.reading_minutes,
          blocked = excluded.blocked,
          blocked_reason = excluded.blocked_reason,
          fetched_at = excluded.fetched_at
        WHERE excluded.blocked = 0 OR article_cache.blocked = 1
      `)
      .run(
        article.canonicalUrl,
        article.title,
        article.byline,
        article.siteName,
        article.imageUrl,
        article.contentHtml,
        article.wordCount,
        article.readingMinutes,
        article.blocked ? 1 : 0,
        article.blockedReason,
        article.fetchedAt,
      );
    return this.getCachedArticle(article.canonicalUrl) ?? article;
  }

  public listEditions(limit = 30): RadarEdition[] {
    const rows = this.db
      .prepare(`
        SELECT e.*,
          (SELECT COUNT(*) FROM items i WHERE i.edition_id = e.id) AS item_count,
          (SELECT COUNT(*) FROM items i WHERE i.edition_id = e.id AND i.summary_simple_es IS NOT NULL AND i.summary_simple_es != '') AS curated_count
        FROM editions e
        ORDER BY e.created_at DESC
        LIMIT ?
      `)
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) =>
      this.mapEdition(r, { total: Number(r.item_count ?? 0), curated: Number(r.curated_count ?? 0) }),
    );
  }

  public getItemsForEdition(editionId: string): RadarItem[] {
    const rows = this.db
      .prepare(`
        SELECT * FROM items
        WHERE edition_id = ?
        ORDER BY
          is_featured DESC,
          CASE WHEN summary_simple_es IS NOT NULL AND summary_simple_es != '' THEN 0 ELSE 1 END ASC,
          final_score DESC,
          published_at DESC
      `)
      .all(editionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapItem(r));
  }

  public getEdition(editionId: string): RadarEditionDetail | null {
    const row = this.db
      .prepare('SELECT * FROM editions WHERE id = ?')
      .get(editionId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const items = this.getItemsForEdition(editionId);
    const curated = items.filter((i) => i.summarySimpleEs).length;
    return {
      ...this.mapEdition(row, { total: items.length, curated }),
      items,
    };
  }

  public listSaved(): SavedArticle[] {
    const rows = this.db
      .prepare('SELECT * FROM saved_articles ORDER BY updated_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSaved(r));
  }

  public addSaved(input: {
    itemId?: string | null;
    section?: SectionId;
    title: string;
    url: string;
    imageUrl?: string | null;
    summarySimpleEs?: string;
    notes?: string;
    status?: SavedStatus;
  }): SavedArticle {
    const existing = this.db
      .prepare('SELECT * FROM saved_articles WHERE url = ?')
      .get(input.url) as Record<string, unknown> | undefined;
    if (existing) return this.mapSaved(existing);

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.db
      .prepare(`
        INSERT INTO saved_articles (id, item_id, section, title, url, image_url, summary_simple_es, notes, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.itemId ?? null,
        input.section ?? 'actualidad',
        input.title,
        input.url,
        input.imageUrl ?? null,
        input.summarySimpleEs ?? '',
        input.notes ?? '',
        input.status ?? 'por_leer',
        now,
        now,
      );
    const created = this.db
      .prepare('SELECT * FROM saved_articles WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapSaved(created);
  }

  public updateSaved(id: string, patch: { notes?: string; status?: SavedStatus }): SavedArticle | null {
    const current = this.db
      .prepare('SELECT * FROM saved_articles WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!current) return null;
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE saved_articles SET notes = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.notes ?? String(current.notes ?? ''),
        patch.status ?? String(current.status ?? 'por_leer'),
        now,
        id,
      );
    const updated = this.db
      .prepare('SELECT * FROM saved_articles WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapSaved(updated);
  }

  public deleteSaved(id: string): boolean {
    const res = this.db.prepare('DELETE FROM saved_articles WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  public searchAll(query: string, limit = 25): GlobalSearchResponse {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return { query: trimmed, items: [], saved: [] };
    }

    const match = buildMatchQuery(trimmed);
    if (!match) {
      return { query: trimmed, items: [], saved: [] };
    }
    const inTitle = ({ titleColumns }: SearchIndex) => `{${titleColumns.join(' ')}} : (${match})`;

    // Primero las que llevan todas las palabras en el título y, dentro de cada grupo, las más recientes.
    const safeLimit = Math.max(1, Math.floor(limit));
    const itemRows = this.db
      .prepare(`
        SELECT i.*, e.title AS edition_title, e.date_key AS edition_date_key
        FROM items i
        JOIN editions e ON e.id = i.edition_id
        WHERE i.rowid IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)
        ORDER BY
          i.rowid IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?) DESC,
          e.created_at DESC,
          i.final_score DESC
      `)
      .iterate(match, inTitle(ITEMS_INDEX)) as Iterable<Record<string, unknown>>;

    const seen = new Set<string>();
    const items: GlobalSearchItem[] = [];
    for (const row of itemRows) {
      const canon = String(row.canonical_url);
      if (seen.has(canon)) continue;
      seen.add(canon);
      items.push({
        ...this.mapItem(row),
        editionTitle: String(row.edition_title ?? ''),
        editionDateKey: String(row.edition_date_key ?? ''),
      });
      if (items.length >= safeLimit) break;
    }

    const savedRows = this.db
      .prepare(`
        SELECT * FROM saved_articles
        WHERE rowid IN (SELECT rowid FROM saved_articles_fts WHERE saved_articles_fts MATCH ?)
        ORDER BY
          rowid IN (SELECT rowid FROM saved_articles_fts WHERE saved_articles_fts MATCH ?) DESC,
          updated_at DESC
        LIMIT 20
      `)
      .all(match, inTitle(SAVED_INDEX)) as Array<Record<string, unknown>>;

    return {
      query: trimmed,
      items,
      saved: savedRows.map((row) => this.mapSaved(row)),
    };
  }

  public appendHighlightToSaved(input: {
    itemId?: string | null;
    section?: SectionId;
    title: string;
    url: string;
    imageUrl?: string | null;
    summarySimpleEs?: string;
    quote: string;
  }): SavedArticle {
    const cleanQuote = input.quote.replace(/\s+/g, ' ').trim().slice(0, 360);
    const existing = this.addSaved({
      itemId: input.itemId ?? null,
      section: input.section ?? 'actualidad',
      title: input.title,
      url: input.url,
      imageUrl: input.imageUrl ?? null,
      summarySimpleEs: input.summarySimpleEs ?? '',
    });

    if (!cleanQuote || existing.notes.includes(cleanQuote)) {
      return existing;
    }

    const quoteLine = `> "${cleanQuote}"`;
    const nextNotes = existing.notes.trim() ? `${existing.notes.trim()}\n\n${quoteLine}` : quoteLine;
    return this.updateSaved(existing.id, { notes: nextNotes }) ?? existing;
  }

  public exportSavedMarkdown(): string {
    const articles = this.listSaved();
    const lines: string[] = [
      '# Noticias guardadas — Radar Editorial',
      '',
      `Actualizado: ${new Date().toLocaleString('es-CL')}`,
      '',
    ];
    if (articles.length === 0) {
      lines.push('_Todavía no hay noticias guardadas._');
    } else {
      for (const a of articles) {
        lines.push(`## ${a.title}`);
        lines.push(`- **Sección:** ${a.section} · **Estado:** ${a.status}`);
        lines.push(`- **Enlace:** ${a.url}`);
        if (a.summarySimpleEs) lines.push(`- **En palabras simples:** ${a.summarySimpleEs}`);
        if (a.notes) lines.push(`- **Mis notas:** ${a.notes}`);
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  public close(): void {
    this.db.close();
  }
}

export function ensureRuntimeDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function todayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatSpanishDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
