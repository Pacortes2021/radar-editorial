import { parentPort } from 'node:worker_threads';
import { extractArticle } from './reader.js';

parentPort?.on('message', ({ html, finalUrl }: { html: string; finalUrl: string }) => {
  parentPort?.postMessage(extractArticle(html, finalUrl));
});
