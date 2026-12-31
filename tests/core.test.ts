import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, extractImageUrl, parseFeedXml } from '../server/collectors/rss.js';
import { computeDailyChange, computeExchangeStatuses } from '../server/markets.js';
import { exportProfileToOpml, parseOpmlFeeds } from '../server/opml.js';
import { isPrivateIpAddress, isSafePublicUrl, sanitizeArticleHtml } from '../server/reader.js';
import { canonicalizeUrl, deduplicateAndScore, overlapCoefficient } from '../server/scoring.js';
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

describe('Wave 4: clustering, horarios de bolsa, SSRF IPv6, OPML, búsqueda y citas', () => {
  it('agrupa noticias del mismo evento de medios chilenos distintos dentro de 48h y guarda articleTitle sin mutar', () => {
    const now = Date.now();
    const sourceA = {
      feedId: 'cooperativa',
      label: 'Cooperativa',
      url: 'https://cooperativa.cl',
      section: 'economia' as const,
    };
    const sourceB = {
      feedId: 'df',
      label: 'Diario Financiero',
      url: 'https://df.cl',
      section: 'economia' as const,
    };
    const sourceOld = {
      feedId: 'chocale',
      label: 'Chocale',
      url: 'https://chocale.cl',
      section: 'economia' as const,
    };

    const raw: RawCollectedItem[] = [
      {
        url: 'https://cooperativa.cl/noticias/banco-central-mantiene-tasa',
        title: 'Banco Central mantiene tasa de interés en Chile tras reunión mensual',
        snippet: 'El Consejo decidió conservar la TPM sin cambios.',
        imageUrl: null,
        section: 'economia',
        mediaType: 'article',
        videoId: null,
        publishedAt: new Date(now - 2 * 3_600_000).toISOString(),
        source: sourceA,
      },
      {
        url: 'https://www.df.cl/mercados/banco-central-tasa-interes-chile',
        title: 'Banco Central mantiene tasa de interés en Chile',
        snippet: 'Decisión unánime del emisor.',
        imageUrl: null,
        section: 'economia',
        mediaType: 'article',
        videoId: null,
        publishedAt: new Date(now - 10 * 3_600_000).toISOString(),
        source: sourceB,
      },
      {
        url: 'https://chocale.cl/banco-central-tasa-interes-mes-pasado',
        title: 'Banco Central mantiene tasa de interés en Chile',
        snippet: 'Nota de hace varios días.',
        imageUrl: null,
        section: 'economia',
        mediaType: 'article',
        videoId: null,
        publishedAt: new Date(now - 72 * 3_600_000).toISOString(),
        source: sourceOld,
      },
    ];

    const ranked = deduplicateAndScore(raw, DEFAULT_PROFILE, now);
    assert.equal(ranked.length, 2);
    const merged = ranked.find((r) => r.sources.length === 2);
    assert.ok(merged);
    assert.equal(
      merged.sources[0].articleTitle,
      'Banco Central mantiene tasa de interés en Chile tras reunión mensual',
    );
    assert.equal(merged.sources[1].articleTitle, 'Banco Central mantiene tasa de interés en Chile');
    assert.equal('articleTitle' in sourceA, false);
    assert.equal('articleTitle' in sourceB, false);
    assert.equal(overlapCoefficient(new Set(), new Set(['a'])), 0);
  });

  it('calcula estado de Wall Street y Santiago (lunes 11:00 NY abierta vs sábado cerrada)', () => {
    // 2026-12-28T16:00:00Z = lunes 11:00 EST (NY) / lunes 13:00 CLST (Santiago)
    const mondayMs = Date.parse('2026-12-28T16:00:00Z');
    const openStatuses = computeExchangeStatuses([], mondayMs);
    const nyOpen = openStatuses.find((e) => e.id === 'ny');
    const clOpen = openStatuses.find((e) => e.id === 'santiago');
    assert.equal(nyOpen?.state, 'open');
    assert.equal(nyOpen?.label, 'Abierta');
    assert.equal(clOpen?.state, 'open');
    assert.equal(clOpen?.label, 'Abierta');

    // 2026-12-26T16:00:00Z = sábado 11:00 EST (NY) / sábado 13:00 CLST (Santiago)
    const saturdayMs = Date.parse('2026-12-26T16:00:00Z');
    const closedStatuses = computeExchangeStatuses(
      [
        {
          symbol: '^GSPC',
          label: 'S&P 500',
          group: 'indices',
          price: 6000,
          previousClose: 5990,
          change: 10,
          changePercent: 0.17,
          currency: 'USD',
          sparkline: [],
          marketTime: null,
          ok: true,
          marketState: 'open',
        },
      ],
      saturdayMs,
    );
    assert.equal(closedStatuses.find((e) => e.id === 'ny')?.state, 'closed');
    assert.equal(closedStatuses.find((e) => e.id === 'ny')?.label, 'Cerrada');
    assert.equal(closedStatuses.find((e) => e.id === 'santiago')?.state, 'closed');
    assert.equal(closedStatuses.find((e) => e.id === 'santiago')?.label, 'Cerrada');
  });

  it('detecta IPs privadas IPv4, IPv6 y mapeadas ::ffff: y permite públicas', () => {
    assert.equal(isPrivateIpAddress('10.0.0.1'), true);
    assert.equal(isPrivateIpAddress('127.0.0.1'), true);
    assert.equal(isPrivateIpAddress('169.254.169.254'), true);
    assert.equal(isPrivateIpAddress('172.16.0.5'), true);
    assert.equal(isPrivateIpAddress('192.168.1.10'), true);
    assert.equal(isPrivateIpAddress('100.64.0.1'), true);
    assert.equal(isPrivateIpAddress('0.0.0.0'), true);
    assert.equal(isPrivateIpAddress('::'), true);
    assert.equal(isPrivateIpAddress('::1'), true);
    assert.equal(isPrivateIpAddress('fe80::1%en0'), true);
    assert.equal(isPrivateIpAddress('fd12:3456::1'), true);
    assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
    assert.equal(isPrivateIpAddress('[::ffff:10.0.0.2]'), true);
    assert.equal(isPrivateIpAddress('::ffff:7f00:1'), true);
    assert.equal(isPrivateIpAddress('1.1.1.1'), false);
    assert.equal(isPrivateIpAddress('2606:4700:4700::1111'), false);
    assert.equal(isPrivateIpAddress('::ffff:1.1.1.1'), false);
  });

  it('exporta e importa OPML preservando las 6 secciones y rechazando javascript:', () => {
    const opml = exportProfileToOpml(DEFAULT_PROFILE);
    const parsed = parseOpmlFeeds(opml);
    assert.equal(parsed.length, DEFAULT_PROFILE.feeds.length);
    const sections = new Set(parsed.map((f) => f.section));
    assert.deepEqual(Array.from(sections).sort(), [...SECTION_ORDER].sort());

    const gnews = parsed.find((f) => f.name === 'Bolsa de Santiago / IPSA');
    assert.ok(gnews?.url.includes('&hl=es-419&gl=CL&ceid=CL:es-419'));

    const malicious = `<?xml version="1.0" encoding="UTF-8"?>
      <opml version="2.0">
        <body>
          <outline text="Tecnología e IA">
            <outline type="rss" text="Malicioso" xmlUrl="javascript:alert(1)" />
            <outline type="rss" text="Seguro" xmlUrl="https://ejemplo.cl/feed.xml" />
            <outline type="rss" text="Duplicado" xmlUrl="https://ejemplo.cl/feed.xml/" />
          </outline>
        </body>
      </opml>`;
    const safeFeeds = parseOpmlFeeds(malicious);
    assert.equal(safeFeeds.length, 1);
    assert.equal(safeFeeds[0].url, 'https://ejemplo.cl/feed.xml');
    assert.equal(safeFeeds[0].section, 'tecnologia');
  });

  it('busca en ediciones y guardados con searchAll y evita citas duplicadas en appendHighlightToSaved', () => {
    const db = new RadarDB(':memory:');
    try {
      const ed1 = db.createCollectedEdition(
        [
          {
            canonicalUrl: 'https://ejemplo.cl/nota-cobre',
            url: 'https://ejemplo.cl/nota-cobre',
            title: 'El precio del cobre 100% en alza',
            rawSnippet: 'Demanda asiática impulsa el metal rojo.',
            imageUrl: null,
            section: 'economia',
            mediaType: 'article',
            videoId: null,
            sources: [{ feedId: 'df', label: 'DF', url: 'https://df.cl', section: 'economia' }],
            ruleScore: 8.2,
            matchedInterests: ['cobre'],
            matchedMuted: [],
          },
        ],
        'Edición antigua',
      );
      const ed2 = db.createCollectedEdition(
        [
          {
            canonicalUrl: 'https://ejemplo.cl/nota-cobre',
            url: 'https://ejemplo.cl/nota-cobre',
            title: 'El precio del cobre 100% en alza',
            rawSnippet: 'Actualización más reciente.',
            imageUrl: null,
            section: 'economia',
            mediaType: 'article',
            videoId: null,
            sources: [{ feedId: 'df', label: 'DF', url: 'https://df.cl', section: 'economia' }],
            ruleScore: 9.0,
            matchedInterests: ['cobre'],
            matchedMuted: [],
          },
        ],
        'Edición reciente',
      );
      assert.ok(ed1.id !== ed2.id);

      assert.deepEqual(db.searchAll('a'), { query: 'a', items: [], saved: [] });

      const first = db.appendHighlightToSaved({
        section: 'economia',
        title: 'Informe sobre cobre',
        url: 'https://ejemplo.cl/nota-cobre',
        summarySimpleEs: 'Resumen breve del cobre.',
        quote: 'Primera   cita   destacada del artículo.',
      });
      assert.equal(first.notes, '> "Primera cita destacada del artículo."');

      const dup = db.appendHighlightToSaved({
        section: 'economia',
        title: 'Informe sobre cobre',
        url: 'https://ejemplo.cl/nota-cobre',
        quote: 'Primera cita destacada del artículo.',
      });
      assert.equal(dup.notes, '> "Primera cita destacada del artículo."');

      const second = db.appendHighlightToSaved({
        section: 'economia',
        title: 'Informe sobre cobre',
        url: 'https://ejemplo.cl/nota-cobre',
        quote: 'Segunda cita clave para revisar después.',
      });
      assert.equal(
        second.notes,
        '> "Primera cita destacada del artículo."\n\n> "Segunda cita clave para revisar después."',
      );

      const results = db.searchAll('cobre');
      assert.equal(results.items.length, 1);
      assert.equal(results.items[0].editionTitle, 'Edición reciente');
      assert.equal(results.saved.length, 1);
      assert.equal(results.saved[0].title, 'Informe sobre cobre');

      // Verifica escape de % en LIKE
      const literal = db.searchAll('100%');
      assert.equal(literal.items.length, 1);
      assert.equal(db.searchAll('100_').items.length, 0);
    } finally {
      db.close();
    }
  });
});
