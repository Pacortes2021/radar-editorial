import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, IS_CLOUD_MODE } from './api';
import { AppMenu } from './components/AppMenu';
import { BolsaDashboard } from './components/BolsaDashboard';
import { CalendarPopover } from './components/CalendarPopover';
import { CurateModal } from './components/CurateModal';
import { CustomizeView } from './components/CustomizeView';
import { EditionBar, EditionNotice, FilterToggle, needsNotice } from './components/EditionBar';
import { EditionsHistory } from './components/EditionsHistory';
import { FilterPanel, hasActiveFilters, NO_FILTERS, type FrontFilters } from './components/FilterPanel';
import { FrontClosing } from './components/FrontClosing';
import { FrontPage } from './components/FrontPage';
import { FrontMessage, FrontSkeleton } from './components/FrontStates';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { MobileModal } from './components/MobileModal';
import { ReaderDrawer } from './components/ReaderDrawer';
import { SavedList } from './components/SavedList';
import { MobileTabBar, SiteHeader, type FrontView, type TabId } from './components/SiteHeader';
import { StoryList } from './components/StoryList';
import type { StoryContext } from './components/StoryParts';
import { savedToItem } from './lib/savedNotes';
import { shortDayBadge } from './lib/calendar';
import { buildFrontPage, describeEditionDay, formatDay, matchesQuery, toDateKey, withoutHidden } from './lib/front';
import { SECTION_LIST, SECTION_META } from './lib/sections';
import type {
  ExchangeStatus,
  MarketQuote,
  RadarEdition,
  RadarEditionDetail,
  RadarItem,
  SavedArticle,
  SavedStatus,
  SectionId,
  UserProfile,
} from '../../shared/types';

interface Toast {
  message: string;
  action?: { label: string; run: () => void };
}

interface ReaderState {
  item: RadarItem;
  /** La lista que se estaba viendo al abrir, en su orden. Vacía si se llegó desde el buscador. */
  queue: string[];
}

const THEME_STORAGE_KEY = 'radar-editorial-theme';

function getInitialDarkTheme(): boolean {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  } catch {
    return false;
  }
}

function describeError(err: unknown, fallback: string): string {
  // fetch sin conexión lanza TypeError con un mensaje técnico en inglés.
  if (err instanceof TypeError) {
    return 'No hay conexión con Radar Editorial. Revisa que siga abierto en tu computador y que estés en la misma red Wi-Fi.';
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

/** La app suele quedar abierta de un día para otro: la fecha de hoy tiene que avanzar sola. */
function useTodayKey(): string {
  const [todayKey, setTodayKey] = useState(() => toDateKey(new Date()));
  useEffect(() => {
    const refresh = () => setTodayKey(toDateKey(new Date()));
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return todayKey;
}

function readIds(items: RadarItem[]): ReadonlySet<string> {
  return new Set(items.filter((it) => it.isRead).map((it) => it.id));
}

export default function App() {
  const [tab, setTab] = useState<TabId>('portada');
  const [dark, setDark] = useState<boolean>(getInitialDarkTheme);
  const [editions, setEditions] = useState<RadarEdition[]>([]);
  const [activeEdition, setActiveEdition] = useState<RadarEditionDetail | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [saved, setSaved] = useState<SavedArticle[]>([]);
  const [quotes, setQuotes] = useState<MarketQuote[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeStatus[]>([]);
  const [marketsUpdatedAt, setMarketsUpdatedAt] = useState<string | null>(null);
  const [refreshingMarkets, setRefreshingMarkets] = useState(false);
  const [loading, setLoading] = useState(true);
  const [collecting, setCollecting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [curateOpen, setCurateOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [view, setView] = useState<FrontView>('portada');
  const [filters, setFilters] = useState<FrontFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // "Ocultar leídas" guarda las que estaban leídas al activarlo: así lo que lees ahora
  // no desaparece bajo tus ojos ni rompe anterior/siguiente. null = filtro apagado.
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string> | null>(null);
  const [brokenImages, setBrokenImages] = useState<ReadonlySet<string>>(new Set());
  const [reader, setReader] = useState<ReaderState | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const todayKey = useTodayKey();

  const showToast = useCallback((message: string, action?: Toast['action']) => {
    window.clearTimeout(toastTimerRef.current);
    setToast({ message, action });
    toastTimerRef.current = window.setTimeout(() => setToast(null), action ? 7000 : 3200);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? '';
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCalendarOpen(false);
        setMenuOpen(false);
        setSearchModalOpen((open) => !open);
        return;
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable) {
        e.preventDefault();
        setCalendarOpen(false);
        setMenuOpen(false);
        setSearchModalOpen(true);
        return;
      }

      if (e.key === 'Escape') {
        if (searchModalOpen) {
          setSearchModalOpen(false);
        } else if (calendarOpen) {
          setCalendarOpen(false);
        } else if (menuOpen) {
          setMenuOpen(false);
        } else if (reader) {
          setReader(null);
        } else if (curateOpen) {
          setCurateOpen(false);
        } else if (mobileOpen) {
          setMobileOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchModalOpen, calendarOpen, menuOpen, reader, curateOpen, mobileOpen]);

  const loadMarkets = useCallback(async (force = false) => {
    if (force) setRefreshingMarkets(true);
    try {
      const m = await api.getMarkets(force);
      setQuotes(m.quotes);
      setExchanges(m.exchanges ?? []);
      setMarketsUpdatedAt(m.updatedAt);
    } catch {
      // keep existing quotes silently
    } finally {
      if (force) setRefreshingMarkets(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    void loadMarkets(false);
    const [edRes, profRes, savedRes] = await Promise.allSettled([
      api.listEditions(),
      api.getProfile(),
      api.listSaved(),
    ]);
    if (profRes.status === 'fulfilled') setProfile(profRes.value.profile);
    if (savedRes.status === 'fulfilled') setSaved(savedRes.value.saved);
    try {
      if (edRes.status === 'rejected') throw edRes.reason;
      setEditions(edRes.value.editions);
      if (edRes.value.editions.length > 0) {
        const detail = await api.getEdition(edRes.value.editions[0].id);
        setActiveEdition(detail.edition);
      }
    } catch (err) {
      setLoadError(describeError(err, 'No se pudo cargar tu diario.'));
    } finally {
      setLoading(false);
    }
  }, [loadMarkets]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const items = useMemo(() => activeEdition?.items ?? [], [activeEdition?.items]);
  const savedUrls = useMemo(() => new Set(saved.map((s) => s.url)), [saved]);
  const showImages = profile?.readingPreferences.showImages ?? true;
  const storiesPerSection = profile?.readingPreferences.storiesPerSection ?? 3;

  const front = useMemo(
    () => buildFrontPage(items, SECTION_LIST, storiesPerSection),
    [items, storiesPerSection],
  );
  const visibleFront = useMemo(
    () => (hiddenIds ? withoutHidden(front, hiddenIds) : front),
    [front, hiddenIds],
  );
  const frontRead = front.items.filter((it) => it.isRead).length;
  const frontTotal = front.items.length;

  const filtering = hasActiveFilters(filters);
  const showsFront = view === 'portada' && !filtering;

  const listItems = useMemo(
    () =>
      items.filter((item) => {
        if (view === 'videos' ? item.mediaType !== 'video' : view !== 'portada' && item.section !== view) return false;
        if (filters.media !== 'todo' && item.mediaType !== filters.media) return false;
        if (filters.onlyCurated && !item.summarySimpleEs) return false;
        if (hiddenIds?.has(item.id)) return false;
        return matchesQuery(item, filters.query);
      }),
    [items, view, filters, hiddenIds],
  );

  const shownItems = showsFront ? visibleFront.items : listItems;
  const navSections = SECTION_LIST.filter(
    (id) => profile?.sections[id]?.enabled !== false || items.some((it) => it.section === id),
  );

  const showEdition = (edition: RadarEditionDetail) => {
    setActiveEdition(edition);
    setLoadError(null);
    setHiddenIds((prev) => (prev ? readIds(edition.items) : null));
    setBrokenImages(new Set());
  };

  const selectView = (next: FrontView) => {
    setTab('portada');
    setView(next);
    setFilters(NO_FILTERS);
    setFiltersOpen(false);
    setHiddenIds((prev) => (prev ? readIds(items) : null));
    window.scrollTo({ top: 0 });
  };

  const toggleFilters = () => {
    if (filtersOpen) setFilters(NO_FILTERS);
    setFiltersOpen(!filtersOpen);
  };

  const selectTab = (next: TabId) => {
    setTab(next);
    window.scrollTo({ top: 0 });
  };

  const handleCollect = async () => {
    if (collecting) return;
    setCollecting(true);
    try {
      const { edition, statuses } = await api.collectNow();
      const okCount = statuses.filter((s) => s.ok).length;
      selectView('portada');
      showEdition(edition);
      const list = await api.listEditions();
      setEditions(list.editions);
      void loadMarkets(true);
      showToast(
        IS_CLOUD_MODE
          ? 'Edición y cotizaciones actualizadas.'
          : `Listo: ${edition.items.length.toLocaleString('es-CL')} noticias y videos de ${okCount} fuentes.`,
      );
    } catch (err) {
      showToast(describeError(err, 'No se pudieron traer las noticias. Inténtalo de nuevo.'));
    } finally {
      setCollecting(false);
    }
  };

  const applyRead = useCallback((ids: ReadonlySet<string>, isRead: boolean) => {
    const patch = (it: RadarItem) => (ids.has(it.id) ? { ...it, isRead } : it);
    setActiveEdition((prev) => (prev ? { ...prev, items: prev.items.map(patch) } : prev));
    setReader((prev) => (prev ? { ...prev, item: patch(prev.item) } : prev));
  }, []);

  /** Se ve al instante; si el servidor no lo guarda, vuelve atrás y avisa. */
  const setRead = async (targets: RadarItem[], isRead: boolean) => {
    const changed = targets.filter((it) => it.isRead !== isRead);
    if (changed.length === 0) return;
    applyRead(new Set(changed.map((it) => it.id)), isRead);
    const results = await Promise.allSettled(changed.map((it) => api.setItemRead(it.id, isRead)));
    const failed = changed.filter((_, i) => results[i].status === 'rejected');
    if (failed.length > 0) {
      applyRead(new Set(failed.map((it) => it.id)), !isRead);
      showToast('No pudimos guardar qué noticias leíste. Revisa la conexión con tu computador.');
    }
  };

  const openReader = (item: RadarItem, queue: string[]) => {
    setReader({ item, queue });
    void setRead([item], true);
  };

  /** Una guardada puede venir de una edición antigua: se lee sin lista ni avance de portada. */
  const openSaved = (article: SavedArticle) => setReader({ item: savedToItem(article), queue: [] });

  const handleToggleRead = (item: RadarItem) => void setRead([item], !item.isRead);

  const handleMarkFrontRead = () => {
    const pending = front.items.filter((it) => !it.isRead);
    void setRead(pending, true);
    showToast('Portada marcada como leída.', {
      label: 'Deshacer',
      run: () => void setRead(pending.map((it) => ({ ...it, isRead: true })), false),
    });
  };

  const handleToggleSave = async (item: RadarItem) => {
    try {
      const existing = saved.find((s) => s.url === item.url);
      if (existing) {
        await api.deleteSaved(existing.id);
        setSaved((prev) => prev.filter((s) => s.id !== existing.id));
        showToast('Quitada de tus guardadas.');
        return;
      }
      const { article } = await api.addSaved({
        itemId: item.id,
        section: item.section,
        title: item.titleEs || item.title,
        url: item.url,
        imageUrl: item.imageUrl,
        summarySimpleEs: item.summarySimpleEs || item.rawSnippet,
      });
      setSaved((prev) => [article, ...prev]);
      showToast('Guardada en tu lista.');
    } catch (err) {
      showToast(describeError(err, 'No se pudo cambiar tus guardadas.'));
    }
  };

  const handleFeedback = async (keyword: string, action: 'boost' | 'mute') => {
    const { profile: updated } = await api.sendFeedback(keyword, action);
    setProfile(updated);
    showToast(
      action === 'boost'
        ? `Verás más sobre "${keyword}" en próximas ediciones.`
        : `Bajaremos prioridad de "${keyword}".`,
    );
  };

  const handleSaveProfile = async (next: UserProfile) => {
    const { profile: savedProf } = await api.saveProfile(next);
    setProfile(savedProf);
  };

  const handleAddTopic = async (topic: string, section: SectionId) => {
    const { profile: updated } = await api.addTopic(topic, section);
    setProfile(updated);
    showToast(`Ahora sigues el tema "${topic}". Pulsa "Actualizar" para traerlo.`);
  };

  const handleAddYoutube = async (channel: string, section: SectionId) => {
    try {
      const { profile: updated, channel: resolved } = await api.addYoutubeChannel(channel, section);
      setProfile(updated);
      showToast(`Canal agregado: ${resolved.name}. Pulsa "Actualizar" para ver sus videos.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo agregar el canal.');
      throw err;
    }
  };

  const handleSaveHighlight = async (item: RadarItem, quote: string) => {
    try {
      const { article } = await api.addHighlight({
        itemId: item.id,
        section: item.section,
        title: item.titleEs || item.title,
        url: item.url,
        imageUrl: item.imageUrl,
        summarySimpleEs: item.summarySimpleEs || item.rawSnippet,
        quote,
      });
      setSaved((prev) => {
        const exists = prev.some((s) => s.id === article.id);
        return exists ? prev.map((s) => (s.id === article.id ? article : s)) : [article, ...prev];
      });
      showToast('Frase guardada en tus notas.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo guardar la frase.');
      throw err;
    }
  };

  const handleImportOpml = async (xml: string) => {
    try {
      const { profile: updated, addedCount } = await api.importOpml(xml);
      setProfile(updated);
      showToast(
        addedCount > 0
          ? `Listo: se importaron ${addedCount} fuente${addedCount === 1 ? '' : 's'} nueva${addedCount === 1 ? '' : 's'}.`
          : 'No había fuentes nuevas en ese archivo OPML.',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo importar el archivo OPML.');
      throw err;
    }
  };

  const handleAddTicker = async (symbol: string) => {
    try {
      const res = await api.addWatchlistTicker(symbol);
      setProfile(res.profile);
      await loadMarkets(true);
      showToast(`Acción agregada: ${res.entry.label} (${res.entry.symbol}).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo agregar esa acción.');
      throw err;
    }
  };

  const handleRemoveTicker = async (symbol: string) => {
    const res = await api.removeWatchlistTicker(symbol);
    setProfile(res.profile);
    setQuotes((prev) => prev.filter((q) => q.symbol.toUpperCase() !== symbol.toUpperCase()));
    showToast('Quitada de tu lista de bolsa.');
  };

  const handleSelectEdition = async (id: string) => {
    try {
      const detail = await api.getEdition(id);
      selectView('portada');
      showEdition(detail.edition);
    } catch (err) {
      showToast(describeError(err, 'No se pudo abrir esa edición.'));
    }
  };

  const handleUpdateSaved = async (id: string, patch: { notes?: string; status?: SavedStatus }) => {
    const { article } = await api.updateSaved(id, patch);
    setSaved((prev) => prev.map((s) => (s.id === id ? article : s)));
  };

  const handleDeleteSaved = async (id: string) => {
    await api.deleteSaved(id);
    setSaved((prev) => prev.filter((s) => s.id !== id));
    showToast('Eliminada de guardadas.');
  };

  const story: StoryContext = {
    hasImage: (item) => showImages && Boolean(item.imageUrl) && !brokenImages.has(item.id),
    isSaved: (item) => savedUrls.has(item.url),
    onImageError: (item) => setBrokenImages((prev) => new Set(prev).add(item.id)),
    onOpenReader: (item) =>
      openReader(
        item,
        shownItems.map((it) => it.id),
      ),
    onToggleSave: (item) => {
      // Desde una tarjeta un toque de más borraría las notas; el lector y Guardadas sí preguntan antes.
      if (saved.some((s) => s.url === item.url && s.notes.trim())) {
        showToast('Esta noticia tiene notas tuyas. Quítala desde Guardadas.', {
          label: 'Ver guardadas',
          run: () => selectTab('guardadas'),
        });
        return;
      }
      void handleToggleSave(item);
    },
    onToggleRead: handleToggleRead,
  };

  const readerItem = reader?.item ?? null;
  const readerQueue = reader
    ? reader.queue.flatMap((id) => items.find((it) => it.id === id) ?? [])
    : [];
  const readerIndex = readerQueue.findIndex((it) => it.id === readerItem?.id);
  const stepReader = (offset: number) => {
    const target = readerIndex >= 0 ? readerQueue[readerIndex + offset] : undefined;
    return target && reader ? () => openReader(target, reader.queue) : undefined;
  };

  // Un aviso al terminar la portada, una vez y sin tapar la noticia que se está leyendo.
  const frontDone = frontTotal > 0 && frontRead === frontTotal;
  const wasDoneRef = useRef<{ editionId: string; done: boolean } | null>(null);
  useEffect(() => {
    if (!activeEdition || reader) return;
    const before = wasDoneRef.current;
    wasDoneRef.current = { editionId: activeEdition.id, done: frontDone };
    if (before && before.editionId === activeEdition.id && !before.done && frontDone && !toast) {
      showToast('Estás al día: terminaste la portada.');
    }
  }, [activeEdition, frontDone, reader, toast, showToast]);

  const today = formatDay(todayKey, true);
  const todayLabel = today.charAt(0).toUpperCase() + today.slice(1);
  const editionDay = activeEdition ? describeEditionDay(activeEdition, todayKey) : null;
  const activeDayLabel = activeEdition ? shortDayBadge(activeEdition.dateKey, todayKey) : null;
  const isPastEdition = Boolean(activeEdition && activeEdition.dateKey !== todayKey);
  const isLatest = !activeEdition || editions.length === 0 || editions[0].id === activeEdition.id;

  const listTitle =
    view === 'videos'
      ? 'Videos de tus canales'
      : view !== 'portada'
        ? SECTION_META[view].label
        : 'Resultados en esta edición';
  const listCount = `${listItems.length.toLocaleString('es-CL')} ${
    view === 'videos' ? (listItems.length === 1 ? 'video' : 'videos') : listItems.length === 1 ? 'noticia' : 'noticias'
  }`;
  const showsDashboard = view === 'bolsa' && !filtering;

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      <SiteHeader
        tab={tab}
        view={view}
        sections={navSections}
        hasVideos={items.some((it) => it.mediaType === 'video')}
        todayLabel={todayLabel}
        savedCount={saved.length}
        collecting={collecting}
        menuOpen={menuOpen}
        calendarOpen={calendarOpen}
        activeDayLabel={activeDayLabel}
        isPastEdition={isPastEdition}
        onSelectView={selectView}
        onSelectTab={selectTab}
        onSearch={() => {
          setCalendarOpen(false);
          setMenuOpen(false);
          setSearchModalOpen(true);
        }}
        onCollect={() => void handleCollect()}
        onToggleCalendar={() => {
          setMenuOpen(false);
          setCalendarOpen((open) => !open);
        }}
        onToggleMenu={() => {
          setCalendarOpen(false);
          setMenuOpen((open) => !open);
        }}
      />

      <main className="mx-auto max-w-6xl px-4 pt-3 pb-28 sm:px-6 sm:pt-4 sm:pb-12">
        {loading ? (
          <FrontSkeleton />
        ) : tab === 'portada' ? (
          activeEdition && editionDay ? (
            <div className="flex flex-col gap-10">
              <div className="-mb-9 space-y-1 sm:-mb-7">
                <EditionNotice
                  day={editionDay}
                  isLatest={isLatest}
                  todayLabel={formatDay(todayKey)}
                  collecting={collecting}
                  onCollect={() => void handleCollect()}
                  onGoToLatest={() => void handleSelectEdition(editions[0].id)}
                />
                {view === 'portada' ? (
                  <EditionBar
                    edition={activeEdition}
                    day={editionDay}
                    dayShown={needsNotice(editionDay, isLatest)}
                    read={frontRead}
                    total={frontTotal}
                    filtersOpen={filtersOpen}
                    hidingRead={hiddenIds !== null}
                    onToggleFilters={toggleFilters}
                    onCurate={() => setCurateOpen(true)}
                  />
                ) : (
                  <div className="flex items-end justify-between gap-4 pt-2">
                    <div>
                      <h2 className="font-editorial text-3xl leading-tight text-[var(--ink)] sm:text-5xl">{listTitle}</h2>
                      {!showsDashboard && (
                        <p role="status" className="mt-0.5 text-sm text-[var(--ink-soft)] tabular-nums">
                          {listCount}
                        </p>
                      )}
                    </div>
                    <FilterToggle open={filtersOpen} hidingRead={hiddenIds !== null} onToggle={toggleFilters} />
                  </div>
                )}
                {filtersOpen && (
                  <FilterPanel
                    filters={filters}
                    onChange={setFilters}
                    hideRead={hiddenIds !== null}
                    onHideReadChange={(hide) => setHiddenIds(hide ? readIds(items) : null)}
                    showMedia={view !== 'videos'}
                    showCurated={(activeEdition.curatedCount ?? 0) > 0}
                  />
                )}
              </div>

              {items.length === 0 ? (
                <FrontMessage
                  title="Esta edición llegó vacía"
                  action={{
                    label: 'Buscar de nuevo',
                    busyLabel: 'Buscando noticias…',
                    busy: collecting,
                    run: () => void handleCollect(),
                  }}
                >
                  Ninguna de tus fuentes respondió. Suele pasar cuando el computador está sin internet.
                </FrontMessage>
              ) : showsFront ? (
                <>
                  <FrontPage
                    edition={activeEdition}
                    front={visibleFront}
                    story={story}
                    quotes={quotes}
                    exchanges={exchanges}
                    onOpenSection={selectView}
                  />
                  <FrontClosing
                    read={frontRead}
                    total={frontTotal}
                    unread={navSections.map((id) => ({
                      id,
                      count: items.filter((it) => it.section === id && !it.isRead).length,
                    }))}
                    onMarkAllRead={handleMarkFrontRead}
                    onOpenSection={selectView}
                  />
                </>
              ) : (
                <>
                  {showsDashboard && (
                    <BolsaDashboard
                      quotes={quotes}
                      exchanges={exchanges}
                      updatedAt={marketsUpdatedAt}
                      refreshing={refreshingMarkets}
                      onRefresh={() => loadMarkets(true)}
                      onAddTicker={handleAddTicker}
                      onRemoveTicker={handleRemoveTicker}
                    />
                  )}
                  <section aria-label={listTitle} className="space-y-4">
                    {view === 'portada' && (
                      <div>
                        <h2 className="font-editorial text-3xl leading-tight text-[var(--ink)]">{listTitle}</h2>
                        <p role="status" className="mt-0.5 text-sm text-[var(--ink-soft)] tabular-nums">
                          {listCount}
                        </p>
                      </div>
                    )}
                    {showsDashboard && (
                      <div>
                        <h3 className="font-editorial text-3xl leading-tight text-[var(--ink)]">Noticias de la bolsa</h3>
                        <p className="mt-0.5 text-sm text-[var(--ink-soft)] tabular-nums">{listCount}</p>
                      </div>
                    )}
                    {listItems.length > 0 ? (
                      <StoryList
                        items={listItems}
                        story={story}
                        section={!filtering && view !== 'portada' && view !== 'videos' ? view : undefined}
                        videos={view === 'videos'}
                      />
                    ) : (
                      <p className="max-w-xl py-6 text-[15px] leading-relaxed text-[var(--ink-soft)]">
                        {filtering
                          ? 'Ninguna noticia de esta edición calza con esos filtros. Prueba con menos palabras o busca en los días anteriores.'
                          : hiddenIds
                            ? 'Ya leíste todo lo que había aquí. Desactiva "Ocultar leídas" para volver a verlo.'
                            : 'Esta edición no trae noticias en esta sección.'}
                      </p>
                    )}
                    {filtering && listItems.length === 0 && (
                      <div className="flex flex-wrap gap-x-6 text-sm font-semibold text-[var(--accent)]">
                        <button
                          type="button"
                          onClick={() => setFilters(NO_FILTERS)}
                          className="min-h-11 underline-offset-4 hover:underline"
                        >
                          Quitar filtros
                        </button>
                        <button
                          type="button"
                          onClick={() => setSearchModalOpen(true)}
                          className="min-h-11 underline-offset-4 hover:underline"
                        >
                          Buscar en todas tus ediciones
                        </button>
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          ) : loadError ? (
            <FrontMessage
              title="No pudimos cargar tu diario"
              action={{ label: 'Reintentar', busyLabel: 'Cargando…', busy: loading, run: () => void loadAll() }}
            >
              {loadError} Tus ediciones y guardadas no se pierden.
            </FrontMessage>
          ) : (
            <FrontMessage
              title="Tu primera portada"
              action={{
                label: 'Traer noticias de hoy',
                busyLabel: 'Buscando noticias…',
                busy: collecting,
                run: () => void handleCollect(),
              }}
            >
              Todavía no hay ediciones. Reúne las noticias de tus medios y canales en una portada.
            </FrontMessage>
          )
        ) : tab === 'guardadas' ? (
          <SavedList
            saved={saved}
            onUpdate={handleUpdateSaved}
            onDelete={handleDeleteSaved}
            onOpen={openSaved}
          />
        ) : tab === 'historial' ? (
          <EditionsHistory
            editions={editions}
            activeId={activeEdition?.id ?? null}
            onSelect={handleSelectEdition}
          />
        ) : profile ? (
          <CustomizeView
            profile={profile}
            onSave={handleSaveProfile}
            onAddTopic={handleAddTopic}
            onAddYoutube={handleAddYoutube}
            onImportOpml={handleImportOpml}
          />
        ) : (
          <FrontMessage
            title="No pudimos cargar tus preferencias"
            action={{ label: 'Reintentar', busyLabel: 'Cargando…', busy: loading, run: () => void loadAll() }}
          >
            Revisa que Radar Editorial siga abierto en tu computador y que estés en la misma red Wi-Fi.
          </FrontMessage>
        )}
      </main>

      <MobileTabBar
        tab={tab}
        savedCount={saved.length}
        menuOpen={menuOpen}
        onSelectFront={() => selectView('portada')}
        onSelectTab={selectTab}
        onSearch={() => setSearchModalOpen(true)}
        onToggleMenu={() => setMenuOpen((open) => !open)}
      />

      <CalendarPopover
        open={calendarOpen}
        editions={editions}
        activeEdition={activeEdition}
        todayKey={todayKey}
        onSelectEdition={(id) => {
          setCalendarOpen(false);
          void handleSelectEdition(id);
        }}
        onOpenHistory={() => {
          setCalendarOpen(false);
          selectTab('historial');
        }}
        onClose={() => setCalendarOpen(false)}
      />

      <AppMenu
        open={menuOpen}
        dark={dark}
        onClose={() => setMenuOpen(false)}
        onSelectTab={selectTab}
        onCurate={() => setCurateOpen(true)}
        onOpenMobile={() => setMobileOpen(true)}
        onToggleTheme={() => setDark((d) => !d)}
      />

      <ReaderDrawer
        item={readerItem}
        isSaved={readerItem ? savedUrls.has(readerItem.url) : false}
        onClose={() => setReader(null)}
        onToggleSave={handleToggleSave}
        onToggleRead={handleToggleRead}
        onFeedback={handleFeedback}
        onSaveHighlight={handleSaveHighlight}
        onPrev={stepReader(-1)}
        onNext={stepReader(1)}
        positionLabel={readerIndex >= 0 ? `${readerIndex + 1} de ${readerQueue.length}` : undefined}
      />

      <GlobalSearchModal
        open={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onOpenItem={(it) => openReader(it, [])}
        onOpenSaved={(article) => {
          selectTab('guardadas');
          openSaved(article);
        }}
      />

      <CurateModal open={curateOpen} onClose={() => setCurateOpen(false)} />
      <MobileModal open={mobileOpen} onClose={() => setMobileOpen(false)} />

      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex justify-center sm:bottom-6">
        {toast && (
          <div className="pointer-events-auto flex min-h-11 items-center gap-4 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-medium text-[var(--paper)] shadow-lg">
            {toast.message}
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.run();
                  setToast(null);
                }}
                className="min-h-11 shrink-0 font-semibold underline underline-offset-4"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
