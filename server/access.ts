import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { ACCESS_KEY_PATH } from './paths.js';

// Sin caracteres que se confundan al escribirlos en el celular (0/O, 1/I/L).
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const KEY_LENGTH = 8;
const COOKIE_NAME = 'radar_acceso';
const COOKIE_MAX_AGE_MS = 365 * 86_400_000;
const MAX_FAILED_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 60_000;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1'];
const VITE_DEV_PORT = '5173';
// El navegador pide el manifest sin cookies, así que no puede exigir clave.
const PUBLIC_PATHS = new Set([
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
]);

function normalizeKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Lee la clave guardada en data/ o crea una nueva. Para cambiarla: borrar el archivo y reiniciar. */
export function loadOrCreateAccessKey(filePath = ACCESS_KEY_PATH): string {
  if (fs.existsSync(filePath)) {
    const stored = fs.readFileSync(filePath, 'utf-8').trim();
    if (normalizeKey(stored).length >= KEY_LENGTH) return stored;
  }
  const chars = Array.from({ length: KEY_LENGTH }, () => KEY_ALPHABET[crypto.randomInt(KEY_ALPHABET.length)]);
  const key = `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${key}\n`, { encoding: 'utf-8', mode: 0o600 });
  return key;
}

function hostnameOf(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  try {
    return new URL(`http://${hostHeader}`).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

/** Nombres por los que se puede abrir la app. Se recalcula porque la IP del Wi-Fi puede cambiar. */
function ownHostnames(): Set<string> {
  const computerName = os.hostname().toLowerCase();
  const names = new Set([...LOOPBACK_HOSTS, computerName, `${computerName.replace(/\.local$/, '')}.local`]);
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const info of addresses ?? []) names.add(info.address.toLowerCase());
  }
  for (const extra of (process.env.RADAR_HOSTS ?? '').split(',')) {
    if (extra.trim()) names.add(extra.trim().toLowerCase());
  }
  return names;
}

function isSameOrigin(origin: string, hostHeader: string | undefined): boolean {
  try {
    const url = new URL(origin);
    if (url.host === hostHeader?.toLowerCase()) return true;
    return url.port === VITE_DEV_PORT && LOOPBACK_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/** El propio computador no necesita clave: entra por loopback o desde su misma IP. */
function isThisComputer(req: Request): boolean {
  const remote = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const local = (req.socket.localAddress ?? '').replace(/^::ffff:/, '');
  return remote !== '' && (remote === '::1' || remote.startsWith('127.') || remote === local);
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function renderKeyPage(message: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Radar Editorial — Clave de acceso</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f2ea; color: #1b1814; font: 16px/1.5 system-ui, sans-serif; }
  main { box-sizing: border-box; width: 100%; max-width: 24rem; padding: 1.5rem; }
  h1 { margin: 0 0 .5rem; font-size: 1.5rem; }
  label { display: block; margin: 1.25rem 0 .4rem; font-weight: 600; }
  input, button { box-sizing: border-box; width: 100%; padding: .8rem; border-radius: .75rem; font: inherit; }
  input { border: 1px solid #8a7f70; background: #fffdf9; color: #1b1814; letter-spacing: .12em; text-transform: uppercase; }
  button { margin-top: .75rem; border: 0; background: #a63d24; color: #fff; font-weight: 600; }
  @media (prefers-color-scheme: dark) { body { background: #171512; color: #f3ede2; } input { background: #221f1b; color: #f3ede2; } }
</style>
</head>
<body>
<main>
  <h1>Radar Editorial</h1>
  <p role="status">${message}</p>
  <form method="get" action="/">
    <label for="clave">Clave de acceso</label>
    <input id="clave" name="clave" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH" />
    <button type="submit">Entrar</button>
  </form>
</main>
</body>
</html>`;
}

/**
 * Protege la app en la red local:
 * 1. Solo responde a direcciones propias (frena DNS rebinding hacia la app).
 * 2. Rechaza escrituras iniciadas desde otros sitios web.
 * 3. Pide clave a cualquier aparato que no sea este computador.
 */
export function createAccessGuard(accessKey: string, isTrustedClient: (req: Request) => boolean = isThisComputer) {
  const expectedKey = normalizeKey(accessKey);
  const sessionToken = crypto.createHash('sha256').update(`radar-editorial:${expectedKey}`).digest('hex');
  let failedAttempts = { count: 0, since: 0 };

  const matches = (given: string, expected: string): boolean => {
    const a = crypto.createHash('sha256').update(given).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(a, b);
  };

  const deny = (req: Request, res: Response, status: number, message: string): void => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.path.startsWith('/api/')) res.status(status).json({ error: message });
    else res.status(status).type('html').send(renderKeyPage(message));
  };

  return (req: Request, res: Response, next: NextFunction): void => {
    const hostname = hostnameOf(req.headers.host);
    if (!hostname || !ownHostnames().has(hostname)) {
      res.status(403).json({ error: 'Dirección no permitida para Radar Editorial.' });
      return;
    }

    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (!isRead && req.headers.origin && !isSameOrigin(req.headers.origin, req.headers.host)) {
      res.status(403).json({ error: 'Otro sitio web intentó modificar tu diario. Solicitud bloqueada.' });
      return;
    }

    const givenKey = typeof req.query.clave === 'string' ? req.query.clave : null;

    const hasAccess =
      isTrustedClient(req) ||
      PUBLIC_PATHS.has(req.path) ||
      matches(readCookie(req, COOKIE_NAME) ?? '', sessionToken);
    if (hasAccess) {
      // Saca la clave de la barra de direcciones si se vuelve a escanear el QR.
      if (givenKey !== null && isRead && !req.path.startsWith('/api/')) res.redirect(303, '/');
      else next();
      return;
    }

    if (givenKey === null) {
      deny(req, res, 401, 'Escanea de nuevo el código QR desde tu computador o escribe la clave que aparece junto a él.');
      return;
    }

    const now = Date.now();
    if (now - failedAttempts.since > ATTEMPT_WINDOW_MS) failedAttempts = { count: 0, since: now };
    if (failedAttempts.count >= MAX_FAILED_ATTEMPTS) {
      deny(req, res, 429, 'Demasiados intentos. Espera un minuto y vuelve a probar.');
      return;
    }
    if (!matches(normalizeKey(givenKey), expectedKey)) {
      failedAttempts.count += 1;
      deny(req, res, 401, 'Esa clave no es correcta. Búscala en tu computador: Más opciones, Abrir en tu celular.');
      return;
    }

    res.cookie(COOKIE_NAME, sessionToken, { httpOnly: true, sameSite: 'lax', maxAge: COOKIE_MAX_AGE_MS });
    res.redirect(303, '/');
  };
}
