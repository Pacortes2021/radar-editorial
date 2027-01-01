import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(
  __dirname.includes(`${path.sep}dist${path.sep}server`) ? path.join(__dirname, '..', '..', '..') : path.join(__dirname, '..'),
);

export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const DB_PATH = path.join(DATA_DIR, 'radar.db');
export const PROFILE_PATH = path.join(DATA_DIR, 'profile.json');
export const ACCESS_KEY_PATH = path.join(DATA_DIR, 'access-key.txt');
export const SAVED_EXPORT_PATH = path.join(DATA_DIR, 'noticias_guardadas.md');
export const PENDING_EXPORT_PATH = path.join(DATA_DIR, 'pending_items.json');
export const WEB_DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'web');
