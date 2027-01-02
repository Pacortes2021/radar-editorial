import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import type { RadarEdition } from '../../../shared/types';
import {
  accessibleEditionDate,
  buildMonthGrid,
  compactDate,
  formatMonthYear,
  groupEditionsByDay,
  shortDayBadge,
} from '../lib/calendar';

interface CalendarPopoverProps {
  open: boolean;
  editions: RadarEdition[];
  activeEdition: RadarEdition | null;
  todayKey: string;
  onSelectEdition: (id: string) => void;
  onOpenHistory: () => void;
  onClose: () => void;
}

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export function CalendarPopover({
  open,
  editions,
  activeEdition,
  todayKey,
  onSelectEdition,
  onOpenHistory,
  onClose,
}: CalendarPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<{ year: number; month: number }>(() => {
    const [y, m] = (activeEdition?.dateKey ?? todayKey).split('-').map(Number);
    return { year: y || 2027, month: (m || 1) - 1 };
  });

  useEffect(() => {
    if (!open) return;
    const refKey = activeEdition?.dateKey ?? todayKey;
    const [y, m] = refKey.split('-').map(Number);
    setCursor({ year: y || 2027, month: (m || 1) - 1 });
    const trigger = document.querySelector<HTMLElement>('[data-calendar-trigger]');
    const firstBtn = panelRef.current?.querySelector<HTMLButtonElement>('button');
    firstBtn?.focus();
    return () => {
      if (!document.activeElement || document.activeElement === document.body || panelRef.current?.contains(document.activeElement)) {
        trigger?.focus();
      }
    };
  }, [open, activeEdition?.dateKey, todayKey]);

  const dayGroups = useMemo(() => groupEditionsByDay(editions), [editions]);
  const groupsByKey = useMemo(() => new Map(dayGroups.map((g) => [g.dateKey, g])), [dayGroups]);
  const quickDays = dayGroups.slice(0, 4);
  const activeDayKey = activeEdition?.dateKey ?? null;
  const activeGroup = activeDayKey ? groupsByKey.get(activeDayKey) : undefined;
  const monthCells = useMemo(() => buildMonthGrid(cursor.year, cursor.month), [cursor.year, cursor.month]);

  if (!open) return null;

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/40 sm:bg-transparent" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Elegir día de noticias"
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-in absolute inset-x-0 bottom-0 rounded-t-2xl bg-[var(--paper-elevated)] px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:inset-x-auto sm:top-14 sm:right-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))] sm:bottom-auto sm:w-80 sm:rounded-xl sm:border sm:border-[var(--line)] sm:p-4 sm:shadow-lg"
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <h2 className="font-editorial text-2xl leading-none text-[var(--ink)]">Elegir día</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar calendario"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-soft)] transition-colors hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Accesos rápidos a los días con noticias */}
        {quickDays.length > 0 && (
          <div className="grid grid-cols-2 gap-2 pb-4">
            {quickDays.map((group) => {
              const isSelected = group.dateKey === activeDayKey;
              const badge = shortDayBadge(group.dateKey, todayKey);
              const dateText = compactDate(group.dateKey);
              return (
                <button
                  key={group.dateKey}
                  type="button"
                  onClick={() => onSelectEdition(group.primary.id)}
                  aria-pressed={isSelected}
                  className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70 text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink-soft)]'
                  }`}
                >
                  <span className="text-sm font-semibold leading-tight">
                    {badge}
                    {badge !== dateText && (
                      <span className="ml-1 font-normal text-[var(--ink-soft)]">· {dateText}</span>
                    )}
                  </span>
                  <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[var(--ink-soft)]">
                    {group.primary.mode === 'antigravity' ? (
                      <>
                        <Sparkles className="h-3 w-3 text-[var(--ok)]" aria-hidden="true" />
                        <span>Con resúmenes</span>
                      </>
                    ) : (
                      <span>{group.primary.itemCount ?? 0} titulares</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Mini calendario mensual */}
        <div className="border-t border-[var(--line)] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Mes anterior"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-soft)] transition-colors hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-[var(--ink)]">
              {formatMonthYear(cursor.year, cursor.month)}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Mes siguiente"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-soft)] transition-colors hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-semibold text-[var(--ink-soft)]">
            {WEEKDAYS.map((day) => (
              <span key={day} className="py-1">
                {day}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1 text-center">
            {monthCells.map((cell) => {
              const group = groupsByKey.get(cell.dateKey);
              const isSelected = cell.dateKey === activeDayKey;
              const hasEdition = Boolean(group);

              if (!hasEdition) {
                return (
                  <span
                    key={cell.dateKey}
                    aria-disabled="true"
                    className={`mx-auto flex h-9 w-9 cursor-default items-center justify-center rounded-full text-xs tabular-nums ${
                      cell.inMonth ? 'text-[var(--ink-soft)]/35' : 'text-[var(--ink-soft)]/20'
                    }`}
                  >
                    {cell.day}
                  </span>
                );
              }

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => onSelectEdition(group!.primary.id)}
                  aria-label={accessibleEditionDate(cell.dateKey)}
                  aria-pressed={isSelected}
                  className={`relative mx-auto flex h-9 w-9 flex-col items-center justify-center rounded-full text-xs tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent)] font-bold text-[var(--accent-ink)]'
                      : cell.inMonth
                        ? 'font-semibold text-[var(--ink)] hover:bg-[var(--accent-soft)]'
                        : 'font-medium text-[var(--ink-soft)] hover:bg-[var(--paper-muted)]'
                  }`}
                >
                  <span>{cell.day}</span>
                  {!isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--accent)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selector si hay más de una edición el mismo día */}
        {activeGroup && activeGroup.editions.length > 1 && (
          <div className="mt-3 border-t border-[var(--line)] pt-3">
            <p className="mb-1.5 text-[11px] font-semibold text-[var(--ink-soft)]">
              Ediciones de este día
            </p>
            <div className="flex flex-wrap gap-1.5">
              {activeGroup.editions.map((ed, idx) => {
                const current = ed.id === activeEdition?.id;
                return (
                  <button
                    key={ed.id}
                    type="button"
                    onClick={() => onSelectEdition(ed.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      current
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--paper)] text-[var(--ink-soft)] hover:text-[var(--ink)]'
                    }`}
                  >
                    #{idx + 1} · {ed.mode === 'antigravity' ? 'Curada' : 'Titulares'}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-3 border-t border-[var(--line)] pt-2.5 text-center">
          <button
            type="button"
            onClick={onOpenHistory}
            className="min-h-9 text-xs font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
          >
            Ver historial completo →
          </button>
        </div>
      </div>
    </div>
  );
}
