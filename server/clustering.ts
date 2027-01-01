import { foldText } from '../shared/text.js';

/** Lo que dice un titular, listo para comparar con otros. */
export interface HeadlineFacts {
  /** Todas las palabras y números con significado. */
  words: Set<string>;
  /** Solo las palabras que distinguen esta noticia de otras del mismo tema. */
  specific: Set<string>;
  numbers: Set<string>;
  percents: Set<string>;
  companies: Set<string>;
  /** Nombres propios; null si el titular lleva mayúscula en cada palabra y no se pueden reconocer. */
  names: Set<string> | null;
  scope: Set<string>;
  reactions: Set<string>;
  senses: Array<Set<number>>;
}

const wordSet = (text: string): Set<string> => new Set(text.trim().split(/\s+/));

const STOP_WORDS = wordSet(`
  el la los las lo un una unos unas de del al en con por para que como sobre entre desde hasta esta este estos estas
  ese esa eso esto sin mas pero sus son fue fueron era ser sera seran hay todo todos toda todas cada puede pueden
  podria tras ante segun contra durante mientras donde cuando quien quienes cual cuales porque hacia muy tiene tienen
  han habia sido estan estara les nos aun asi otro otra otros otras dos tres
  the and for from after before into over its his her their are was were been has have had will would could should can
  may might this that these those what why how when who which not than more most just about out with
`);

/** Aparecen en demasiados titulares como para probar que dos hablan de lo mismo. */
const GENERIC_WORDS = new Set(
  [
    ...wordSet(`
      accion bolsa mercado dolar peso euro millon millonario billon mil precio valor resultado trimestre trimestral
      ingreso venta vende vender compra comprar inversion inversionista inversor empresa compania negocio cierra cerrar
      cierre abre apertura sube subir alza cae caer caida baja bajar hoy ayer manana ano semana mes dia hora fin nuevo
      nueva gran mayor menor mejor primer primera ultimo ultima anuncia anuncio impacto efecto
      stock share market price earning revenue quarter quarterly result billion million sale sell buy year month week day
      new top best first last today investor investing investment company report news gaap eps wall street
      enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre
      january february march april june july august september october november december
      chile chileno chilena
    `),
  ].map(stem),
);

const COMPANIES = `
  Nvidia Apple Microsoft Alphabet Google Amazon Meta Tesla Netflix Oracle Intel AMD Broadcom Micron Qualcomm TSMC Samsung
  OpenAI Anthropic SpaceX Uber Airbnb Disney Boeing Airbus Nike Costco Walmart Target Starbucks Pfizer Moderna Coinbase
  Palantir Salesforce Adobe Cisco IBM Dell Sony Nintendo Spotify PayPal Visa Mastercard JPMorgan Citigroup Santander BBVA
  Itaú Scotiabank Toyota Ford Volkswagen Stellantis BYD NIO XPeng Xiaomi Huawei Alibaba Tencent Carnival
  Falabella Cencosud Ripley Copec Latam SQM Codelco CMPC Colbún Enel Entel CCU Parauco Mallplaza Vapores Bci
`;

/** Cambian de qué se habla aunque el resto coincida: "Banco Central Europeo", "el dólar cae tras el alza de tasas". */
const SCOPE_WORDS = wordSet(`
  dolar bolsa ipsa nasdaq bitcoin petroleo oro
  europeo europea colombia peru argentina brasil mexico ecuador bolivia uruguay paraguay venezuela cuba canada japon
  china india corea rusia ucrania israel iran turquia alemania francia espana italia portugal inglaterra suiza australia
  dominicana panama
`);

/** Reaccionar a un hecho, o preguntarse por él, es una noticia distinta del hecho. */
const REACTIONS =
  /\b(?:celebr|critic|respond|reaccion|rechaz|cuestion|defiend|defend|lament|exig|preocupa|impact|efecto|implic)|^¿[^?]*\?$/g;

/** En cada grupo, los sentidos se contradicen entre sí. */
const OPPOSITES: RegExp[][] = [
  [
    /\b(?:sub(?:e|en|io|ira|iran|ieron)|alzas?|aument(?:a|an|o|ara)|crec(?:e|en|io|era)|gan(?:a|an|o)|repunt\w+|dispar(?:a|an|o)|avanz(?:a|an|o)|rebot\w+|recuper(?:a|an|o)|elev(?:a|an|o|ara)|rises?|rose|jump(?:s|ed)?|soar(?:s|ed)?|surg(?:es?|ed)|climb(?:s|ed)?|gains?|beats?)\b/,
    /\b(?:ca(?:e|en|yo|era|eran|ida|idas)|baj(?:a|an|ara|aran|aron)|retroce\w+|desplom\w+|hund(?:e|en|io)|pierden?|perdio|perdidas|reduce|recort\w+|disminuy\w+|desc(?:iende|ienden|enso)|falls?|fell|drop(?:s|ped)?|slump(?:s|ed)?|sinks?|plung(?:es?|ed)|tumbl(?:es?|ed)|miss(?:es|ed)?|declin(?:es?|ed))\b/,
    /\b(?:mant(?:iene|ienen|uvo|endra)|congel(?:a|an|o)|sin cambios|unchanged|holds?)\b/,
  ],
  [/\b(?:compra|compran|compro|buys?|bought)\b/, /\b(?:vende|venden|vendio|sells?|sold)\b/],
  [/\b(?:aprueba|aprueban|aprobo|approves?d?)\b/, /\b(?:rechaza|rechazan|rechazo|rejects?)\b/],
  [
    /\b(?:sale|salir|deja|abandona|libertad)\b/,
    /\b(?:ingresa|regresa a prision|vuelve a prision|vuelve a la carcel|volver a prision)\b/,
  ],
];

function stem(word: string): string {
  if (word.length > 5 && /[lnrdz]es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && /[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

export function buildCompanyPattern(extraLabels: string[] = []): RegExp {
  const labels = [...wordSet(COMPANIES), ...extraLabels.map((label) => label.trim()).filter((label) => label.length >= 3)];
  const escaped = labels
    .map((label) => foldText(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![a-z0-9])(?:${escaped.join('|')})(?![a-z0-9])`, 'g');
}

const DEFAULT_COMPANIES = buildCompanyPattern();

function extractNames(title: string): Set<string> | null {
  const words = [...title.matchAll(/[\p{L}\p{N}]+/gu)];
  const isCapitalized = (word: string) => /^\p{Lu}/u.test(word);
  const long = words.filter((m) => m[0].length >= 4);
  if (long.length > 0 && long.filter((m) => isCapitalized(m[0])).length / long.length > 0.6) return null;

  const names = new Set<string>();
  for (const match of words) {
    const word = match[0];
    if (!isCapitalized(word) || word.length < 3) continue;
    const before = title.slice(0, match.index).trimEnd();
    const startsSentence = !before || /[.:?!¿¡"“«'‘|—–-]$/.test(before);
    if (!startsSentence) names.add(stem(foldText(word)));
  }
  return names;
}

export function readHeadline(title: string, companyPattern = DEFAULT_COMPANIES): HeadlineFacts {
  const clean = title
    .normalize('NFC')
    .replace(/\bEstados Unidos\b|\bEE\.?\s?UU\b\.?/gi, 'EEUU')
    .replace(/\bbanco central\b/gi, 'Bancocentral')
    // "Bajó" indica caída; "bajo" casi siempre es preposición y sin tilde se confundirían.
    .replace(/\bbajó(?!\p{L})/giu, 'baja');
  const folded = foldText(clean);
  const tokens = folded.match(/[a-z0-9]+/g) ?? [];

  const words = new Set<string>();
  const specific = new Set<string>();
  const numbers = new Set<string>();
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      words.add(token);
      numbers.add(token);
      continue;
    }
    if (token.length < 3 || STOP_WORDS.has(token)) continue;
    const root = stem(token);
    words.add(root);
    if (!GENERIC_WORDS.has(root)) specific.add(root);
  }

  const percents = new Set<string>();
  for (const match of folded.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|por ciento|percent)/g)) {
    percents.add(String(Number(match[1].replace(',', '.'))));
  }

  return {
    words,
    specific,
    numbers,
    percents,
    companies: new Set(folded.match(companyPattern) ?? []),
    names: extractNames(clean),
    scope: new Set(tokens.filter((token) => SCOPE_WORDS.has(token))),
    reactions: new Set((folded.match(REACTIONS) ?? []).map((found) => (found.startsWith('¿') ? '¿?' : found))),
    senses: OPPOSITES.map(
      (group) => new Set(group.flatMap((pattern, index) => (pattern.test(folded) ? [index] : []))),
    ),
  };
}

function shared<T>(a: Set<T>, b: Set<T>): number {
  let count = 0;
  for (const value of a) if (b.has(value)) count += 1;
  return count;
}

function jaccard<T>(a: Set<T>, b: Set<T>): number {
  const common = shared(a, b);
  const union = a.size + b.size - common;
  return union === 0 ? 0 : common / union;
}

function sameSet<T>(a: Set<T>, b: Set<T>): boolean {
  return a.size === b.size && shared(a, b) === a.size;
}

/** Cada titular menciona algo que el otro no. */
function bothDiffer<T>(a: Set<T>, b: Set<T>): boolean {
  const common = shared(a, b);
  return a.size > common && b.size > common;
}

function disjoint<T>(a: Set<T>, b: Set<T>): boolean {
  return a.size > 0 && b.size > 0 && shared(a, b) === 0;
}

function hasOwnName(names: Set<string>, otherWords: Set<string>): boolean {
  return [...names].some((name) => !otherWords.has(name));
}

/** Hablan de empresas distintas, en direcciones opuestas o con porcentajes que no calzan. */
export function contradicts(a: HeadlineFacts, b: HeadlineFacts): boolean {
  return (
    bothDiffer(a.companies, b.companies) ||
    disjoint(a.percents, b.percents) ||
    a.senses.some((sense, index) => disjoint(sense, b.senses[index]))
  );
}

/** Mismo medio: solo si es la misma nota vuelta a publicar. Devuelve 0 si no lo es. */
export function sameOutletSimilarity(a: HeadlineFacts, b: HeadlineFacts): number {
  // Secciones fijas como "Cartas al director" repiten título con contenido nuevo.
  if (Math.min(a.words.size, b.words.size) < 4) return 0;
  if (contradicts(a, b) || bothDiffer(a.numbers, b.numbers)) return 0;
  const similarity = jaccard(a.words, b.words);
  return similarity >= 0.8 ? similarity : 0;
}

/** Medios distintos: parecido entre 0 y 1, o 0 si no consta que cuenten el mismo hecho. */
export function eventSimilarity(a: HeadlineFacts, b: HeadlineFacts): number {
  const common = shared(a.specific, b.specific);
  if (common < 3) return 0;

  // En un tema muy cubierto todos los titulares comparten tres palabras ("derrame", "Anglo", "Bronces"),
  // así que se pide medio titular en común, salvo que además citen la misma cifra.
  const similarity = jaccard(a.specific, b.specific);
  const sameFigure =
    shared(a.percents, b.percents) > 0 && common / Math.min(a.specific.size, b.specific.size) >= 0.75;
  if (!sameFigure && similarity < (common === 3 ? 0.7 : 0.5)) return 0;

  if (contradicts(a, b) || !sameSet(a.reactions, b.reactions) || !sameSet(a.scope, b.scope)) return 0;
  if (a.names && b.names && hasOwnName(a.names, b.words) && hasOwnName(b.names, a.words)) return 0;
  return similarity;
}
