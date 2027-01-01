import dns from 'node:dns';
import { once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import zlib from 'node:zlib';

const PRIVATE_NETWORKS = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE_NETWORKS.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  PRIVATE_NETWORKS.addSubnet(address, prefix, 'ipv6');
}

/** IPv4 escondida dentro de una IPv6 (mapeada, NAT64 o 6to4), que es a donde llega de verdad la conexión. */
function embeddedIpv4(ipv6: string): string | null {
  // URL deja la dirección en hexadecimal y comprimida, también si termina en formato 1.2.3.4.
  const [head, tail] = new URL(`http://[${ipv6}]/`).hostname.slice(1, -1).split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right].map((g) => parseInt(g, 16));
  const toIpv4 = (high: number, low: number) => [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');

  const prefix = groups.slice(0, 6).join(':');
  if (prefix === `0:0:0:0:0:${0xffff}` || prefix === `${0x64}:${0xff9b}:0:0:0:0`) return toIpv4(groups[6], groups[7]);
  if (groups[0] === 0x2002) return toIpv4(groups[1], groups[2]);
  return null;
}

/** true si la dirección no es de internet pública (o no es una IP válida). */
export function isPrivateIpAddress(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const ipType = net.isIP(cleaned);
  if (ipType === 4) return PRIVATE_NETWORKS.check(cleaned, 'ipv4');
  if (ipType !== 6) return true;
  const ipv4 = embeddedIpv4(cleaned);
  return PRIVATE_NETWORKS.check(ipv4 ?? cleaned, ipv4 ? 'ipv4' : 'ipv6');
}

export function isSafePublicUrl(rawUrl: string, isBlockedAddress = isPrivateIpAddress): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || /(?:^|\.)(?:localhost|local|internal)$/.test(host)) return false;
  return net.isIP(host) === 0 || !isBlockedAddress(host);
}

export type SafeFetchFailure = 'unsafe-address' | 'unsafe-redirect' | 'too-many-redirects' | 'timeout' | 'bad-response';

export class SafeFetchError extends Error {
  constructor(
    public readonly reason: SafeFetchFailure,
    message: string,
  ) {
    super(message);
    this.name = 'SafeFetchError';
  }
}

export interface SafeFetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Máximo de bytes ya descomprimidos; lo que sigue se descarta. */
  maxBytes?: number;
  /** Solo para pruebas: DNS simulado y qué direcciones se rechazan al conectar. */
  lookup?: typeof dns.lookup;
  isBlockedAddress?: (ip: string) => boolean;
}

export interface SafeResponse {
  ok: boolean;
  status: number;
  /** Dirección final, después de las redirecciones. */
  url: string;
  text: string;
  truncated: boolean;
}

export const MAX_DOWNLOAD_BYTES = 3_000_000;
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Descarga una página o fuente de internet sin poder llegar a este computador ni a la red de la casa.
 *
 * La IP se revisa en el `lookup` de la propia conexión: si se consultara el DNS aparte, un dominio podría
 * responder una IP pública a la revisión y 127.0.0.1 a la conexión.
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeResponse> {
  const isBlockedAddress = options.isBlockedAddress ?? isPrivateIpAddress;
  if (!isSafePublicUrl(rawUrl, isBlockedAddress)) {
    throw new SafeFetchError('unsafe-address', 'La dirección no es un sitio público de internet.');
  }

  const signal = AbortSignal.timeout(options.timeoutMs ?? 10_000);
  let url = new URL(rawUrl);
  try {
    for (let redirects = 0; ; redirects += 1) {
      const res = await openConnection(url, { ...options, isBlockedAddress }, signal);
      const status = res.statusCode ?? 0;

      if (REDIRECT_STATUSES.has(status) && res.headers.location) {
        res.destroy();
        if (redirects === MAX_REDIRECTS) {
          throw new SafeFetchError('too-many-redirects', 'El sitio redirige demasiadas veces.');
        }
        const next = URL.parse(res.headers.location, url);
        if (!next || !isSafePublicUrl(next.href, isBlockedAddress)) {
          throw new SafeFetchError('unsafe-redirect', 'El sitio redirige a una dirección que no es pública.');
        }
        url = next;
        continue;
      }

      const ok = status >= 200 && status < 300;
      if (!ok) {
        res.destroy();
        return { ok, status, url: url.href, text: '', truncated: false };
      }
      const { body, truncated } = await readBody(res, options.maxBytes ?? MAX_DOWNLOAD_BYTES);
      return { ok, status, url: url.href, text: new TextDecoder().decode(body), truncated };
    }
  } catch (err) {
    if (signal.aborted) throw new SafeFetchError('timeout', 'El sitio tardó demasiado en responder.');
    throw err;
  }
}

function openConnection(
  url: URL,
  { headers, lookup = dns.lookup, isBlockedAddress }: SafeFetchOptions & { isBlockedAddress: (ip: string) => boolean },
  signal: AbortSignal,
): Promise<http.IncomingMessage> {
  const checkedLookup: net.LookupFunction = (hostname, lookupOptions, callback) => {
    lookup(hostname, { ...lookupOptions, all: true }, (err, addresses) => {
      if (err) {
        callback(err, []);
      } else if (addresses.length === 0 || addresses.some(({ address }) => isBlockedAddress(address))) {
        callback(new SafeFetchError('unsafe-address', 'La dirección no es un sitio público de internet.'), []);
      } else if (lookupOptions.all) {
        callback(null, addresses);
      } else {
        callback(null, addresses[0].address, addresses[0].family);
      }
    });
  };

  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    client
      .get(url, {
        agent: false,
        // Sec-Fetch-Mode es lo que envía el fetch de Node; sin él, algunos sitios dejan la conexión colgada.
        headers: { 'Accept-Encoding': 'gzip, deflate, br', 'Sec-Fetch-Mode': 'cors', ...headers },
        lookup: checkedLookup,
        signal,
      })
      .on('response', resolve)
      .on('error', reject);
  });
}

async function createDecoder(res: http.IncomingMessage): Promise<(Readable & NodeJS.WritableStream) | null> {
  const encoding = res.headers['content-encoding']?.trim().toLowerCase() ?? '';
  // Igual que un navegador: se aprovecha lo recibido aunque al archivo comprimido le falte el final.
  const lenient = { flush: zlib.constants.Z_SYNC_FLUSH, finishFlush: zlib.constants.Z_SYNC_FLUSH };
  if (!encoding || encoding === 'identity') return null;
  if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.createGunzip(lenient);
  if (encoding === 'br') {
    const flush = zlib.constants.BROTLI_OPERATION_FLUSH;
    return zlib.createBrotliDecompress({ flush, finishFlush: flush });
  }
  if (encoding === 'deflate') {
    // Algunos servidores mandan deflate sin el encabezado zlib, que se reconoce por el primer byte.
    await once(res, 'readable');
    const first = res.read(1) as Buffer | null;
    if (first) res.unshift(first);
    return first && (first[0] & 0x0f) !== 8 ? zlib.createInflateRaw(lenient) : zlib.createInflate(lenient);
  }
  throw new SafeFetchError('bad-response', `El sitio usa una compresión desconocida (${encoding}).`);
}

async function readBody(
  res: http.IncomingMessage,
  maxBytes: number,
): Promise<{ body: Buffer; truncated: boolean }> {
  const decoder = await createDecoder(res).catch((err: unknown) => {
    res.destroy();
    throw err;
  });
  // pipeline propaga los errores y, al dejar de leer, también corta la descarga.
  const stream: Readable = decoder ? pipeline(res, decoder, () => {}) as unknown as Readable : res;

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > maxBytes) break;
  }
  return { body: Buffer.concat(chunks).subarray(0, maxBytes), truncated: size > maxBytes };
}
