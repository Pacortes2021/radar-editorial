import type {
  MediaType,
  MergedCandidate,
  RawCollectedItem,
  SectionId,
  SourceBadge,
  UserProfile,
} from '../shared/types.js';
import {
  buildCompanyPattern,
  contradicts,
  eventSimilarity,
  readHeadline,
  sameOutletSimilarity,
  type HeadlineFacts,
} from './clustering.js';

const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'source',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'oc',
];

const CHILEAN_OUTLETS = new Set([
  'el pais chile',
  'cooperativa',
  'ciper chile',
  'ex-ante',
  'the clinic',
  'diario financiero',
  'chocale',
  'fayerwayer',
  'redgol',
  'as chile',
  'bolsa de santiago / ipsa',
]);

const CHILE_LATAM_TERMS = [
  'chile',
  'santiago',
  'valparaiso',
  'concepcion',
  'banco central',
  'cobre',
  'peso chileno',
  'ipsa',
  'america latina',
  'latinoamerica',
  'latam',
  'roja',
  'colo colo',
  'universidad de chile',
  'universidad catolica',
];

const EARNINGS_TERMS = [
  'earnings',
  'ganancias',
  'resultados trimestrales',
  'eps',
  'guidance',
  'ingresos',
  'balance',
  'dividendos',
  'ipsa',
  'bolsa de santiago',
  'wall street',
  'nasdaq',
  's&p 500',
];

const SPAIN_HYPERLOCAL_TERMS = [
  'dgt',
  'renfe',
  'ayuntamiento de',
  'comunidad de madrid',
  'generalitat',
  'guardia civil',
  'boletin oficial del estado',
  'comunidad valenciana',
  'seguridad social espana',
  'alcaldia de madrid',
  'junta de andalucia',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function canonicalizeUrl(inputUrl: string): string {
  try {
    const url = new URL(inputUrl.trim());
    url.hash = '';
    for (const key of TRACKING_PARAMS) {
      url.searchParams.delete(key);
    }
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    let pathname = url.pathname.replace(/\/+$/, '');
    if (!pathname) pathname = '/';
    const search = url.searchParams.toString();
    return `${url.protocol}//${url.hostname}${pathname === '/' && !search ? '' : pathname}${search ? `?${search}` : ''}`;
  } catch {
    return inputUrl.trim().toLowerCase().replace(/\/+$/, '');
  }
}

function isWithinHoursWindow(a?: string, b?: string, maxHours = 48): boolean {
  if (!a || !b) return true;
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return true;
  return Math.abs(msA - msB) <= maxHours * 3_600_000;
}

function recencyBonus(publishedAt?: string, nowMs = Date.now()): number {
  if (!publishedAt) return 0.9;
  const pubMs = Date.parse(publishedAt);
  if (!Number.isFinite(pubMs)) return 0.9;
  const hoursAgo = Math.max(0, (nowMs - pubMs) / 3_600_000);
  if (hoursAgo <= 6) return 2.4;
  if (hoursAgo <= 18) return 1.9;
  if (hoursAgo <= 36) return 1.3;
  if (hoursAgo <= 72) return 0.7;
  return 0.1;
}

function mergeSnippet(existing: string, incoming: string): string {
  const a = existing.trim();
  const b = incoming.trim();
  if (!a) return b;
  if (!b) return a;
  return b.length > a.length && b.length <= 420 ? b : a;
}

interface GroupHeadline {
  outlet: string;
  host: string | null;
  facts: HeadlineFacts;
}

interface NewsGroup {
  canonicalUrl: string;
  canonicalUrls: Set<string>;
  headlines: GroupHeadline[];
  url: string;
  title: string;
  rawSnippet: string;
  imageUrl: string | null;
  section: SectionId;
  sources: SourceBadge[];
  mediaType: MediaType;
  videoId: string | null;
  publishedAt?: string;
}

/** "El País Chile" y "El País Economía" son el mismo medio; los enlaces de Google News no dicen cuál es. */
function outletHost(canonicalUrl: string): string | null {
  const host = canonicalUrl.match(/^https?:\/\/([^/?]+)/)?.[1] ?? null;
  return host === 'news.google.com' ? null : host;
}

function similarityToGroup(group: GroupHeadline[], candidate: GroupHeadline): number {
  const sameOutlet = group.filter(
    (h) => h.outlet === candidate.outlet || (h.host !== null && h.host === candidate.host),
  );
  if (sameOutlet.length > 0) {
    return Math.max(...sameOutlet.map((h) => sameOutletSimilarity(h.facts, candidate.facts)));
  }
  if (group.some((h) => contradicts(h.facts, candidate.facts))) return 0;
  // Se compara con el titular que se muestra: encadenar parecidos terminaría uniendo noticias distintas.
  return eventSimilarity(group[0].facts, candidate.facts);
}

export function deduplicateAndScore(
  rawItems: RawCollectedItem[],
  profile: UserProfile,
  nowMs = Date.now(),
): MergedCandidate[] {
  const groups: NewsGroup[] = [];
  const companyPattern = buildCompanyPattern(
    (profile.watchlist ?? []).filter((w) => w.group !== 'indices').map((w) => w.label),
  );

  for (const item of rawItems) {
    if (!item.url || !item.title) continue;
    const canonicalUrl = canonicalizeUrl(item.url);
    const headline: GroupHeadline = {
      outlet: item.source.label.toLowerCase(),
      host: outletHost(canonicalUrl),
      facts: readHeadline(item.title, companyPattern),
    };

    const sourceWithTitle: SourceBadge = { ...item.source, articleTitle: item.title.trim() };

    let match = groups.find((g) => g.canonicalUrls.has(canonicalUrl));
    if (!match && item.mediaType === 'article') {
      let best = 0;
      for (const g of groups) {
        if (g.mediaType !== 'article' || g.section !== item.section) continue;
        if (!isWithinHoursWindow(g.publishedAt, item.publishedAt, 48)) continue;
        const similarity = similarityToGroup(g.headlines, headline);
        if (similarity > best) {
          best = similarity;
          match = g;
        }
      }
    }

    if (match) {
      match.canonicalUrls.add(canonicalUrl);
      match.headlines.push(headline);
      const hasOutlet = match.sources.some(
        (s) => s.label.toLowerCase() === item.source.label.toLowerCase(),
      );
      if (!hasOutlet) {
        match.sources.push(sourceWithTitle);
      }
      match.rawSnippet = mergeSnippet(match.rawSnippet, item.snippet);
      if (!match.imageUrl && item.imageUrl) match.imageUrl = item.imageUrl;
      if (item.publishedAt && (!match.publishedAt || item.publishedAt > match.publishedAt)) {
        match.publishedAt = item.publishedAt;
      }
    } else {
      groups.push({
        canonicalUrl,
        canonicalUrls: new Set([canonicalUrl]),
        headlines: [headline],
        url: item.url,
        title: item.title.trim(),
        rawSnippet: item.snippet.trim().slice(0, 420),
        imageUrl: item.imageUrl,
        section: item.section,
        sources: [sourceWithTitle],
        mediaType: item.mediaType,
        videoId: item.videoId,
        publishedAt: item.publishedAt,
      });
    }
  }

  const watchedTerms = (profile.watchlist ?? []).flatMap((w) => {
    const cleanLabel = normalizeText(w.label);
    const cleanSym = normalizeText(w.symbol.replace(/\.SN$/, '').replace(/[\^=]/g, ''));
    return [cleanLabel, cleanSym].filter((t) => t.length >= 3);
  });

  const scored = groups.map((g): MergedCandidate => {
    const haystack = normalizeText(`${g.title} ${g.rawSnippet}`);
    const matchedInterests: string[] = [];
    const matchedMuted: string[] = [];

    let interestBoost = 0;
    for (const rule of profile.interests) {
      const kw = normalizeText(rule.keyword.trim());
      if (!kw) continue;
      if (haystack.includes(kw)) {
        matchedInterests.push(rule.keyword);
        interestBoost += Math.max(0, rule.weight) * 0.55;
      }
    }
    interestBoost = Math.min(2.6, interestBoost);

    let mutedPenalty = 0;
    for (const word of profile.mutedKeywords) {
      const kw = normalizeText(word.trim());
      if (!kw) continue;
      if (haystack.includes(kw)) {
        matchedMuted.push(word);
        mutedPenalty += 3.0;
      }
    }

    const fromChileOutlet = g.sources.some((s) => CHILEAN_OUTLETS.has(normalizeText(s.label)));
    const mentionsChileLatam = CHILE_LATAM_TERMS.some((term) => haystack.includes(term));
    const chileBonus = fromChileOutlet || mentionsChileLatam ? 0.8 : 0;

    let earningsBonus = 0;
    if (g.section === 'bolsa') {
      const hasEarningsTerm = EARNINGS_TERMS.some((term) => haystack.includes(term));
      const mentionsWatched = watchedTerms.some((term) => haystack.includes(term));
      if (hasEarningsTerm || mentionsWatched) {
        earningsBonus = 0.7;
      }
    }

    const spainLocalPenalty =
      !mentionsChileLatam && SPAIN_HYPERLOCAL_TERMS.some((term) => haystack.includes(term)) ? 1.2 : 0;

    const sectionWeight = profile.sections[g.section]?.weight ?? 1.0;
    const crossOutletBonus = g.sources.length > 1 ? Math.min(2.4, (g.sources.length - 1) * 1.1) : 0;
    const topicBonus = g.sources.some((s) => s.isTopic) ? 0.5 : 0;
    const fresh = recencyBonus(g.publishedAt, nowMs);
    const hasImageBonus = g.imageUrl ? 0.25 : 0;

    const raw =
      (3.4 + fresh + crossOutletBonus + topicBonus + hasImageBonus + chileBonus + earningsBonus) *
        (0.75 + sectionWeight * 0.22) +
      interestBoost -
      mutedPenalty -
      spainLocalPenalty;

    const ruleScore = Math.max(0, Math.min(10, Math.round(raw * 10) / 10));

    return {
      canonicalUrl: g.canonicalUrl,
      url: g.url,
      title: g.title,
      rawSnippet: g.rawSnippet,
      imageUrl: g.imageUrl,
      section: g.section,
      sources: g.sources,
      mediaType: g.mediaType,
      videoId: g.videoId,
      publishedAt: g.publishedAt,
      ruleScore,
      matchedInterests,
      matchedMuted,
    };
  });

  return scored.sort((a, b) => b.ruleScore - a.ruleScore);
}
