import { XMLParser } from 'fast-xml-parser';
import type { SectionId, UserProfile } from '../shared/types.js';
import { decodeHtmlEntities } from './collectors/rss.js';
import { DEFAULT_PROFILE, SECTION_ORDER } from './profile.js';

const opmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  processEntities: false,
  trimValues: true,
});

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeSectionText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function mapGroupToSection(groupName: string): SectionId {
  const norm = normalizeSectionText(groupName);
  if (/bolsa|mercado|acciones|earnings/.test(norm)) return 'bolsa';
  if (/econom|finanz|dolar/.test(norm)) return 'economia';
  if (/tecnolog|\bia\b|\bai\b|software|tech/.test(norm)) return 'tecnologia';
  if (/ciencia|salud|espacio/.test(norm)) return 'ciencia';
  if (/cultura|deporte|juego|cine|entreten/.test(norm)) return 'entretenimiento';
  return 'actualidad';
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function isAllowedHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function exportProfileToOpml(profile: UserProfile): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>Radar Editorial — Fuentes</title>',
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
  ];

  for (const sectionId of SECTION_ORDER) {
    const feeds = profile.feeds.filter((f) => f.section === sectionId && f.url.trim().length > 0);
    if (feeds.length === 0) continue;

    const sectionLabel =
      profile.sections[sectionId]?.label || DEFAULT_PROFILE.sections[sectionId]?.label || sectionId;
    const escapedSection = escapeXmlAttr(sectionLabel);
    lines.push(`    <outline text="${escapedSection}" title="${escapedSection}">`);

    for (const feed of feeds) {
      const url = feed.url.trim();
      const name = feed.name.trim() || url;
      lines.push(
        `      <outline type="rss" text="${escapeXmlAttr(name)}" title="${escapeXmlAttr(name)}" xmlUrl="${escapeXmlAttr(url)}" />`,
      );
    }

    lines.push('    </outline>');
  }

  lines.push('  </body>');
  lines.push('</opml>');
  return lines.join('\n');
}

export function parseOpmlFeeds(xml: string): Array<{ name: string; url: string; section: SectionId }> {
  if (!xml || !xml.trim()) return [];

  let parsed: Record<string, unknown>;
  try {
    parsed = opmlParser.parse(xml) as Record<string, unknown>;
  } catch {
    return [];
  }

  const opml = parsed.opml as Record<string, unknown> | undefined;
  const body = opml?.body as Record<string, unknown> | undefined;
  const rootOutlines = asArray(body?.outline as Record<string, unknown> | Array<Record<string, unknown>> | undefined);

  const results: Array<{ name: string; url: string; section: SectionId }> = [];
  const seenUrls = new Set<string>();

  const visit = (nodes: Array<Record<string, unknown>>, parentGroupLabel: string) => {
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      const rawText = typeof node['@_text'] === 'string' ? decodeHtmlEntities(node['@_text']).trim() : '';
      const rawTitle = typeof node['@_title'] === 'string' ? decodeHtmlEntities(node['@_title']).trim() : '';
      const label = rawTitle || rawText;
      const rawXmlUrl = typeof node['@_xmlUrl'] === 'string' ? decodeHtmlEntities(node['@_xmlUrl']).trim() : '';

      if (rawXmlUrl) {
        if (isAllowedHttpUrl(rawXmlUrl)) {
          const dedupeKey = rawXmlUrl.replace(/\/+$/, '');
          if (!seenUrls.has(dedupeKey)) {
            seenUrls.add(dedupeKey);
            results.push({
              name: label || rawXmlUrl,
              url: rawXmlUrl,
              section: mapGroupToSection(parentGroupLabel),
            });
          }
        }
      }

      const children = asArray(
        node.outline as Record<string, unknown> | Array<Record<string, unknown>> | undefined,
      );
      if (children.length > 0) {
        visit(children, label || parentGroupLabel);
      }
    }
  };

  visit(rootOutlines, '');
  return results;
}
