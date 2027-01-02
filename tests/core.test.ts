import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createAccessGuard, loadOrCreateAccessKey } from '../server/access.js';
import { getTradingSession, nextTradingDay } from '../server/calendar.js';
import { cleanText, collectSingleFeed, extractImageUrl, parseFeedXml } from '../server/collectors/rss.js';
import {
  buildHistory,
  computeDailyChange,
  computeExchangeStatuses,
  fetchMarketHistory,
  fetchMarketQuotes,
  futuresContractSymbol,
  isStaleQuote,
  lookupAndValidateTicker,
  toDailyCloses,
} from '../server/markets.js';
import { exportProfileToOpml, parseOpmlFeeds } from '../server/opml.js';
import { exportStaticBundle } from '../server/export-static.js';
import { parseWatchlistParam } from '../api/markets.js';
import { buildMonthGrid, groupEditionsByDay, shortDayBadge } from '../web/src/lib/calendar.js';
import { ArticleUnreachableError, extractArticle, fetchCleanArticle, sanitizeArticleHtml } from '../server/reader.js';
import { isPrivateIpAddress, isSafePublicUrl, safeFetch, type SafeFetchOptions } from '../server/safe-fetch.js';
import { canonicalizeUrl, deduplicateAndScore } from '../server/scoring.js';
import { DEFAULT_PROFILE, SECTION_ORDER } from '../server/profile.js';
import { RadarDB } from '../server/db.js';
import { formatPercent, formatPrice } from '../web/src/lib/markets.js';
import {
  arrangeSections,
  buildFrontPage,
  describeEditionDay,
  getSummary,
  matchesQuery,
  withoutHidden,
} from '../web/src/lib/front.js';
import type {
  CleanArticle,
  FeedConfig,
  MergedCandidate,
  RadarItem,
  RawCollectedItem,
  SectionId,
} from '../shared/types.js';
import { tidySnippet } from '../web/src/lib/articleText.js';
import { composeNotes, mergeNoteText, parseNotes, savedToItem } from '../web/src/lib/savedNotes.js';
import { matchesAllTerms, matchExcerpt, splitMatches } from '../web/src/lib/textMatch.js';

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

  it('filtra URLs de apuestas antes de aplicar el límite de noticias por medio (RedGol)', () => {
    const spamItems = Array.from({ length: 12 }, (_, i) => `
      <item>
        <title>Código promocional casa ${i + 1}</title>
        <link>https://redgol.cl/apuestas/codigo-promocional-${i + 1}</link>
        <description>Promo de apuestas.</description>
      </item>
    `).join('');
    const realItems = Array.from({ length: 3 }, (_, i) => `
      <item>
        <title>Partido real de Chile ${i + 1}</title>
        <link>https://redgol.cl/seleccion-chilena/partido-${i + 1}</link>
        <description>Crónica deportiva real.</description>
      </item>
    `).join('');
    const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>RedGol</title>${spamItems}${realItems}</channel></rss>`;
    const items = parseFeedXml(
      xml,
      { id: 'redgol', name: 'RedGol', url: 'https://redgol.cl/rss/feed.xml', section: 'entretenimiento', enabled: true },
      10,
    );
    assert.equal(items.length, 3);
    assert.ok(items.every((it) => !it.url.includes('/apuestas/')));
    assert.equal(items[0].title, 'Partido real de Chile 1');
  });
});

describe('Market quote daily delta', () => {
  it('calcula la variación contra la sesión anterior, aunque Yahoo aún no tenga el cierre de hoy', () => {
    const closes = [
      { date: '2026-12-28', close: 95 },
      { date: '2026-12-29', close: 100 },
    ];
    const expected = { previousClose: 100, change: 5, changePercent: 5 };
    assert.deepEqual(computeDailyChange(105, '2026-12-30', closes), expected);
    assert.deepEqual(computeDailyChange(105, '2026-12-30', [...closes, { date: '2026-12-30', close: 105 }]), expected);
  });

  it('no inventa variación diaria sin historial o con un cierre anterior muy antiguo', () => {
    const unknown = { previousClose: null, change: null, changePercent: null };
    assert.deepEqual(computeDailyChange(11315.26, '2026-08-31', []), unknown);
    assert.deepEqual(computeDailyChange(1553, '2026-12-30', [{ date: '2026-12-17', close: 1705 }]), unknown);
  });

  it('obtiene los cierres de Santiago desde barras por hora (Cencosud, 30-12-2026: +0,78%)', () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const closes = toDailyCloses(
      [at('2026-12-28T18:30:00Z'), at('2026-12-29T12:30:00Z'), at('2026-12-29T18:30:00Z'), at('2026-12-29T19:30:00Z'), at('2026-12-30T15:30:00Z')],
      [1530, 1535, 1541, null, 1553],
      'America/Santiago',
    );
    assert.deepEqual(closes, [
      { date: '2026-12-28', close: 1530 },
      { date: '2026-12-29', close: 1541 },
      { date: '2026-12-30', close: 1553 },
    ]);
    assert.equal(computeDailyChange(1553, '2026-12-30', closes).changePercent, 0.78);
  });

  it('marca como antiguo un precio de hace meses, pero no el de un feriado largo', () => {
    const now = Date.parse('2027-01-01T12:00:00Z');
    assert.equal(isStaleQuote(Date.parse('2026-08-31T20:00:29Z'), now), true);
    assert.equal(isStaleQuote(Date.parse('2026-12-30T16:02:00Z'), now), false);
    // Fiestas Patrias 2024: martes 17 a lunes 23 de septiembre.
    assert.equal(isStaleQuote(Date.parse('2024-09-17T16:00:00Z'), Date.parse('2024-09-23T12:30:00Z')), false);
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
      '<div><script>alert(1)</script><p onclick="bad()">Hola <a href="/nota">enlace</a><br onclick="x()"></p><img src="/foto.jpg" onerror="x()"/></div>',
      'https://ejemplo.cl/base/',
    );
    assert.ok(!html.includes('<script'));
    assert.ok(!html.includes('onclick'));
    assert.ok(html.includes('<br>'));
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

  it('completa la imagen de una noticia que llegó sin ella y no pisa una existente', () => {
    const db = new RadarDB(':memory:');
    try {
      const edition = db.createCollectedEdition([
        {
          canonicalUrl: 'https://ejemplo.cl/sin-imagen',
          url: 'https://ejemplo.cl/sin-imagen',
          title: 'Noticia sin imagen',
          rawSnippet: '',
          imageUrl: null,
          section: 'economia',
          mediaType: 'article',
          videoId: null,
          sources: [],
          ruleScore: 5,
          matchedInterests: [],
          matchedMuted: [],
        },
      ]);
      const { id } = edition.items[0];
      db.updateItemImage(id, 'https://ejemplo.cl/a.jpg');
      assert.equal(db.getItemById(id)?.imageUrl, 'https://ejemplo.cl/a.jpg');
      db.updateItemImage(id, 'https://ejemplo.cl/b.jpg');
      assert.equal(db.getItemById(id)?.imageUrl, 'https://ejemplo.cl/a.jpg');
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
  });

  it('calcula estado de Wall Street y Santiago (lunes 11:00 NY abierta vs sábado cerrada)', () => {
    // 2026-12-28T16:00:00Z = lunes 11:00 EST (NY) / lunes 13:00 CLST (Santiago)
    const mondayMs = Date.parse('2026-12-28T16:00:00Z');
    const openStatuses = computeExchangeStatuses(mondayMs);
    const nyOpen = openStatuses.find((e) => e.id === 'ny');
    const clOpen = openStatuses.find((e) => e.id === 'santiago');
    assert.equal(nyOpen?.state, 'open');
    assert.equal(nyOpen?.label, 'Abierta');
    assert.equal(clOpen?.state, 'open');
    assert.equal(clOpen?.label, 'Abierta');

    // 2026-12-26T16:00:00Z = sábado 11:00 EST (NY) / sábado 13:00 CLST (Santiago)
    const saturdayMs = Date.parse('2026-12-26T16:00:00Z');
    const closedStatuses = computeExchangeStatuses(saturdayMs);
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

      // Los signos no cuentan, solo letras y números
      const literal = db.searchAll('100%');
      assert.equal(literal.items.length, 1);
      assert.equal(db.searchAll('%_').items.length, 0);
    } finally {
      db.close();
    }
  });
});

describe('Descargas seguras', () => {
  type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;
  const allowLocalServer = { isBlockedAddress: (ip: string) => ip !== '127.0.0.1' && isPrivateIpAddress(ip) };

  /** DNS simulado: cada nombre responde las direcciones indicadas. */
  const fakeDns = (hosts: Record<string, string[]>) =>
    ((host: string, _options: unknown, callback: (err: Error | null, found: Array<{ address: string; family: number }>) => void) => {
      const found = (hosts[host] ?? []).map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
      callback(found.length > 0 ? null : new Error('ENOTFOUND'), found);
    }) as unknown as SafeFetchOptions['lookup'];

  async function withSite(handler: Handler, run: (port: number, hits: () => number) => Promise<void>): Promise<void> {
    let hits = 0;
    const server = http.createServer((req, res) => {
      hits += 1;
      handler(req, res);
    });
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      await run((server.address() as AddressInfo).port, () => hits);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }

  const feed = (url: string): FeedConfig => ({ id: 'x', name: 'X', url, section: 'actualidad', enabled: true });

  it('no toma el logo de Google News como foto de la noticia', () => {
    const page = '<html><head><meta property="og:image" content="/foto.jpg"></head><body></body></html>';
    assert.equal(extractArticle(page, 'https://news.google.com/rss/articles/x').imageUrl, null);
    assert.equal(extractArticle(page, 'https://medio.cl/nota').imageUrl, 'https://medio.cl/foto.jpg');
  });

  it('un corte de red no se confunde con un medio que bloquea la lectura', async () => {
    const noDns = { lookup: fakeDns({}) };
    await assert.rejects(fetchCleanArticle('https://medio.example/nota', noDns), ArticleUnreachableError);
  });

  it('reconoce redes reservadas e IPv4 privadas escondidas en IPv6', () => {
    for (const ip of [
      '198.18.0.1', '198.19.255.255', '192.0.0.8', '224.0.0.1', '240.0.0.1', '255.255.255.255',
      '::127.0.0.1', '::7f00:1', '0:0:0:0:0:0:0:1', '64:ff9b::127.0.0.1', '64:ff9b::a00:1',
      '2002:7f00:1::', '2002:c0a8:10a::1', 'ff02::1', 'ffff::1', 'no-es-una-ip', '',
    ]) {
      assert.equal(isPrivateIpAddress(ip), true, ip);
    }
    for (const ip of ['198.17.0.1', '198.20.0.1', '192.0.1.1', '223.255.255.1', '64:ff9b::808:808', '2002:808:808::1', '2800:3f0::1']) {
      assert.equal(isPrivateIpAddress(ip), false, ip);
    }
    for (const url of ['http://2130706433/', 'http://0x7f.1/', 'http://[::127.0.0.1]/', 'http://app.localhost/', 'http://localhost./']) {
      assert.equal(isSafePublicUrl(url), false, url);
    }
  });

  it('no se conecta si el dominio apunta a este computador o a la red local', async () => {
    await withSite(
      (_req, res) => res.end('secreto'),
      async (port, hits) => {
        const lookup = fakeDns({
          'trampa.example': ['127.0.0.1'],
          'mixta.example': ['93.184.216.34', '127.0.0.1'],
          'mapeada.example': ['::ffff:127.0.0.1'],
        });
        for (const host of ['trampa.example', 'mixta.example', 'mapeada.example', '127.0.0.1', '[::1]', 'localhost']) {
          const url = `http://${host}:${port}/`;
          await assert.rejects(safeFetch(url, { lookup }), { reason: 'unsafe-address' }, url);
          assert.equal((await collectSingleFeed(feed(url), 10, { lookup })).status.ok, false);
          const article = await fetchCleanArticle(url, { lookup });
          assert.equal(article.blocked, true);
          assert.match(article.blockedReason ?? '', /no es accesible/);
        }
        assert.equal(hits(), 0);
      },
    );
  });

  it('revisa también cada redirección', async () => {
    const targets: Record<string, string> = {
      '/ip': 'http://10.0.0.1/',
      '/nombre': 'http://interno.example/',
      '/archivo': 'file:///etc/passwd',
      '/bucle': '/bucle',
      '/ok': '/final',
    };
    await withSite(
      (req, res) => {
        const location = targets[req.url ?? ''];
        if (location) res.writeHead(302, { Location: location }).end();
        else res.end('llegaste');
      },
      async (port) => {
        const options = { ...allowLocalServer, lookup: fakeDns({ 'interno.example': ['10.0.0.9'] }) };
        const get = (target: string) => safeFetch(`http://127.0.0.1:${port}${target}`, options);
        await assert.rejects(get('/ip'), { reason: 'unsafe-redirect' });
        await assert.rejects(get('/nombre'), { reason: 'unsafe-address' });
        await assert.rejects(get('/archivo'), { reason: 'unsafe-redirect' });
        await assert.rejects(get('/bucle'), { reason: 'too-many-redirects' });
        const final = await get('/ok');
        assert.equal(final.text, 'llegaste');
        assert.equal(final.url, `http://127.0.0.1:${port}/final`);
      },
    );
  });

  it('lee páginas comprimidas y corta cerca de 3 MB ya descomprimidos', async () => {
    const small = '<p>Señal ñandú</p>';
    const pages: Record<string, [string, Buffer]> = {
      '/gzip': ['gzip', zlib.gzipSync(small)],
      '/br': ['br', zlib.brotliCompressSync(small)],
      '/deflate': ['deflate', zlib.deflateSync(small)],
      '/deflate-raw': ['deflate', zlib.deflateRawSync(small)],
      '/bomba': ['gzip', zlib.gzipSync('a'.repeat(30_000_000))],
      '/rara': ['otra', Buffer.from(small)],
    };
    await withSite(
      (req, res) => {
        const [encoding, body] = pages[req.url ?? ''];
        res.writeHead(200, { 'Content-Encoding': encoding }).end(body);
      },
      async (port) => {
        const get = (target: string) => safeFetch(`http://127.0.0.1:${port}${target}`, allowLocalServer);
        for (const target of ['/gzip', '/br', '/deflate', '/deflate-raw']) {
          const page = await get(target);
          assert.equal(page.text, small, target);
          assert.equal(page.truncated, false);
        }
        const bomb = await get('/bomba');
        assert.equal(bomb.text.length, 3_000_000);
        assert.equal(bomb.truncated, true);
        await assert.rejects(get('/rara'), { reason: 'bad-response' });
      },
    );
  });

  it('abandona un sitio que no termina de responder', async () => {
    await withSite(
      (_req, res) => {
        res.write('empiezo y no termino');
      },
      async (port) => {
        const options = { ...allowLocalServer, timeoutMs: 150 };
        await assert.rejects(safeFetch(`http://127.0.0.1:${port}/`, options), { reason: 'timeout' });
      },
    );
  });

  it('aprovecha las noticias completas de una fuente demasiado grande', async () => {
    const entry = (n: number, text: string) =>
      `<item><title>Noticia ${n}</title><link>https://ejemplo.cl/${n}</link><description><![CDATA[${text}]]></description></item>`;
    const xml = `<rss><channel>${entry(1, 'Hola')}${entry(2, 'Chao')}${entry(3, '<'.repeat(4_000_000))}</channel></rss>`;
    await withSite(
      (_req, res) => res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(zlib.gzipSync(xml)),
      async (port) => {
        const { items } = await collectSingleFeed(feed(`http://127.0.0.1:${port}/`), 10, allowLocalServer);
        assert.deepEqual(items.map((i) => [i.title, i.snippet]), [['Noticia 1', 'Hola'], ['Noticia 2', 'Chao']]);
      },
    );
  });

  it('una página pesada no detiene el servidor mientras se procesa', async () => {
    const page = (body: string) => `<html><head><title>Nota</title></head><body><article>${body}</article></body></html>`;
    const text = '<p>La economía chilena creció más de lo esperado, según el informe publicado hoy.</p>';
    await withSite(
      (req, res) => res.end(req.url === '/pesada' ? page('<li><a href="/x">Enlace de menú</a></li>'.repeat(6_000)) : page(text.repeat(20))),
      async (port) => {
        const get = (target: string) => fetchCleanArticle(`http://127.0.0.1:${port}${target}`, allowLocalServer);
        let ticks = 0;
        const clock = setInterval(() => (ticks += 1), 10);
        const [heavy, normal] = await Promise.all([get('/pesada'), get('/normal')]);
        clearInterval(clock);
        assert.ok(ticks > 10, `el reloj del servidor avanzó ${ticks} veces`);
        assert.equal(heavy.title, 'Nota');
        assert.equal(normal.blocked, false);
        assert.ok(normal.wordCount > 200);
      },
    );
  });

  it('reintenta los artículos bloqueados después de una hora y nunca pierde una copia buena', () => {
    const db = new RadarDB(':memory:');
    try {
      const now = Date.now();
      const article = (title: string, blocked: boolean, minutesAgo: number): CleanArticle => ({
        canonicalUrl: 'https://ejemplo.cl/nota',
        title,
        byline: null,
        siteName: null,
        imageUrl: null,
        contentHtml: blocked ? '' : '<p>Texto</p>',
        wordCount: blocked ? 0 : 100,
        readingMinutes: 1,
        blocked,
        blockedReason: blocked ? 'No abrió' : null,
        fetchedAt: new Date(now - minutesAgo * 60_000).toISOString(),
      });
      const cached = () => db.getCachedArticle('https://ejemplo.cl/nota', now);

      db.saveCachedArticle(article('Falló hace poco', true, 59));
      assert.equal(cached()?.title, 'Falló hace poco');
      db.saveCachedArticle(article('Falló hace rato', true, 61));
      assert.equal(cached(), null);

      db.saveCachedArticle(article('Copia buena', false, 60 * 24 * 30));
      assert.equal(cached()?.title, 'Copia buena');
      assert.equal(db.saveCachedArticle(article('Falló al actualizar', true, 0)).title, 'Copia buena');
      assert.equal(cached()?.blocked, false);
      assert.equal(db.saveCachedArticle(article('Copia nueva', false, 0)).title, 'Copia nueva');
    } finally {
      db.close();
    }
  });
});

describe('Búsqueda sin tildes y por palabras', () => {
  const candidate = (slug: string, title: string, extra: Partial<MergedCandidate> = {}): MergedCandidate => ({
    canonicalUrl: `https://ejemplo.cl/${slug}`,
    url: `https://ejemplo.cl/${slug}`,
    title,
    rawSnippet: '',
    imageUrl: null,
    section: 'economia',
    mediaType: 'article',
    videoId: null,
    sources: [],
    ruleScore: 5,
    matchedInterests: [],
    matchedMuted: [],
    ...extra,
  });
  const titles = (db: RadarDB, query: string) => db.searchAll(query).items.map((i) => i.titleEs ?? i.title);

  it('ignora tildes, mayúsculas y el orden de las palabras, y acepta palabras a medio escribir', () => {
    const db = new RadarDB(':memory:');
    try {
      db.createCollectedEdition([
        candidate('ipc', 'La inflación en Chile sube', { matchedInterests: ['economía'] }),
        candidate('sp', 'El S&P 500 cierra en rojo'),
        candidate('cameron', 'James Cameron y los 500 millones que sí pudo gastar'),
      ]);
      const ipc = ['La inflación en Chile sube'];
      for (const query of ['inflacion', 'INFLACIÓN', 'inflacio\u0301n', 'chile inflación', 'infla', 'economia chile']) {
        assert.deepEqual(titles(db, query), ipc, query);
      }
      assert.deepEqual(titles(db, 's&p 500'), ['El S&P 500 cierra en rojo']);
      assert.deepEqual(titles(db, 'inflación Perú'), []);
      for (const query of ['¿?', '""', '" OR "', "'; --", 'NEAR(', 'title:chile', '-chile*']) {
        assert.doesNotThrow(() => db.searchAll(query), query);
      }
      assert.deepEqual(db.searchAll('¿?'), { query: '¿?', items: [], saved: [] });
    } finally {
      db.close();
    }
  });

  it('pone primero las coincidencias en el título y luego lo más reciente, sin repetir noticias', () => {
    const db = new RadarDB(':memory:');
    try {
      const old = db.createCollectedEdition([candidate('a', 'Litio: la apuesta antigua'), candidate('b', 'Otra de litio')]);
      db.db.prepare("UPDATE editions SET created_at = '2026-01-01T00:00:00Z' WHERE id = ?").run(old.id);
      db.createCollectedEdition([
        candidate('c', 'Minería en el norte', { rawSnippet: 'Crece la producción de litio.', ruleScore: 9 }),
        candidate('b', 'Otra de litio'),
      ]);
      assert.deepEqual(titles(db, 'litio'), ['Otra de litio', 'Litio: la apuesta antigua', 'Minería en el norte']);
    } finally {
      db.close();
    }
  });

  it('mantiene el índice al curar una edición, editar notas y borrar', () => {
    const db = new RadarDB(':memory:');
    try {
      const edition = db.createCollectedEdition([candidate('fed', 'Fed holds rates steady')]);
      db.applyCuratedEdition({
        editionId: edition.id,
        title: 'Edición curada',
        summary_intro: '',
        briefing_bullets: [],
        items: [
          {
            canonicalUrl: 'https://ejemplo.cl/fed',
            title_es: 'La Reserva Federal mantiene las tasas',
            summary_simple_es: 'El crédito seguirá igual de caro.',
            why_it_matters_es: '',
            ai_score: 8,
          },
        ],
      });
      assert.equal(db.searchAll('credito reserva').items.length, 1);

      const saved = db.addSaved({ title: 'Guía de pensiones', url: 'https://ejemplo.cl/guia', notes: 'Leer el jueves' });
      assert.equal(db.searchAll('guia jueves').saved.length, 1);
      db.updateSaved(saved.id, { notes: 'Comentar en la reunión' });
      assert.equal(db.searchAll('jueves').saved.length, 0);
      assert.equal(db.searchAll('reunion').saved.length, 1);
      db.deleteSaved(saved.id);
      assert.equal(db.searchAll('pensiones').saved.length, 0);

      // Borrar la edición borra sus noticias en cascada, y también su rastro en el índice.
      db.db.prepare('DELETE FROM editions WHERE id = ?').run(edition.id);
      const left = db.db.prepare("SELECT COUNT(*) AS n FROM items_fts WHERE items_fts MATCH 'reserva'").get();
      assert.equal(Number(left?.n), 0);
    } finally {
      db.close();
    }
  });

  it('indexa una base que ya existía y repara el índice si dejó de calzar', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-indice-'));
    const file = path.join(dir, 'radar.db');
    try {
      let db = new RadarDB(file);
      db.createCollectedEdition([candidate('uno', 'Elección en Ñuñoa'), candidate('dos', 'Sequía en Coquimbo')]);
      db.addSaved({ title: 'Cómo ahorrar energía', url: 'https://ejemplo.cl/energia' });
      // Así eran las bases antes del índice.
      for (const table of ['items_fts', 'saved_articles_fts']) {
        for (const event of ['insert', 'delete', 'update']) db.db.exec(`DROP TRIGGER ${table}_${event}`);
        db.db.exec(`DROP TABLE ${table}`);
      }
      db.close();

      db = new RadarDB(file);
      assert.deepEqual(titles(db, 'eleccion nunoa'), ['Elección en Ñuñoa']);
      assert.equal(db.searchAll('energia').saved.length, 1);
      db.db.exec('UPDATE items SET rowid = rowid + 100');
      db.close();

      db = new RadarDB(file);
      assert.deepEqual(titles(db, 'sequia'), ['Sequía en Coquimbo']);
      db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Agrupación de noticias del mismo hecho', () => {
  const now = Date.now();
  let serial = 0;
  const note = (title: string, outlet: string, extra: Partial<RawCollectedItem> = {}): RawCollectedItem => {
    serial += 1;
    const url = extra.url ?? `https://${outlet.toLowerCase().replace(/\W/g, '')}.cl/nota-${serial}`;
    return {
      url,
      title,
      snippet: '',
      imageUrl: null,
      section: 'economia',
      mediaType: 'article',
      videoId: null,
      publishedAt: new Date(now - serial * 60_000).toISOString(),
      source: { feedId: outlet, label: outlet, url, section: 'economia' },
      ...extra,
    };
  };
  const group = (...items: RawCollectedItem[]) => deduplicateAndScore(items, DEFAULT_PROFILE, now);

  it('une el mismo hecho contado por medios distintos', () => {
    const pairs = [
      [
        'Trump golpea el corazón exportador de Chile: impuso arancel del 15% al cobre refinado desde este 1 de enero',
        'Trump anuncia arancel del 15 % a las importaciones de cobre',
      ],
      [
        'Los Bronces: diputados indagarán episodio de contaminación del Mapocho durante gobierno de Boric',
        'Diputados investigarán la contaminación del Mapocho vinculada a Los Bronces durante el gobierno de Boric',
      ],
      [
        'Tras pago de caución de $ 20 millones: Martín de los Santos abandona Santiago 1 y vuelve a arresto domiciliario total',
        'Martín de los Santos sale nuevamente de Santiago 1 tras pagar caución de $20 millones y queda con arresto domiciliario total',
      ],
      [
        'Codelco y SQM firman acuerdo para explotar litio en el salar de Atacama',
        'SQM y Codelco cierran acuerdo para explotar el litio del salar de Atacama',
      ],
    ];
    for (const [a, b] of pairs) {
      const merged = group(note(a, 'Medio Uno'), note(b, 'Medio Dos'));
      assert.equal(merged.length, 1, `${a} / ${b}`);
      assert.deepEqual(merged[0].sources.map((s) => s.articleTitle), [a, b]);
    }
  });

  it('no une noticias parecidas que cuentan hechos distintos', () => {
    const pairs = [
      // Mismo tema, otro hecho
      [
        'Anglo American anuncia fondo de US$100 millones tras derrame de Los Bronces',
        'Anglo American suma a René Aguilar para abordar los impactos ambientales de los derrames de Los Bronces',
      ],
      ['Trump anuncia arancel del 15 % a las importaciones de cobre', 'Chile responde a nuevo arancel de Trump al cobre'],
      [
        'Banco Central sube la tasa de interés a 4,75%',
        'Dólar se desploma tras la sorpresiva alza de la tasa de interés del Banco Central',
      ],
      // Otra empresa o institución
      [
        'Nvidia supera expectativas de ganancias gracias a la demanda de centros de datos',
        'Micron supera expectativas de ganancias gracias a la demanda de centros de datos',
      ],
      ['Banco Central mantiene la tasa de interés en enero', 'Banco Central Europeo mantiene la tasa de interés en enero'],
      // Dirección opuesta
      ['Banco Central sube la tasa de interés y sorprende al mercado', 'Banco Central mantiene la tasa de interés y sorprende al mercado'],
      ['Producción industrial sube en noviembre según el INE', 'Producción industrial cae en noviembre según el INE'],
      // Porcentajes que no calzan
      [
        'Inflación de diciembre sube 0,3% y supera expectativas del consenso',
        'Inflación de diciembre sube 0,6% y supera expectativas del consenso',
      ],
    ];
    for (const [a, b] of pairs) {
      assert.equal(group(note(a, 'Medio Uno'), note(b, 'Medio Dos')).length, 2, `${a} / ${b}`);
    }
  });

  it('dentro de un mismo medio solo une la misma nota vuelta a publicar', () => {
    const ark = [
      'ARK de Cathie Wood vende acciones de Amazon y compra Bullish y Coinbase',
      'ARK de Cathie Wood vende acciones de Tesla en plena desinversión',
    ];
    assert.equal(group(...ark.map((t) => note(t, 'Investing'))).length, 2);
    // Distinto nombre de fuente, pero el mismo sitio
    assert.equal(
      group(
        note(ark[0], 'Investing Bolsa', { url: 'https://es.investing.com/1' }),
        note(ark[1], 'Investing Ganancias', { url: 'https://es.investing.com/2' }),
      ).length,
      2,
    );
    assert.equal(
      group(
        note('Precio del dólar hoy en Chile: a cuánto cerró este 31 de diciembre', 'Medio Uno'),
        note('Precio del dólar hoy en Chile: a cuánto cerró este 30 de diciembre', 'Medio Uno'),
      ).length,
      2,
    );
    assert.equal(
      group(
        note('Kast expulsó en 2026 a 2.306 extranjeros, el 0,77% de los 300 mil que prometió', 'Cooperativa'),
        note('Kast expulsó este 2026 a 2.306 extranjeros, el 0,77% de los 300 mil que prometió', 'Cooperativa'),
      ).length,
      1,
    );
  });

  it('elige el grupo más parecido, no el primero, y reconoce el enlace de una nota ya unida', () => {
    const first = 'Corte revoca arresto domiciliario de Martín de los Santos por agresión a conserje';
    const second = 'Corte revoca arresto domiciliario de Martín de los Santos y ordena su regreso a prisión preventiva';
    const third = 'Corte de Apelaciones revoca arresto domiciliario de Martín de los Santos y ordena regreso a prisión preventiva';
    const repeated = { url: 'https://tercero.cl/misma-nota' };
    // El mismo medio publicó las dos primeras, así que quedan separadas.
    const merged = group(
      note(first, 'Medio Uno'),
      note(second, 'Medio Uno'),
      note(third, 'Medio Dos', repeated),
      note('Titular cambiado más tarde', 'Medio Dos', repeated),
    );
    assert.equal(merged.length, 2);
    assert.deepEqual(merged.find((m) => m.sources.length === 2)?.sources.map((s) => s.articleTitle), [second, third]);
  });
});

describe('Feriados y horarios de bolsa', () => {
  const closedWeekdays = (exchange: 'ny' | 'santiago', year: number): string[] => {
    const out: string[] = [];
    for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      if (d.getUTCDay() % 6 !== 0 && !getTradingSession(exchange, key)) out.push(key.slice(5));
    }
    return out;
  };

  it('coincide con los días en que el NYSE no operó (2022-2026) y su calendario oficial 2027', () => {
    const expected: Record<number, string> = {
      2022: '01-17 02-21 04-15 05-30 06-20 07-04 09-05 11-24 12-26',
      2023: '01-02 01-16 02-20 04-07 05-29 06-19 07-04 09-04 11-23 12-25',
      2024: '01-01 01-15 02-19 03-29 05-27 06-19 07-04 09-02 11-28 12-25',
      2025: '01-01 01-20 02-17 04-18 05-26 06-19 07-04 09-01 11-27 12-25',
      2026: '01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25',
      2027: '01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24',
    };
    for (const [year, days] of Object.entries(expected)) {
      assert.equal(closedWeekdays('ny', Number(year)).join(' '), days, `NYSE ${year}`);
    }
  });

  it('coincide con los días en que la Bolsa de Santiago no operó (2023-2026)', () => {
    const expected: Record<number, string> = {
      2023: '01-02 04-07 05-01 06-21 06-26 08-15 09-18 09-19 10-09 10-27 11-01 12-08 12-25',
      2024: '01-01 03-29 05-01 05-21 06-20 07-16 08-15 09-18 09-19 09-20 10-31 11-01 12-25 12-31',
      2025: '01-01 04-18 05-01 05-21 06-20 07-16 08-15 09-18 09-19 10-31 12-08 12-25 12-31',
      2026: '01-01 04-03 05-01 05-21 06-29 07-16 09-18 10-12 12-08 12-25 12-31',
    };
    for (const [year, days] of Object.entries(expected)) {
      assert.equal(closedWeekdays('santiago', Number(year)).join(' '), days, `Santiago ${year}`);
    }
  });

  it('muestra ambas bolsas cerradas el 1 de enero en horario de oficina', () => {
    const statuses = computeExchangeStatuses(Date.parse('2027-01-01T16:00:00Z'));
    assert.deepEqual(statuses.map((s) => [s.state, s.localHours]), [
      ['closed', 'Hoy no opera'],
      ['closed', 'Hoy no opera'],
    ]);
  });

  it('cierra Santiago a las 16:00 también en verano y respeta los cierres anticipados', () => {
    const stateAt = (iso: string, id: 'ny' | 'santiago') =>
      computeExchangeStatuses(Date.parse(iso)).find((s) => s.id === id);
    assert.equal(stateAt('2027-01-04T18:59:00Z', 'santiago')?.state, 'open'); // 15:59
    assert.equal(stateAt('2027-01-04T19:30:00Z', 'santiago')?.state, 'closed'); // 16:30
    const halfDay = stateAt('2026-12-30T16:30:00Z', 'santiago'); // 13:30 del último día bursátil
    assert.equal(halfDay?.state, 'closed');
    assert.equal(halfDay?.localHours, '09:30–13:00 CL (cierre anticipado)');
    assert.equal(stateAt('2026-11-27T19:00:00Z', 'ny')?.state, 'post'); // 14:00 tras Acción de Gracias
  });
});

describe('Acceso a la API en la red local', () => {
  const KEY = 'ABCD-EFGH';
  type Result = { status: number; headers: http.IncomingHttpHeaders; body: string };

  async function withServer(
    trusted: boolean,
    run: (send: (method: string, url: string, headers?: Record<string, string>) => Promise<Result>, port: number) => Promise<void>,
  ): Promise<void> {
    const app = express();
    app.use(createAccessGuard(KEY, () => trusted));
    app.use((_req, res) => {
      res.json({ ok: true });
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await run(
        (method, url, headers = {}) =>
          new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port, method, path: url, headers, agent: false }, (res) => {
              let body = '';
              res.on('data', (chunk) => (body += chunk));
              res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
            });
            req.on('error', reject);
            req.end();
          }),
        port,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  it('deja entrar a este computador sin clave, pero no a otros sitios web', async () => {
    await withServer(true, async (send, port) => {
      const read = await send('GET', '/api/saved');
      assert.equal(read.status, 200);
      assert.equal(read.headers['access-control-allow-origin'], undefined);

      const evil = { Origin: 'https://sitio-malicioso.example' };
      assert.equal((await send('DELETE', '/api/saved/1', evil)).status, 403);
      assert.equal((await send('POST', '/api/collect', evil)).status, 403);
      assert.equal((await send('POST', '/api/collect', { Origin: 'null' })).status, 403);
      assert.equal((await send('POST', '/api/collect', { Origin: 'http://localhost:9999' })).status, 403);
      assert.equal((await send('GET', '/api/profile', { Host: 'atacante.example' })).status, 403);

      assert.equal((await send('POST', '/api/collect', { Origin: `http://127.0.0.1:${port}` })).status, 200);
      assert.equal((await send('POST', '/api/collect', { Origin: 'http://localhost:5173' })).status, 200);
      assert.equal((await send('POST', '/api/collect')).status, 200);
    });
  });

  it('pide clave a otros aparatos y los recuerda después del QR', async () => {
    await withServer(false, async (send) => {
      const api = await send('GET', '/api/saved');
      assert.equal(api.status, 401);
      assert.ok(JSON.parse(api.body).error);
      const page = await send('GET', '/');
      assert.equal(page.status, 401);
      assert.match(page.body, /name="clave"/);
      assert.equal((await send('GET', '/manifest.webmanifest')).status, 200);
      assert.equal((await send('GET', '/api/saved', { Cookie: 'radar_acceso=falsa' })).status, 401);

      const login = await send('GET', '/?clave=abcdefgh'); // sin guion y en minúsculas
      assert.equal(login.status, 303);
      assert.equal(login.headers.location, '/');
      const cookie = login.headers['set-cookie']?.[0] ?? '';
      assert.match(cookie, /HttpOnly/);
      assert.ok(!cookie.includes('ABCD'));
      assert.equal((await send('GET', '/api/saved', { Cookie: cookie.split(';')[0] })).status, 200);
    });
  });

  it('frena los intentos repetidos de adivinar la clave', async () => {
    await withServer(false, async (send) => {
      for (let i = 0; i < 10; i += 1) assert.equal((await send('GET', '/?clave=MALA')).status, 401);
      assert.equal((await send('GET', `/?clave=${KEY}`)).status, 429);
    });
  });

  it('crea la clave una sola vez y la guarda solo para el usuario', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-clave-'));
    try {
      const file = path.join(dir, 'access-key.txt');
      const key = loadOrCreateAccessKey(file);
      assert.match(key, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      assert.equal(loadOrCreateAccessKey(file), key);
      if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Bolsa: fuente de datos, último precio bueno e historia', () => {
  type FakeChart = { meta: Record<string, unknown>; timestamp?: number[]; close?: Array<number | null> };

  /** Reemplaza a Yahoo mientras dura la prueba: recibe el símbolo y los parámetros pedidos. */
  const withYahoo = async (
    answer: (symbol: string, params: URLSearchParams) => FakeChart | number,
    run: () => Promise<void>,
  ): Promise<void> => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const result = answer(decodeURIComponent(url.pathname.split('/').at(-1) ?? ''), url.searchParams);
      if (typeof result === 'number') return new Response('{}', { status: result });
      const { meta, timestamp, close } = result;
      return Response.json({ chart: { result: [{ meta, timestamp, indicators: { quote: [{ close }] } }] } });
    }) as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const seconds = (ms: number) => Math.floor(ms / 1000);
  const DAY = 86_400_000;

  it('compara el cobre con el cierre del mismo contrato y no con el del que vence antes', async () => {
    assert.equal(futuresContractSymbol('HG=F', 'Copper Mar 27', 'CMX'), 'HGH27.CMX');
    assert.equal(futuresContractSymbol('ZC=F', 'Corn Futures,Mar-2027', 'CBT'), 'ZCH27.CBT');
    assert.equal(futuresContractSymbol('BZ=F', 'Brent Crude Oil Last Day Financ', 'NYM'), null);
    assert.equal(futuresContractSymbol('AAPL', 'Apple Mar 27', 'CMX'), null);

    const now = Date.now();
    const meta = { shortName: 'Copper Mar 27', exchangeName: 'CMX', regularMarketPrice: 6.026, regularMarketTime: seconds(now) };
    await withYahoo(
      (symbol) => ({
        meta,
        timestamp: [seconds(now - DAY), seconds(now)],
        close: symbol === 'HGH27.CMX' ? [5.4795, 6.031] : [5.4325, 5.9815],
      }),
      async () => {
        const { quotes } = await fetchMarketQuotes([{ symbol: 'HG=F', label: 'Cobre', group: 'indices' }], true);
        assert.equal(quotes[0].changePercent, 9.97);
      },
    );
  });

  it('cuenta lo transado en futuros desde las 18:00 de Nueva York como parte del día siguiente', () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const timestamps = [at('2026-12-30T21:00:00Z'), at('2026-12-31T04:00:00Z'), at('2026-12-31T21:00:00Z')];
    assert.deepEqual(toDailyCloses(timestamps, [5.51, 6.465, 6.026], 'America/New_York', 6 * 3_600_000), [
      { date: '2026-12-30', close: 5.51 },
      { date: '2026-12-31', close: 6.026 },
    ]);
  });

  it('pide el IPSA a su símbolo vigente sin cambiar el que está en la lista', async () => {
    const asked: string[] = [];
    await withYahoo(
      (symbol) => {
        asked.push(symbol);
        return { meta: { regularMarketPrice: 10596.39, regularMarketTime: seconds(Date.now()) } };
      },
      async () => {
        const { quotes } = await fetchMarketQuotes([{ symbol: 'SPIPSA.SN', label: 'IPSA', group: 'indices' }], true);
        assert.deepEqual(asked, ['MXIPSAGC.SN']);
        assert.equal(quotes[0].symbol, 'SPIPSA.SN');
        assert.equal(quotes[0].stale, false);
      },
    );
  });

  it('conserva el último precio bueno con su hora cuando Yahoo falla', async () => {
    const list = [
      { symbol: 'PRUEBA', label: 'Prueba', group: 'ny' as const },
      { symbol: 'NUNCA', label: 'Nunca', group: 'ny' as const },
    ];
    const now = Date.now();
    let fails = false;
    await withYahoo(
      (symbol) =>
        fails || symbol === 'NUNCA'
          ? 404
          : {
              meta: { regularMarketPrice: 102, regularMarketTime: seconds(now) },
              timestamp: [seconds(now - DAY), seconds(now)],
              close: [100, 102],
            },
      async () => {
        const before = (await fetchMarketQuotes(list, true)).quotes;
        assert.equal(before[0].price, 102);
        assert.equal(before[0].keptFrom, undefined);

        fails = true;
        const [kept, never] = (await fetchMarketQuotes(list, true)).quotes;
        assert.equal(kept.price, 102);
        assert.equal(kept.changePercent, 2);
        assert.equal(kept.ok, true);
        assert.ok(Math.abs(Date.parse(kept.keptFrom ?? '') - now) < 5000);
        // Sin un precio anterior no se inventa nada.
        assert.equal(never.ok, false);
        assert.equal(never.price, null);

        fails = false;
        assert.equal((await fetchMarketQuotes(list, true)).quotes[0].keptFrom, undefined);
      },
    );
  });

  it('mide el período desde el último cierre anterior y avisa si faltan datos', () => {
    const bar = (date: string, price: number) => ({ at: date, date, price });
    const week = buildHistory([bar('2026-12-23', 90), bar('2026-12-24', 100), bar('2026-12-28', 103), bar('2026-12-30', 110)], '1w', '2027-01-01');
    assert.equal(week.from, '2026-12-25');
    assert.deepEqual(week.points.map((p) => p.at), ['2026-12-24', '2026-12-28', '2026-12-30']);
    assert.equal(week.changePercent, 10);
    assert.equal(week.note, null);

    // Serie que empieza tarde y termina antes: se dibuja lo que hay y se dice.
    const partial = buildHistory([bar('2026-07-20', 10805), bar('2026-08-31', 11315)], '1y', '2027-01-01');
    assert.equal(partial.points.length, 2);
    assert.match(partial.note ?? '', /desde el 20 de julio de 2026.*después del 31 de agosto de 2026/);

    // Un precio de hace meses no sirve como inicio de la última semana.
    const stale = buildHistory([bar('2026-08-28', 11300), bar('2026-08-31', 11315)], '1w', '2027-01-01');
    assert.deepEqual(stale.points, []);
    assert.equal(stale.changePercent, null);

    assert.equal(buildHistory([], '1m', '2027-03-31').from, '2027-02-28');
  });

  it('usa barras por hora para la historia de Santiago y sirve la copia en memoria', async () => {
    const intervals: Array<string | null> = [];
    const now = Date.now();
    await withYahoo(
      (_symbol, params) => {
        intervals.push(params.get('interval'));
        return {
          meta: { exchangeTimezoneName: 'America/Santiago' },
          timestamp: [seconds(now - 3 * DAY), seconds(now - 2 * DAY), seconds(now - DAY)],
          close: [1541, null, 1553],
        };
      },
      async () => {
        const first = await fetchMarketHistory('CENCOSUD.SN', '1m');
        assert.equal(first.points.length, 2);
        assert.equal(await fetchMarketHistory('CENCOSUD.SN', '1m'), first);
        await fetchMarketHistory('AAPL', '1m');
        assert.deepEqual(intervals, ['1h', '1d']);
      },
    );
  });

  it('distingue un código inexistente de una caída de Yahoo', async () => {
    await withYahoo(() => 404, async () => {
      await assert.rejects(lookupAndValidateTicker('zzzz'), /No encontramos "ZZZZ"/);
      await assert.rejects(lookupAndValidateTicker('$$'), /no parece un código/);
      await assert.rejects(lookupAndValidateTicker('  '), /Escribe el código/);
    });
    await withYahoo(() => 503, async () => {
      await assert.rejects(lookupAndValidateTicker('AMD'), /no responde en este momento/);
    });
  });

  it('dice cuándo vuelve a abrir cada bolsa', () => {
    assert.equal(nextTradingDay('ny', '2026-12-31'), '2027-01-04');
    assert.equal(nextTradingDay('santiago', '2026-12-30'), '2027-01-04');
    const opensOn = (iso: string) => computeExchangeStatuses(Date.parse(iso)).map((s) => s.opensOn);
    assert.deepEqual(opensOn('2027-01-01T16:00:00Z'), ['2027-01-04', '2027-01-04']);
    assert.deepEqual(opensOn('2027-01-04T11:00:00Z'), ['2027-01-04', '2027-01-04']); // antes de abrir
    assert.deepEqual(opensOn('2027-01-04T22:00:00Z'), ['2027-01-05', '2027-01-05']); // después del cierre
  });

  it('escribe precios y cambios en formato chileno', () => {
    assert.equal(formatPrice(1234.5, 'USD', 'NVDA'), 'US$1.234,50');
    assert.equal(formatPrice(48700, 'CLP', 'SQM-B.SN'), '$48.700');
    assert.equal(formatPrice(189.7, 'CLP', 'CHILE.SN'), '$189,7');
    assert.equal(formatPrice(7265.61, 'USD', '^GSPC'), '7.265,6');
    assert.equal(formatPrice(null, 'USD', 'NVDA'), '—');
    assert.deepEqual([9.97, -0.9, 0].map(formatPercent), ['+9,97%', '−0,90%', '0,00%']);
  });
});

describe('Portada', () => {
  const makeItem = (id: string, section: SectionId, extra: Partial<RadarItem> = {}): RadarItem => ({
    id,
    editionId: 'e1',
    section,
    canonicalUrl: `https://medio.cl/${id}`,
    url: `https://medio.cl/${id}`,
    title: `Noticia ${id}`,
    titleEs: null,
    imageUrl: null,
    sources: [{ feedId: 'f', label: 'Cooperativa', url: `https://medio.cl/${id}`, section }],
    rawSnippet: '',
    summarySimpleEs: null,
    whyItMattersEs: null,
    keyTakeawayEs: null,
    tags: [],
    ruleScore: 5,
    aiScore: null,
    finalScore: 5,
    isFeatured: false,
    isRead: false,
    mediaType: 'article',
    videoId: null,
    readingMinutes: 1,
    publishedAt: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    ...extra,
  });
  const ids = (items: RadarItem[]) => items.map((it) => it.id);

  it('arma la portada en el orden en que se ve, sin repetir la principal', () => {
    const items = [
      makeItem('e1', 'economia'),
      makeItem('a1', 'actualidad', { isFeatured: true }),
      makeItem('a2', 'actualidad'),
      makeItem('a3', 'actualidad'),
      makeItem('a4', 'actualidad'),
      makeItem('e2', 'economia'),
    ];
    const front = buildFrontPage(items, SECTION_ORDER, 2);
    assert.equal(front.hero?.id, 'a1');
    assert.deepEqual(ids(front.items), ['a1', 'a2', 'a3', 'e1', 'e2']);
    assert.equal(front.sections[0].total, 4);
  });

  it('leer no cambia qué noticias forman la portada, y ocultar no trae reemplazos', () => {
    const items = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => makeItem(id, 'actualidad'));
    const before = buildFrontPage(items, SECTION_ORDER, 3);
    const after = buildFrontPage(items.map((it) => ({ ...it, isRead: it.id !== 'a4' })), SECTION_ORDER, 3);
    assert.deepEqual(ids(after.items), ids(before.items));
    const visible = withoutHidden(before, new Set(['a1', 'a3']));
    assert.equal(visible.hero?.id, 'a2');
    assert.deepEqual(ids(visible.items), ['a2', 'a4']);
    assert.deepEqual(visible.sections.map((s) => ids(s.items)), [['a4']]);
    assert.equal(withoutHidden(before, new Set(ids(before.items))).hero, null);
  });

  it('sin destacada elegida, abre con foto si una de las mejores la trae', () => {
    const items = [makeItem('a', 'actualidad'), makeItem('b', 'bolsa', { imageUrl: 'https://medio.cl/b.jpg' })];
    assert.equal(buildFrontPage(items, SECTION_ORDER, 3).hero?.id, 'b');
    assert.equal(buildFrontPage([], SECTION_ORDER, 3).hero, null);
  });

  it('alterna secciones a todo el ancho con pares', () => {
    const sizes = (n: number) => arrangeSections(Array.from({ length: n }, (_, i) => i)).map((row) => row.length);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(sizes), [[1], [1, 1], [1, 2], [1, 2, 1], [1, 2, 2], [1, 2, 1, 2]]);
  });

  it('busca sin tildes y con las palabras en cualquier orden', () => {
    const item = makeItem('x', 'economia', { titleEs: 'La inflación en Chile baja en 2027' });
    assert.ok(matchesQuery(item, 'chile INFLACION'));
    assert.ok(matchesQuery(item, '  cooperativa   2027 '));
    assert.ok(matchesQuery(item, ''));
    assert.ok(!matchesQuery(item, 'inflacion peru'));
  });

  it('no repite el titular como resumen', () => {
    const title = 'IPSA sube 1,8%: cierre positivo';
    assert.equal(getSummary(makeItem('x', 'bolsa', { title, rawSnippet: 'IPSA sube 1,8%: cierre positivo  CNN Chile' })), null);
    assert.equal(getSummary(makeItem('x', 'bolsa', { title, rawSnippet: 'Otra cosa.' })), 'Otra cosa.');
  });

  it('dice de qué día es la edición, también al cambiar de año', () => {
    const today = describeEditionDay({ dateKey: '2027-01-01' }, '2027-01-01');
    assert.deepEqual(today, { daysAgo: 0, phrase: 'de hoy, viernes 1 de enero' });
    const yesterday = describeEditionDay({ dateKey: '2026-12-31' }, '2027-01-01');
    assert.deepEqual(yesterday, { daysAgo: 1, phrase: 'de ayer, jueves 31 de diciembre' });
    assert.equal(describeEditionDay({ dateKey: '2026-12-28' }, '2027-01-01').phrase, 'del lunes 28 de diciembre');
  });
});

describe('Lector: búsqueda destacada y notas', () => {
  const hits = (text: string, query: string) =>
    splitMatches(text, query)
      .filter((segment) => segment.hit)
      .map((segment) => segment.text);

  it('destaca sin importar tildes y sin perder letras del original', () => {
    const composed = 'La inflación de enero: INFLACIÓN récord';
    const decomposed = composed.normalize('NFD');
    assert.deepEqual(hits(composed, 'inflacion'), ['inflación', 'INFLACIÓN']);
    assert.deepEqual(hits(decomposed, 'inflación'), ['inflación', 'INFLACIÓN'].map((t) => t.normalize('NFD')));
    for (const text of [composed, decomposed]) {
      assert.equal(splitMatches(text, 'inflacion record').map((s) => s.text).join(''), text);
    }
    assert.deepEqual(hits('🚀 El avión despegó', 'avion'), ['avión']);
  });

  it('une coincidencias superpuestas y exige palabra completa en las muy cortas', () => {
    assert.deepEqual(hits('cobreloa', 'cobre breloa'), ['cobreloa']);
    assert.deepEqual(hits('La IA diaria de Santiago', 'ia'), ['IA']);
    assert.deepEqual(hits('Nada que ver', 'cobre'), []);
  });

  it('busca palabras en cualquier orden y recorta alrededor de la primera', () => {
    assert.equal(matchesAllTerms('Dólar en alza por el cobre', 'COBRE dolar'), true);
    assert.equal(matchesAllTerms('Dólar en alza', 'cobre dolar'), false);
    const excerpt = matchExcerpt(`${'palabra '.repeat(40)}inflación ${'después '.repeat(40)}`, 'inflacion') ?? '';
    assert.ok(excerpt.startsWith('…') && excerpt.endsWith('…') && excerpt.includes('inflación'));
    assert.ok(excerpt.length <= 175);
  });

  it('separa notas y frases, y las vuelve a unir igual', () => {
    const notes = 'Mi idea\n\n> "Primera frase"\n\n> "Segunda frase"';
    assert.deepEqual(parseNotes(notes), { text: 'Mi idea', quotes: ['Primera frase', 'Segunda frase'] });
    assert.equal(composeNotes(parseNotes(notes)), notes);
  });

  it('al guardar una nota no pisa lo escrito en otro dispositivo', () => {
    assert.equal(mergeNoteText('uno', 'uno', 'uno dos'), 'uno dos');
    assert.equal(mergeNoteText('uno', 'uno', ''), '');
    assert.equal(mergeNoteText('uno', 'celular', 'computador'), 'computador\n\ncelular');
  });

  it('descarta resúmenes vacíos de contenido y reconoce videos guardados', () => {
    assert.equal(tidySnippet('El IPSA sube hoy PwC', 'El IPSA sube hoy'), '');
    assert.equal(tidySnippet('La entrada Un año difícil se publicó primero en CIPER Chile .', 'Un año difícil'), '');
    assert.equal(tidySnippet('Bajada útil de la nota.', 'Titular'), 'Bajada útil de la nota.');
    const saved = { id: 's', itemId: null, section: 'ciencia' as const, title: 'T', imageUrl: null, summarySimpleEs: '', notes: '', status: 'por_leer' as const, createdAt: '', updatedAt: '' };
    assert.equal(savedToItem({ ...saved, url: 'https://www.youtube.com/watch?v=abc123' }).videoId, 'abc123');
    assert.equal(savedToItem({ ...saved, url: 'https://www.df.cl/nota' }).mediaType, 'article');
  });
});

describe('Publicación estática para Vercel', () => {
  it('exporta ediciones limpias sin filtrar isRead ni notas/guardadas', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-static-'));
    const db = new RadarDB(':memory:');
    try {
      const edition = db.createCollectedEdition([
        {
          canonicalUrl: 'https://ejemplo.cl/portada',
          url: 'https://ejemplo.cl/portada',
          title: 'Portada de prueba',
          rawSnippet: 'Resumen breve.',
          imageUrl: null,
          section: 'actualidad',
          mediaType: 'article',
          videoId: null,
          sources: [{ feedId: 'ej', label: 'Ejemplo CL', url: 'https://ejemplo.cl/portada', section: 'actualidad' }],
          ruleScore: 8,
          matchedInterests: [],
          matchedMuted: [],
        },
      ]);
      db.setItemRead(edition.items[0].id, true);
      db.addSaved({
        itemId: edition.items[0].id,
        section: 'actualidad',
        title: 'Nota privada',
        url: 'https://ejemplo.cl/portada',
        notes: 'Mi nota secreta',
      });
      db.saveCachedArticle({
        canonicalUrl: 'https://ejemplo.cl/portada',
        title: 'Portada de prueba',
        byline: 'Redacción',
        siteName: 'Ejemplo CL',
        imageUrl: null,
        contentHtml: '<p>Contenido completo limpio.</p>',
        wordCount: 120,
        readingMinutes: 1,
        blocked: false,
        blockedReason: null,
        fetchedAt: new Date().toISOString(),
      });

      const result = await exportStaticBundle(db, DEFAULT_PROFILE, tmpDir, {
        maxEditions: 3,
        maxPrebakeArticles: 10,
        fetchMissingArticles: false,
      });
      assert.equal(result.editions, 1);
      assert.equal(result.articles, 1);

      const exportedEdition = JSON.parse(
        fs.readFileSync(path.join(tmpDir, `edition-${edition.id}.json`), 'utf-8'),
      ) as { edition: { items: RadarItem[] } };
      assert.equal(exportedEdition.edition.items[0].isRead, false);

      const allFiles = fs.readdirSync(tmpDir);
      assert.ok(allFiles.includes('editions.json'));
      assert.ok(allFiles.includes('profile.json'));
      assert.ok(allFiles.includes('articles-index.json'));
      const dumped = JSON.stringify(allFiles.filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(tmpDir, f), 'utf-8')));
      assert.ok(!dumped.includes('Mi nota secreta'));
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('parseWatchlistParam acepta símbolos válidos, descarta inválidos y usa DEFAULT_WATCHLIST si está vacío', () => {
    assert.equal(parseWatchlistParam(null).length, DEFAULT_PROFILE.watchlist.length);
    assert.equal(parseWatchlistParam('not-json').length, DEFAULT_PROFILE.watchlist.length);
    const parsed = parseWatchlistParam(
      JSON.stringify([
        { symbol: 'amd', label: 'AMD', group: 'ny' },
        { symbol: 'SQM-B.SN', label: 'SQM-B', group: 'santiago' },
        { symbol: '../etc/passwd', label: 'Malo' },
        { symbol: 'AMD', label: 'Duplicado' },
      ]),
    );
    assert.deepEqual(
      parsed.map((w) => w.symbol),
      ['AMD', 'SQM-B.SN'],
    );
  });
});

describe('Calendario de ediciones', () => {
  it('agrupa ediciones por día priorizando la edición curada', () => {
    const groups = groupEditionsByDay([
      {
        id: '2027-01-01-2',
        dateKey: '2027-01-01',
        title: 'Titulares',
        mode: 'collected',
        summaryIntro: '',
        briefingBullets: [],
        createdAt: '2027-01-01T20:00:00.000Z',
        updatedAt: '2027-01-01T20:00:00.000Z',
      },
      {
        id: '2027-01-01-1',
        dateKey: '2027-01-01',
        title: 'Curada',
        mode: 'antigravity',
        summaryIntro: '',
        briefingBullets: [],
        createdAt: '2027-01-01T10:00:00.000Z',
        updatedAt: '2027-01-01T10:00:00.000Z',
      },
      {
        id: '2026-12-31-1',
        dateKey: '2026-12-31',
        title: 'Ayer',
        mode: 'antigravity',
        summaryIntro: '',
        briefingBullets: [],
        createdAt: '2026-12-31T21:00:00.000Z',
        updatedAt: '2026-12-31T21:00:00.000Z',
      },
    ]);
    assert.deepEqual(groups.map((g) => g.dateKey), ['2027-01-01', '2026-12-31']);
    assert.equal(groups[0].primary.id, '2027-01-01-1');
    assert.equal(groups[0].editions.length, 2);
  });

  it('formatea etiquetas cortas Hoy, Ayer y fecha corta al cambiar de año', () => {
    assert.equal(shortDayBadge('2027-01-01', '2027-01-01'), 'Hoy');
    assert.equal(shortDayBadge('2026-12-31', '2027-01-01'), 'Ayer');
    assert.match(shortDayBadge('2026-12-29', '2027-01-01'), /^29\s+dic$/i);
  });

  it('construye la grilla mensual empezando en lunes con enero 2027 completo', () => {
    const cells = buildMonthGrid(2027, 0);
    assert.equal(cells.length, 35);
    assert.equal(cells[0].dateKey, '2026-12-28');
    assert.equal(cells[4].dateKey, '2027-01-01');
    assert.equal(cells[4].inMonth, true);
    assert.equal(cells[34].dateKey, '2027-01-31');
    assert.equal(cells.filter((c) => c.inMonth).length, 31);
  });
});
