import type { RadarEdition } from '../../../shared/types';
import { formatDay, toDateKey } from './front';

export interface EditionDayGroup {
  dateKey: string;
  primary: RadarEdition;
  editions: RadarEdition[];
}

export interface CalendarDayCell {
  dateKey: string;
  day: number;
  inMonth: boolean;
}

function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

/** Agrupa ediciones por día, del más reciente al más antiguo, priorizando la curada como principal. */
export function groupEditionsByDay(editions: RadarEdition[]): EditionDayGroup[] {
  const byDay = new Map<string, RadarEdition[]>();
  for (const ed of editions) {
    const list = byDay.get(ed.dateKey);
    if (list) list.push(ed);
    else byDay.set(ed.dateKey, [ed]);
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, list]) => {
      const sorted = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const primary = sorted.find((ed) => ed.mode === 'antigravity') ?? sorted[0];
      return { dateKey, primary, editions: sorted };
    });
}

/** Etiqueta corta para el botón de la cabecera: "Hoy", "Ayer" o "29 dic". */
export function shortDayBadge(dateKey: string, todayKey: string): string {
  const daysAgo = Math.round(
    (parseDateKey(todayKey).getTime() - parseDateKey(dateKey).getTime()) / 86_400_000,
  );
  if (daysAgo === 0) return 'Hoy';
  if (daysAgo === 1) return 'Ayer';
  const date = parseDateKey(dateKey);
  return date.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace(/\.$/, '');
}

/** Fecha compacta para chips: "1 ene", "31 dic". */
export function compactDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return date.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace(/\.$/, '');
}

/** "Enero 2027", "Diciembre 2026". */
export function formatMonthYear(year: number, monthIndex: number): string {
  const raw = new Date(year, monthIndex, 1).toLocaleDateString('es-CL', {
    month: 'long',
    year: 'numeric',
  });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Grilla mensual empezando en lunes (L M X J V S D), con 35 o 42 celdas. */
export function buildMonthGrid(year: number, monthIndex: number): CalendarDayCell[] {
  const first = new Date(year, monthIndex, 1);
  // getDay(): 0 = domingo ... 6 = sábado -> lunes = 0 ... domingo = 6
  const startOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const cellDate = new Date(year, monthIndex, 1 - startOffset + i);
    cells.push({
      dateKey: toDateKey(cellDate),
      day: cellDate.getDate(),
      inMonth: cellDate.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function accessibleEditionDate(dateKey: string): string {
  return `Abrir edición del ${formatDay(dateKey)}`;
}
