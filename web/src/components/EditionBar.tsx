import { Check, ListFilter, Loader2, RefreshCw } from 'lucide-react';
import type { RadarEditionDetail } from '../../../shared/types';
import type { EditionDay } from '../lib/front';

interface EditionNoticeProps {
  day: EditionDay;
  isLatest: boolean;
  todayLabel: string;
  collecting: boolean;
  onCollect: () => void;
  onGoToLatest: () => void;
}

/** Avisa cuando lo que se lee no es de hoy, o cuando ya hay algo más nuevo. */
export function needsNotice(day: EditionDay, isLatest: boolean): boolean {
  return !isLatest || day.daysAgo !== 0;
}

export function EditionNotice({
  day,
  isLatest,
  todayLabel,
  collecting,
  onCollect,
  onGoToLatest,
}: EditionNoticeProps) {
  if (!needsNotice(day, isLatest)) return null;
  return (
    <div className="flex items-center justify-between gap-4 rounded-md bg-[var(--warn-soft)] px-3.5 py-1 sm:px-4">
      <p className="min-w-0 py-1 text-sm leading-snug text-[var(--ink)]">
        {isLatest ? (
          <>
            <strong className="font-semibold">Noticias {day.phrase}.</strong>{' '}
            <span className="hidden sm:inline">Hoy es {todayLabel}.</span>
          </>
        ) : (
          <>
            <strong className="font-semibold">Estás leyendo una edición anterior,</strong> {day.phrase}.
          </>
        )}
      </p>
      <button
        type="button"
        onClick={isLatest ? onCollect : onGoToLatest}
        disabled={collecting}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold text-[var(--accent)] underline-offset-4 hover:underline disabled:cursor-wait sm:min-h-9"
      >
        {isLatest &&
          (collecting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          ))}
        {!isLatest ? 'Ir a la más nueva' : collecting ? 'Buscando…' : 'Traer las de hoy'}
      </button>
    </div>
  );
}

interface EditionBarProps {
  edition: RadarEditionDetail;
  day: EditionDay;
  /** El aviso de arriba ya dijo de qué día es. */
  dayShown: boolean;
  read: number;
  total: number;
  filtersOpen: boolean;
  hidingRead: boolean;
  onToggleFilters: () => void;
  onCurate: () => void;
}

export function EditionBar({
  edition,
  day,
  dayShown,
  read,
  total,
  filtersOpen,
  hidingRead,
  onToggleFilters,
  onCurate,
}: EditionBarProps) {
  // El título automático solo repite la fecha; uno escrito al curar sí aporta.
  const hasOwnTitle = !/^edición del /i.test(edition.title);
  const title = hasOwnTitle ? edition.title : dayShown ? null : `Edición ${day.phrase}`;
  const count = `${edition.items.length.toLocaleString('es-CL')} noticias`;
  const done = total > 0 && read >= total;

  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-5">
      <p className="hidden text-sm text-[var(--ink-soft)] sm:block">
        {title && <span className="font-semibold text-[var(--ink)]">{title} · </span>}
        <span>{title ? count : `${count} en esta edición`}</span>
        {(edition.curatedCount ?? 0) === 0 && (
          <>
            <span> · </span>
            <button
              type="button"
              onClick={onCurate}
              className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Agregar resúmenes
            </button>
          </>
        )}
      </p>
      <div className="flex flex-1 items-center justify-between gap-5 sm:flex-none">
        {total > 0 && (
          <p className="flex items-center gap-2.5 text-sm text-[var(--ink-soft)] tabular-nums">
            {done ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ok)]">
                <Check className="h-4 w-4" aria-hidden="true" />
                Estás al día
              </span>
            ) : (
              <>
                <span className="h-1 w-16 overflow-hidden rounded-full bg-[var(--line)]" aria-hidden="true">
                  <span
                    style={{ width: `${(read / total) * 100}%` }}
                    className="block h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                  />
                </span>
                {read === 0 ? `${total} noticias en portada` : `Llevas ${read} de ${total}`}
              </>
            )}
          </p>
        )}
        <FilterToggle open={filtersOpen} hidingRead={hidingRead} onToggle={onToggleFilters} />
      </div>
    </div>
  );
}

interface FilterToggleProps {
  open: boolean;
  /** Único filtro que sigue activo con el panel cerrado: hay que decirlo. */
  hidingRead: boolean;
  onToggle: () => void;
}

export function FilterToggle({ open, hidingRead, onToggle }: FilterToggleProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls="filtros"
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-[var(--ink)] underline-offset-4 hover:underline"
    >
      <ListFilter className="h-4 w-4" aria-hidden="true" />
      {open ? 'Cerrar filtros' : hidingRead ? 'Leídas ocultas' : 'Filtrar'}
    </button>
  );
}
