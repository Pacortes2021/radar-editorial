import { useState } from 'react';
import { Download, ExternalLink, Trash2 } from 'lucide-react';
import type { SavedArticle, SavedStatus } from '../../../shared/types';
import { SECTION_META } from '../lib/sections';

interface SavedListProps {
  saved: SavedArticle[];
  onUpdate: (id: string, patch: { notes?: string; status?: SavedStatus }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const STATUS_LABELS: Record<SavedStatus, string> = {
  por_leer: 'Por leer',
  favorita: 'Favorita',
  archivada: 'Archivada',
};

export function SavedList({ saved, onUpdate, onDelete }: SavedListProps) {
  const [filter, setFilter] = useState<SavedStatus | 'todas'>('todas');
  const [editingNotes, setEditingNotes] = useState<Record<string, string>>({});

  const visible = filter === 'todas' ? saved : saved.filter((a) => a.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-editorial text-3xl text-[var(--ink)]">Noticias guardadas</h2>
          <p className="text-sm text-[var(--ink-soft)]">
            Tu lista personal de lectura y notas para volver a ellas cuando tengas un rato.
          </p>
        </div>
        <a
          href="/api/saved/export"
          download="noticias_guardadas.md"
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <Download className="h-4 w-4" />
          <span>Exportar a Markdown</span>
        </a>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['todas', 'por_leer', 'favorita', 'archivada'] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setFilter(status)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              filter === status
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'border border-[var(--line)] bg-[var(--paper-elevated)] text-[var(--ink-soft)] hover:text-[var(--ink)]'
            }`}
          >
            {status === 'todas' ? `Todas (${saved.length})` : STATUS_LABELS[status]}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--paper-elevated)] p-10 text-center text-sm text-[var(--ink-soft)]">
          Todavía no hay noticias en esta lista. Pulsa el ícono de marcador en cualquier tarjeta para guardarla aquí.
        </div>
      ) : (
        <div className="grid gap-4">
          {visible.map((article) => {
            const meta = SECTION_META[article.section] ?? SECTION_META.actualidad;
            const noteValue = editingNotes[article.id] ?? article.notes;
            const savedQuotes = noteValue
              .split('\n')
              .map((line) => line.trimStart())
              .filter((line) => line.startsWith('> '))
              .map((line) => line.slice(2).trim())
              .filter(Boolean);
            return (
              <article
                key={article.id}
                className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                      {meta.shortLabel}
                    </span>
                    <a
                      href={article.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1.5 font-editorial text-2xl text-[var(--ink)] hover:text-[var(--accent)]"
                    >
                      <span>{article.title}</span>
                      <ExternalLink className="h-4 w-4 shrink-0 opacity-60" />
                    </a>
                    {article.summarySimpleEs && (
                      <p className="text-sm text-[var(--ink-soft)]">{article.summarySimpleEs}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Estado de ${article.title}`}
                      value={article.status}
                      onChange={(e) => onUpdate(article.id, { status: e.target.value as SavedStatus })}
                      className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
                    >
                      {(Object.keys(STATUS_LABELS) as SavedStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => onDelete(article.id)}
                      aria-label={`Eliminar ${article.title}`}
                      className="rounded-xl border border-[var(--line)] p-1.5 text-[var(--ink-soft)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {savedQuotes.length > 0 && (
                  <div className="space-y-2" aria-label="Frases subrayadas">
                    {savedQuotes.map((quote, idx) => (
                      <blockquote key={`${article.id}-quote-${idx}`} className="saved-quote">
                        “{quote}”
                      </blockquote>
                    ))}
                  </div>
                )}

                <textarea
                  value={noteValue}
                  onChange={(e) => setEditingNotes({ ...editingNotes, [article.id]: e.target.value })}
                  onBlur={() => {
                    if (noteValue !== article.notes) {
                      void onUpdate(article.id, { notes: noteValue });
                    }
                  }}
                  rows={savedQuotes.length > 0 ? 3 : 2}
                  placeholder="Añade una nota personal..."
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-xs text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
