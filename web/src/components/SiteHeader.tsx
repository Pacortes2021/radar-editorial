import { useEffect, useRef } from 'react';
import { Bookmark, CalendarDays, Ellipsis, Loader2, Newspaper, RefreshCw, Search } from 'lucide-react';
import type { SectionId } from '../../../shared/types';
import { SECTION_META } from '../lib/sections';

export type TabId = 'portada' | 'guardadas' | 'personalizar' | 'historial';
/** Qué se ve dentro de la portada: la portada misma, una sección o los videos. */
export type FrontView = 'portada' | 'videos' | SectionId;

interface SiteHeaderProps {
  tab: TabId;
  view: FrontView;
  sections: SectionId[];
  hasVideos: boolean;
  todayLabel: string;
  savedCount: number;
  collecting: boolean;
  menuOpen: boolean;
  calendarOpen: boolean;
  activeDayLabel: string | null;
  isPastEdition: boolean;
  onSelectView: (view: FrontView) => void;
  onSelectTab: (tab: TabId) => void;
  onSearch: () => void;
  onCollect: () => void;
  onToggleCalendar: () => void;
  onToggleMenu: () => void;
}

export function SiteHeader({
  tab,
  view,
  sections,
  hasVideos,
  todayLabel,
  savedCount,
  collecting,
  menuOpen,
  calendarOpen,
  activeDayLabel,
  isPastEdition,
  onSelectView,
  onSelectTab,
  onSearch,
  onCollect,
  onToggleCalendar,
  onToggleMenu,
}: SiteHeaderProps) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  // En el celular la barra se desliza: deja a la vista la sección en la que estás.
  useEffect(() => {
    const bar = barRef.current;
    const active = activeRef.current;
    if (!bar) return;
    bar.scrollLeft = active ? active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2 : 0;
  }, [tab, view, sections.length]);

  const views: Array<{ id: FrontView; label: string }> = [
    { id: 'portada', label: 'Portada' },
    ...sections.map((id) => ({ id, label: SECTION_META[id].shortLabel })),
    ...(hasVideos ? [{ id: 'videos' as const, label: 'Videos' }] : []),
  ];
  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'guardadas', label: savedCount > 0 ? `Guardadas (${savedCount})` : 'Guardadas' },
    { id: 'historial', label: 'Historial' },
    { id: 'personalizar', label: 'Personalizar' },
  ];

  return (
    // En el celular la fila del nombre se va al bajar y queda fija solo la barra de secciones.
    <header className="sticky -top-14 z-30 border-b border-[var(--line)] bg-[var(--paper)] sm:top-0">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] sm:h-9 sm:w-9">
            <Newspaper className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="font-editorial text-[1.35rem] leading-none text-[var(--ink)] sm:text-[1.75rem]">
              <button type="button" onClick={() => onSelectView('portada')} title="Ir a la portada">
                Radar Editorial
              </button>
            </h1>
            <p className="truncate text-xs text-[var(--ink-soft)]">{todayLabel}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <nav aria-label="Tu diario" className="mr-1 hidden items-center md:flex">
            {tabs.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={tab === id ? 'page' : undefined}
                className={`h-10 px-2.5 text-sm font-medium underline-offset-[6px] transition-colors ${
                  tab === id
                    ? 'text-[var(--ink)] underline decoration-[var(--accent)] decoration-2'
                    : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <button
            type="button"
            onClick={onSearch}
            title="Buscar en todas tus ediciones y notas (⌘K)"
            className="hidden h-10 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] px-3 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink-soft)] sm:inline-flex"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            Buscar
            <kbd className="hidden font-sans text-xs text-[var(--ink-soft)] lg:inline">⌘K</kbd>
          </button>
          <button
            type="button"
            data-calendar-trigger
            onClick={onToggleCalendar}
            aria-expanded={calendarOpen}
            aria-label={activeDayLabel ? `Elegir día (viendo ${activeDayLabel})` : 'Elegir día de noticias'}
            title="Elegir día de noticias"
            className={`inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors sm:h-10 sm:px-3 ${
              calendarOpen || isPastEdition
                ? 'border-[var(--accent)]/60 bg-[var(--warn-soft)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--paper-elevated)] text-[var(--ink)] hover:border-[var(--ink-soft)]'
            }`}
          >
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className={isPastEdition ? 'inline text-xs sm:text-sm' : 'hidden sm:inline'}>
              {activeDayLabel ?? 'Hoy'}
            </span>
          </button>
          <button
            type="button"
            onClick={onCollect}
            disabled={collecting}
            title="Traer noticias y cotizaciones nuevas"
            className="inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] disabled:cursor-wait sm:h-10"
          >
            {collecting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            )}
            {collecting ? 'Buscando…' : 'Actualizar'}
          </button>
          <button
            type="button"
            data-menu-trigger
            onClick={onToggleMenu}
            aria-expanded={menuOpen}
            aria-label="Más opciones"
            title="Más opciones"
            className="hidden h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-soft)] transition-colors hover:bg-[var(--paper-muted)] hover:text-[var(--ink)] sm:inline-flex"
          >
            <Ellipsis className="h-5 w-5" />
          </button>
        </div>
      </div>

      <nav aria-label="Secciones" className="mx-auto max-w-6xl sm:px-6">
        <div ref={barRef} className="scrollbar-none relative flex overflow-x-auto px-2 sm:-mx-3 sm:px-0">
          {views.map(({ id, label }) => {
            const active = tab === 'portada' && view === id;
            const color = id === 'portada' || id === 'videos' ? 'var(--ink)' : SECTION_META[id].color;
            return (
              <button
                key={id}
                ref={active ? activeRef : undefined}
                type="button"
                onClick={() => onSelectView(id)}
                aria-current={active ? 'page' : undefined}
                style={active ? { borderColor: color } : undefined}
                className={`h-11 shrink-0 border-b-[3px] px-3 text-sm whitespace-nowrap transition-colors sm:h-10 ${
                  active
                    ? 'font-semibold text-[var(--ink)]'
                    : 'border-transparent font-medium text-[var(--ink-soft)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
}

interface MobileTabBarProps {
  tab: TabId;
  savedCount: number;
  menuOpen: boolean;
  onSelectFront: () => void;
  onSelectTab: (tab: TabId) => void;
  onSearch: () => void;
  onToggleMenu: () => void;
}

export function MobileTabBar({
  tab,
  savedCount,
  menuOpen,
  onSelectFront,
  onSelectTab,
  onSearch,
  onToggleMenu,
}: MobileTabBarProps) {
  const inMenu = tab === 'historial' || tab === 'personalizar';
  const buttonClass = (active: boolean) =>
    `flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
      active ? 'text-[var(--accent)]' : 'text-[var(--ink-soft)]'
    }`;

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[var(--line)] bg-[var(--paper-elevated)] px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:hidden"
    >
      <button
        type="button"
        onClick={onSelectFront}
        aria-current={tab === 'portada' ? 'page' : undefined}
        className={buttonClass(tab === 'portada' && !menuOpen)}
      >
        <Newspaper className="h-5 w-5" aria-hidden="true" />
        Portada
      </button>
      <button type="button" onClick={onSearch} className={buttonClass(false)}>
        <Search className="h-5 w-5" aria-hidden="true" />
        Buscar
      </button>
      <button
        type="button"
        onClick={() => onSelectTab('guardadas')}
        aria-current={tab === 'guardadas' ? 'page' : undefined}
        className={buttonClass(tab === 'guardadas' && !menuOpen)}
      >
        <Bookmark className="h-5 w-5" aria-hidden="true" />
        {savedCount > 0 ? `Guardadas (${savedCount})` : 'Guardadas'}
      </button>
      <button
        type="button"
        data-menu-trigger
        onClick={onToggleMenu}
        aria-expanded={menuOpen}
        className={buttonClass(menuOpen || inMenu)}
      >
        <Ellipsis className="h-5 w-5" aria-hidden="true" />
        Más
      </button>
    </nav>
  );
}
