import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, extractImageUrl, parseFeedXml } from '../server/collectors/rss.js';
import { computeDailyChange } from '../server/markets.js';
import { isSafePublicUrl, sanitizeArticleHtml } from '../server/reader.js';
import { canonicalizeUrl, deduplicateAndScore } from '../server/scoring.js';
import { DEFAULT_PROFILE, SECTION_ORDER } from '../server/profile.js';
import { RadarDB } from '../server/db.js';
import type { RawCollectedItem } from '../shared/types.js';

describe('RSS & YouTube parsing', () => {
  it('decodifica entidades HTML en español, barras y etiquetas', () => {
    const cleaned = cleanText(
      '<p>El d&oacute;lar en Chile subi&oacute; &#x2F; baj&oacute; hoy &mdash; seg&uacute;n &ldquo;expertos&rdquo;&#x27;s</p>',
    );
    assert.equal(cleaned, 'El dólar en Chile subió / bajó hoy — según “expertos”\'s');
  });

  it('extrae imágenes válidas y descarta píxeles de seguimiento', () => {
    const url = extractImageUrl(
      {
        'media:content': [
          { '@_url': 'https://cdn.example.com/pixel-1x1.png', '@_width': '1', '@_type': 'image/png' },
          { '@_url': 'https://cdn.example.com/hero.jpg', '@_width': '1200', '@_type': 'image/jpeg' },
        ],
      },
      '',
    );
    assert.equal(url, 'https://cdn.example.com/hero.jpg');
  });

  it('parsea videos de YouTube con videoId, miniatura y descripción', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <title>Dot CSV</title>
        <entry>
          <yt:videoId>dQw4w9WgXcQ</yt:videoId>
          <title>La IA explicada en simple</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"/>
          <published>2026-12-31T12:00:00+00:00</published>
          <media:group>
            <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"/>
            <media:description>Un resumen claro sobre cómo funcionan los modelos.</media:description>
          </media:group>
        </entry>
      </feed>`;
    const items = parseFeedXml(xml, {
      id: 'yt-dotcsv',
      name: 'Dot CSV',
      url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCy5znSnfMsDwaLlROnZ7Qbg',
      section: 'tecnologia',
      enabled: true,
      isYoutube: true,
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].mediaType, 'video');
    assert.equal(items[0].videoId, 'dQw4w9WgXcQ');
  });
});

describe('Market quote daily delta', () => {
  it('calcula variación real de 1 día usando el penúltimo cierre válido (no el de 5 días)', () => {
    const delta = computeDailyChange(105, [90, 95, 98, 100, 105], 90);
    assert.equal(delta.previousClose, 100);
    assert.equal(delta.change, 5);
    assert.equal(delta.changePercent, 5);
  });

  it('tiene las 6 secciones y los 18 símbolos por defecto', () => {
    assert.deepEqual(SECTION_ORDER, [
      'actualidad',
      'bolsa',
      'economia',
      'tecnologia',
      'ciencia',
      'entretenimiento',
    ]);
    assert.equal(DEFAULT_PROFILE.watchlist.length, 18);
  });
});

describe('Reader security & sanitization', () => {
  it('bloquea URLs privadas o locales (SSRF) y permite HTTPS públicas', () => {
    assert.equal(isSafePublicUrl('http://127.0.0.1:4173/api/profile'), false);
    assert.equal(isSafePublicUrl('http://192.168.1.10/admin'), false);
    assert.equal(isSafePublicUrl('file:///etc/passwd'), false);
    assert.equal(isSafePublicUrl('https://www.ciperchile.cl/2026/12/nota/'), true);
  });

  it('limpia scripts/estilos/iframes y resuelve URLs relativas', () => {
    const { html, text } = sanitizeArticleHtml(
      '<div><script>alert(1)</script><p onclick="bad()">Hola <a href="/nota">enlace</a></p><img src="/foto.jpg" onerror="x()"/></div>',
      'https://ejemplo.cl/base/',
    );
    assert.ok(!html.includes('<script'));
    assert.ok(!html.includes('onclick'));
    assert.ok(html.includes('href="https://ejemplo.cl/nota"'));
    assert.ok(html.includes('src="https://ejemplo.cl/foto.jpg"'));
    assert.equal(text, 'Hola enlace');
  });
});

describe('Scoring Chile/Latam & Earnings', () => {
  it('prioriza reportes de ganancias y acciones de la Watchlist dentro de Bolsa', () => {
    assert.equal(
      canonicalizeUrl('https://www.ejemplo.cl/noticia/?utm_source=rss&oc=5#top'),
      'https://ejemplo.cl/noticia',
    );

    const now = Date.now();
    const raw: RawCollectedItem[] = [
      {
        url: 'https://finance.yahoo.com/news/nvidia-earnings-q4',
        title: 'Nvidia earnings beat expectations on AI data center revenue',
        snippet: 'EPS and guidance topped Wall Street estimates.',
        imageUrl: null,
        section: 'bolsa',
        mediaType: 'article',
        videoId: null,
        publishedAt: new Date(now - 2 * 3_600_000).toISOString(),
        source: { feedId: 'yf', label: 'Yahoo Finance', url: 'https://finance.yahoo.com', section: 'bolsa' },
      },
      {
        url: 'https://example.com/generic-market-note',
        title: 'Market calendar update for next month',
        snippet: 'Quiet trading session expected.',
        imageUrl: null,
        section: 'bolsa',
        mediaType: 'article',
        videoId: null,
        publishedAt: new Date(now - 2 * 3_600_000).toISOString(),
        source: { feedId: 'ot', label: 'Otro', url: 'https://example.com', section: 'bolsa' },
      },
    ];

    const ranked = deduplicateAndScore(raw, DEFAULT_PROFILE, now);
    assert.equal(ranked.length, 2);
    assert.ok(ranked[0].title.includes('Nvidia'));
    assert.ok(ranked[0].ruleScore > ranked[1].ruleScore + 1.0);
  });
});

describe('RadarDB article_cache & mediaType', () => {
  it('guarda artículos limpios en caché y conserva campos de video', () => {
    const db = new RadarDB(':memory:');
    try {
      const edition = db.createCollectedEdition([
        {
          canonicalUrl: 'https://youtube.com/watch?v=dQw4w9WgXcQ',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          title: 'Video de prueba',
          rawSnippet: 'Descripción.',
          imageUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          section: 'tecnologia',
          mediaType: 'video',
          videoId: 'dQw4w9WgXcQ',
          sources: [
            { feedId: 'yt', label: 'Dot CSV', url: 'https://youtube.com', section: 'tecnologia', isYoutube: true },
          ],
          ruleScore: 8.1,
          matchedInterests: [],
          matchedMuted: [],
        },
      ]);

      assert.equal(edition.items[0].mediaType, 'video');
      assert.equal(edition.items[0].videoId, 'dQw4w9WgXcQ');

      db.saveCachedArticle({
        canonicalUrl: 'https://ejemplo.cl/nota',
        title: 'Nota limpia',
        byline: 'Redacción',
        siteName: 'Ejemplo CL',
        imageUrl: 'https://ejemplo.cl/img.jpg',
        contentHtml: '<p>Texto limpio de ejemplo.</p>',
        wordCount: 150,
        readingMinutes: 1,
        blocked: false,
        blockedReason: null,
        fetchedAt: new Date().toISOString(),
      });

      const cached = db.getCachedArticle('https://ejemplo.cl/nota');
      assert.equal(cached?.title, 'Nota limpia');
    } finally {
      db.close();
    }
  });
});
