import fs from 'node:fs';
import path from 'node:path';
import { collectAllFeeds } from './collectors/index.js';
import { ensureRuntimeDirs, RadarDB } from './db.js';
import { PENDING_EXPORT_PATH } from './paths.js';
import { loadProfile, SECTION_ORDER } from './profile.js';
import { deduplicateAndScore } from './scoring.js';
import type { CuratedEditionInput } from '../shared/types.js';

async function main() {
  ensureRuntimeDirs();
  const [command = 'collect', ...rest] = process.argv.slice(2);
  const db = new RadarDB();

  try {
    if (command === 'collect') {
      const profile = loadProfile();
      console.log('Recolectando noticias frescas desde tus medios en español...');
      const { items, statuses } = await collectAllFeeds(profile, 10);
      const okCount = statuses.filter((s) => s.ok).length;
      console.log(`Medios respondieron: ${okCount}/${statuses.length}`);
      for (const s of statuses) {
        console.log(`  [${s.section}] ${s.name}: ${s.ok ? `${s.count} noticias` : `error (${s.error})`}`);
      }
      const candidates = deduplicateAndScore(items, profile);
      const edition = db.createCollectedEdition(candidates);
      console.log(`\nEdición creada: ${edition.id} (${edition.items.length} noticias únicas).`);
      return;
    }

    if (command === 'export-pending') {
      const profile = loadProfile();
      const targetId = rest[0];
      const latestId = targetId ?? db.listEditions(1)[0]?.id;
      const latest = latestId ? db.getEdition(latestId) : null;
      if (!latest) {
        console.error('No hay ediciones todavía. Corre primero: npm run collect');
        process.exitCode = 1;
        return;
      }

      const candidates: Array<Record<string, unknown>> = [];
      for (const section of SECTION_ORDER) {
        if (!profile.sections[section]?.enabled) continue;
        const topInSection = latest.items.filter((i) => i.section === section).slice(0, 8);
        for (const it of topInSection) {
          candidates.push({
            id: it.id,
            section: it.section,
            canonicalUrl: it.canonicalUrl,
            url: it.url,
            title: it.title,
            rawSnippet: it.rawSnippet,
            imageAvailable: Boolean(it.imageUrl),
            ruleScore: it.ruleScore,
            publishedAt: it.publishedAt,
            outlets: it.sources.map((s) => s.label),
          });
        }
      }

      const compact = {
        editionId: latest.id,
        dateKey: latest.dateKey,
        title: latest.title,
        profile: {
          sections: profile.sections,
          interests: profile.interests,
          mutedKeywords: profile.mutedKeywords,
          readingPreferences: profile.readingPreferences,
        },
        candidates,
      };

      fs.writeFileSync(PENDING_EXPORT_PATH, JSON.stringify(compact, null, 2), 'utf-8');
      console.log(
        `Exportado en ${PENDING_EXPORT_PATH} (${candidates.length} candidatos equilibrados entre secciones para ${latest.id}).`,
      );
      return;
    }

    if (command === 'import-edition') {
      const fileArg = rest.find((a) => !a.startsWith('--'));
      if (!fileArg) {
        console.error('Uso: npm run import-edition -- <ruta-json>');
        process.exitCode = 1;
        return;
      }
      const raw = JSON.parse(fs.readFileSync(path.resolve(fileArg), 'utf-8')) as CuratedEditionInput;
      const edition = db.applyCuratedEdition(raw);
      console.log(
        `Edición curada guardada: ${edition.id} — "${edition.title}" (${edition.curatedCount ?? 0} noticias curadas de ${edition.items.length}, ${edition.briefingBullets.length} claves del día).`,
      );
      return;
    }

    console.error(`Comando desconocido: ${command}. Opciones: collect | export-pending | import-edition`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
