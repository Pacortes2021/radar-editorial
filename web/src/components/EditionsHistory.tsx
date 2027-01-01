import { Sparkles } from 'lucide-react';
import type { RadarEdition } from '../../../shared/types';

interface EditionsHistoryProps {
  editions: RadarEdition[];
  activeId: string | null;
  onSelect: (id: string) => void;
}

export function EditionsHistory({ editions, activeId, onSelect }: EditionsHistoryProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-editorial text-3xl text-[var(--ink)]">Historial de ediciones</h2>
        <p className="text-sm text-[var(--ink-soft)]">
          Vuelve a leer cualquier edición anterior. Están guardadas en tu computador.
        </p>
      </div>

      {editions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--paper-elevated)] p-10 text-center text-sm text-[var(--ink-soft)]">
          Aún no hay ediciones guardadas.
        </div>
      ) : (
        <div className="grid gap-3">
          {editions.map((ed) => {
            const active = ed.id === activeId;
            return (
              <button
                key={ed.id}
                type="button"
                onClick={() => onSelect(ed.id)}
                className={`flex w-full flex-col gap-2 rounded-2xl border p-5 text-left transition sm:flex-row sm:items-center sm:justify-between ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : 'border-[var(--line)] bg-[var(--paper-elevated)] hover:border-[var(--ink-soft)]/40'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-editorial text-2xl text-[var(--ink)]">{ed.title}</span>
                    {ed.mode === 'antigravity' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ok-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ok)]">
                        <Sparkles className="h-3 w-3" />
                        <span>Con resúmenes</span>
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--paper-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-soft)]">
                        Solo titulares
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--ink-soft)]">
                    {ed.itemCount ?? 0} noticias
                    {(ed.curatedCount ?? 0) > 0 && ` · ${ed.curatedCount} resumidas en simple`}
                  </p>
                </div>

                <span className="text-xs font-semibold text-[var(--accent)]">
                  {active ? 'Viendo ahora' : 'Abrir edición →'}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
