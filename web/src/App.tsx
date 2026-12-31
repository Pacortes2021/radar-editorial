import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Headphones,
  History,
  Loader2,
  Moon,
  Newspaper,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
} from 'lucide-react';
import { api } from './api';
import { MarketStrip } from './components/MarketStrip';
import { BolsaDashboard } from './components/BolsaDashboard';
import { BriefingBar } from './components/BriefingBar';
import { HeroStory } from './components/HeroStory';
import { NewsCard } from './components/NewsCard';
import { ReaderDrawer } from './components/ReaderDrawer';
import { CustomizeView } from './components/CustomizeView';
import { SavedList } from './components/SavedList';
import { EditionsHistory } from './components/EditionsHistory';
import { CurateModal } from './components/CurateModal';
import { MobileModal } from './components/MobileModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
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

type TabId = 'portada' | 'guardadas' | 'personalizar' | 'historial';
type MediaFilter = 'todo' | 'article' | 'video';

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
  const [curateOpen, setCurateOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [selectedSection, setSelectedSection] = useState<SectionId | 'todas'>('todas');
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('todo');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyCurated, setOnlyCurated] = useState(false);
  const [hideRead, setHideRead] = useState(false);
  const [readerItem, setReaderItem] = useState<RadarItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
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
        setSearchModalOpen((open) => !open);
        return;
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable) {
        e.preventDefault();
        setSearchModalOpen(true);
        return;
      }

      if (e.key === 'Escape') {
        if (searchModalOpen) {
          setSearchModalOpen(false);
        } else if (readerItem) {
          setReaderItem(null);
        } else if (curateOpen) {
          setCurateOpen(false);
        } else if (mobileOpen) {
          setMobileOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchModalOpen, readerItem, curateOpen, mobileOpen]);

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
    try {
      const [edRes, profRes, savedRes] = await Promise.all([
        api.listEditions(),
        api.getProfile(),
        api.listSaved(),
      ]);
      setEditions(edRes.editions);
      setProfile(profRes.profile);
      setSaved(savedRes.saved);
      if (edRes.editions.length > 0) {
        const detail = await api.getEdition(edRes.editions[0].id);
        setActiveEdition(detail.edition);
      }
      void loadMarkets(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo cargar tu diario.');
    } finally {
      setLoading(false);
    }
  }, [loadMarkets, showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const savedUrls = useMemo(() => new Set(saved.map((s) => s.url)), [saved]);
  const showImages = profile?.readingPreferences.showImages ?? true;
  const totalItemsCount = activeEdition?.items.length ?? 0;
  const readItemsCount = useMemo(
    () => (activeEdition?.items ?? []).filter((it) => it.isRead).length,
    [activeEdition?.items],
  );
  const readPercent = totalItemsCount > 0 ? Math.round((readItemsCount / totalItemsCount) * 100) : 0;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (activeEdition?.items ?? []).filter((item) => {
      if (selectedSection !== 'todas' && item.section !== selectedSection) return false;
      if (mediaFilter !== 'todo' && item.mediaType !== mediaFilter) return false;
      if (onlyCurated && !item.summarySimpleEs) return false;
      if (hideRead && item.isRead) return false;
      if (q) {
        const hay = `${item.titleEs ?? ''} ${item.title} ${item.summarySimpleEs ?? ''} ${item.rawSnippet} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeEdition?.items, selectedSection, mediaFilter, onlyCurated, hideRead, searchQuery]);

  const heroStory = useMemo(() => {
    if (selectedSection !== 'todas' || mediaFilter !== 'todo' || searchQuery.trim()) return null;
    return filteredItems.find((i) => i.isFeatured) ?? filteredItems[0] ?? null;
  }, [filteredItems, selectedSection, mediaFilter, searchQuery]);

  const listItems = useMemo(() => {
    if (!heroStory) return filteredItems;
    return filteredItems.filter((i) => i.id !== heroStory.id);
  }, [filteredItems, heroStory]);

  const handleCollect = async () => {
    setCollecting(true);
    try {
      const { edition, statuses } = await api.collectNow();
      const okCount = statuses.filter((s) => s.ok).length;
      setActiveEdition(edition);
      const list = await api.listEditions();
      setEditions(list.editions);
      setSelectedSection('todas');
      setMediaFilter('todo');
      setTab('portada');
      void loadMarkets(true);
      showToast(`Listo: ${edition.items.length} noticias, reportes y videos de ${okCount} fuentes.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al actualizar noticias.');
    } finally {
      setCollecting(false);
    }
  };

  const handleToggleSave = async (item: RadarItem) => {
    if (savedUrls.has(item.url)) {
      const existing = saved.find((s) => s.url === item.url);
      if (existing) {
        await api.deleteSaved(existing.id);
        setSaved((prev) => prev.filter((s) => s.id !== existing.id));
        showToast('Quitada de tus guardadas.');
      }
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
  };

  const handleToggleRead = async (item: RadarItem) => {
    const nextRead = !item.isRead;
    const { item: updated } = await api.setItemRead(item.id, nextRead);
    setActiveEdition((prev) =>
      prev ? { ...prev, items: prev.items.map((it) => (it.id === item.id ? updated : it)) } : prev,
    );
    if (readerItem?.id === item.id) setReaderItem(updated);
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
    showToast('Preferencias guardadas.');
  };

  const handleAddTopic = async (topic: string, section: SectionId) => {
    const { profile: updated } = await api.addTopic(topic, section);
    setProfile(updated);
    showToast(`Ahora sigues el tema "${topic}". Pulsa "Actualizar noticias" para traerlo.`);
  };

  const handleAddYoutube = async (channel: string, section: SectionId) => {
    try {
      const { profile: updated, channel: resolved } = await api.addYoutubeChannel(channel, section);
      setProfile(updated);
      showToast(`Canal agregado: ${resolved.name}. Pulsa "Actualizar noticias" para ver sus videos.`);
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
    showToast(`Quitada ${symbol} de tu Watchlist.`);
  };

  const handleSelectEdition = async (id: string) => {
    const detail = await api.getEdition(id);
    setActiveEdition(detail.edition);
    setSelectedSection('todas');
    setMediaFilter('todo');
    setTab('portada');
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

  const jumpToSection = (sec: SectionId) => {
    setSelectedSection(sec);
    setMediaFilter('todo');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const todayPretty = (() => {
    const raw = new Date().toLocaleDateString('es-CL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  })();

  const navTabs = [
    { id: 'portada' as TabId, label: 'Portada', fullLabel: 'Portada y Secciones', icon: Newspaper },
    { id: 'guardadas' as TabId, label: 'Guardadas', fullLabel: `Guardadas (${saved.length})`, icon: Bookmark },
    { id: 'personalizar' as TabId, label: 'Ajustes', fullLabel: 'Personalizar Diario', icon: SlidersHorizontal },
    { id: 'historial' as TabId, label: 'Historial', fullLabel: 'Historial', icon: History },
  ];

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      {/* Masthead */}
      <header className="sticky top-0 z-30 bg-[var(--paper)]/94 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] shadow-sm sm:h-10 sm:w-10">
              <Newspaper className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-editorial truncate text-2xl leading-none tracking-tight text-[var(--ink)] sm:text-3xl">
                Radar Editorial
              </h1>
              <p className="mt-0.5 truncate text-[11px] text-[var(--ink-soft)]">
                {todayPretty} · Tu diario personal sin ruido
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              aria-label="Buscar en todo tu diario"
              title="Buscar en tus ediciones y notas (⌘K)"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-2.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:px-3"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Buscar</span>
              <kbd className="hidden rounded border border-[var(--line)] bg-[var(--paper)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-soft)] md:inline-block">
                ⌘K
              </kbd>
            </button>

            <span
              title="Definiremos el formato de podcast y las voces en la Fase 2"
              className="hidden items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--paper-muted)]/70 px-3 py-1.5 text-[11px] font-medium text-[var(--ink-soft)] lg:inline-flex"
            >
              <Headphones className="h-3.5 w-3.5" />
              <span>Audio · Fase 2</span>
            </span>

            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir en tu celular con código QR"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-2.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] sm:px-3"
              title="Abrir en tu celular con código QR"
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Celular / QR</span>
            </button>

            <button
              type="button"
              onClick={() => setCurateOpen(true)}
              className="hidden h-9 items-center gap-1.5 rounded-xl border border-[var(--ok)]/40 bg-[var(--ok-soft)] px-3 text-xs font-semibold text-[var(--ok)] transition hover:opacity-85 md:inline-flex"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Curar con Antigravity</span>
            </button>

            <button
              type="button"
              onClick={handleCollect}
              disabled={collecting}
              aria-label="Actualizar noticias y cotizaciones"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-2.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60 sm:px-3"
              title="Actualizar noticias y cotizaciones"
            >
              {collecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Actualizar noticias</span>
            </button>

            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label="Cambiar modo claro u oscuro"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] text-[var(--ink-soft)] transition hover:text-[var(--ink)]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Desktop navigation + reading progress pill */}
        <nav className="mx-auto hidden max-w-6xl items-center justify-between gap-3 px-6 pb-2.5 sm:flex">
          <div className="flex items-center gap-1">
            {navTabs.map(({ id, fullLabel, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  tab === id
                    ? 'bg-[var(--ink)] text-[var(--paper)]'
                    : 'text-[var(--ink-soft)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{fullLabel}</span>
              </button>
            ))}
          </div>

          {totalItemsCount > 0 && (
            <div
              aria-label={`Progreso de lectura: ${readItemsCount} de ${totalItemsCount} noticias leídas`}
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-1 text-[11px] font-semibold tabular-nums text-[var(--ink-soft)]"
            >
              <span>
                Leídas {readItemsCount}/{totalItemsCount}
              </span>
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--paper-muted)]">
                <span
                  style={{ width: `${readPercent}%` }}
                  className="block h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                />
              </span>
            </div>
          )}
        </nav>

        {/* Mobile reading progress pill */}
        {totalItemsCount > 0 && (
          <div className="flex items-center justify-between gap-2 px-4 pb-2 sm:hidden">
            <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
              Edición de hoy
            </span>
            <div
              aria-label={`Progreso de lectura: ${readItemsCount} de ${totalItemsCount} noticias leídas`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--paper-elevated)] px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--ink-soft)]"
            >
              <span>
                Leídas {readItemsCount}/{totalItemsCount}
              </span>
              <span className="h-1.5 w-12 overflow-hidden rounded-full bg-[var(--paper-muted)]">
                <span
                  style={{ width: `${readPercent}%` }}
                  className="block h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                />
              </span>
            </div>
          </div>
        )}

        <div className="editorial-masthead-rule" aria-hidden="true" />
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-5 pb-24 sm:space-y-7 sm:px-6 sm:pt-6 sm:pb-10">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-24 text-sm text-[var(--ink-soft)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Preparando tu diario y cotizaciones...</span>
          </div>
        ) : tab === 'portada' ? (
          activeEdition ? (
            <>
              {/* Live Market Strip */}
              {selectedSection === 'todas' && (
                <MarketStrip
                  quotes={quotes}
                  exchanges={exchanges}
                  onOpenBolsa={() => jumpToSection('bolsa')}
                />
              )}

              {selectedSection === 'todas' && mediaFilter === 'todo' && !searchQuery.trim() && (
                <div className="space-y-6">
                  <div className="space-y-1">
                    <h2 className="font-editorial text-3xl leading-tight text-[var(--ink)] sm:text-5xl">
                      {activeEdition.title}
                    </h2>
                    {activeEdition.summaryIntro && (
                      <p className="max-w-3xl text-sm leading-relaxed text-[var(--ink-soft)] sm:text-[15px]">
                        {activeEdition.summaryIntro}
                      </p>
                    )}
                  </div>

                  <BriefingBar
                    bullets={activeEdition.briefingBullets}
                    onSelectSection={jumpToSection}
                  />

                  {heroStory && (
                    <HeroStory
                      item={heroStory}
                      showImages={showImages}
                      isSaved={savedUrls.has(heroStory.url)}
                      onOpenReader={setReaderItem}
                      onToggleSave={handleToggleSave}
                    />
                  )}
                </div>
              )}

              {/* Filters & search */}
              <div className="flex flex-col gap-3 border-y border-[var(--line)] py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedSection('todas')}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        selectedSection === 'todas'
                          ? 'bg-[var(--ink)] text-[var(--paper)]'
                          : 'border border-[var(--line)] bg-[var(--paper-elevated)] text-[var(--ink-soft)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Todas
                    </button>
                    {SECTION_LIST.map((secId) => {
                      const meta = SECTION_META[secId];
                      const active = selectedSection === secId;
                      return (
                        <button
                          key={secId}
                          type="button"
                          onClick={() => setSelectedSection(secId)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'border border-[var(--line)] bg-[var(--paper-elevated)] text-[var(--ink-soft)] hover:text-[var(--ink)]'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${active ? 'bg-white' : meta.dotClass}`} />
                          <span>{meta.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Media type pills */}
                  <div className="inline-flex rounded-full border border-[var(--line)] bg-[var(--paper-elevated)] p-0.5 text-xs">
                    {(
                      [
                        { id: 'todo', label: 'Todo' },
                        { id: 'article', label: 'Artículos' },
                        { id: 'video', label: 'Videos' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMediaFilter(opt.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold transition ${
                          mediaFilter === opt.id
                            ? 'bg-[var(--ink)] text-[var(--paper)]'
                            : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt.id === 'video' && <Play className="h-2.5 w-2.5 fill-current" />}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative w-full sm:max-w-xs sm:flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-soft)]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar noticias, acciones o temas..."
                      className="w-full rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] py-1.5 pr-3 pl-8 text-xs text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                    />
                  </div>
                  {(activeEdition.curatedCount ?? 0) > 0 && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                      <input
                        type="checkbox"
                        checked={onlyCurated}
                        onChange={(e) => setOnlyCurated(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <span>Solo resumidas</span>
                    </label>
                  )}
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                    <input
                      type="checkbox"
                      checked={hideRead}
                      onChange={(e) => setHideRead(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <span>Ocultar leídas</span>
                  </label>
                </div>
              </div>

              {/* Bolsa Dashboard when viewing Bolsa section */}
              {selectedSection === 'bolsa' && (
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

              {listItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--paper-elevated)] p-10 text-center text-sm text-[var(--ink-soft)]">
                  No encontramos contenido con ese filtro. Prueba cambiando de sección o de tipo (Artículos / Videos).
                </div>
              ) : selectedSection === 'todas' && mediaFilter === 'todo' && !searchQuery.trim() ? (
                <div className="space-y-12">
                  {SECTION_LIST.map((secId) => {
                    const itemsInSec = listItems.filter((it) => it.section === secId);
                    if (itemsInSec.length === 0) return null;
                    const meta = SECTION_META[secId];
                    const preview = itemsInSec.slice(0, profile?.readingPreferences.storiesPerSection ?? 3);
                    return (
                      <section key={secId} className="space-y-4">
                        <div className="flex items-end justify-between border-b border-[var(--line)] pb-2.5">
                          <div className="flex items-center gap-2.5">
                            <span className={`h-3 w-3 rounded-full ${meta.dotClass}`} />
                            <h3 className="font-editorial text-3xl text-[var(--ink)]">{meta.label}</h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => jumpToSection(secId)}
                            className="text-xs font-semibold text-[var(--accent)] hover:underline"
                          >
                            {secId === 'bolsa'
                              ? `Ver Watchlist y las ${itemsInSec.length} →`
                              : `Ver las ${itemsInSec.length} →`}
                          </button>
                        </div>
                        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                          {preview.map((item) => (
                            <NewsCard
                              key={item.id}
                              item={item}
                              showImages={showImages}
                              isSaved={savedUrls.has(item.url)}
                              onOpenReader={setReaderItem}
                              onToggleSave={handleToggleSave}
                              onToggleRead={handleToggleRead}
                            />
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-editorial text-3xl text-[var(--ink)]">
                      {mediaFilter === 'video'
                        ? 'Videos de tus canales de YouTube'
                        : selectedSection === 'bolsa'
                          ? 'Reportes de ganancias y noticias bursátiles'
                          : selectedSection !== 'todas'
                            ? SECTION_META[selectedSection].label
                            : 'Resultados'}
                    </h3>
                    <span className="text-xs text-[var(--ink-soft)]">{listItems.length} elementos</span>
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {listItems.map((item) => (
                      <NewsCard
                        key={item.id}
                        item={item}
                        showImages={showImages}
                        isSaved={savedUrls.has(item.url)}
                        onOpenReader={setReaderItem}
                        onToggleSave={handleToggleSave}
                        onToggleRead={handleToggleRead}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            <div className="rounded-3xl border border-dashed border-[var(--line)] bg-[var(--paper-elevated)] p-12 text-center space-y-4">
              <h2 className="font-editorial text-3xl text-[var(--ink)]">Aún no hay ediciones</h2>
              <button
                type="button"
                onClick={handleCollect}
                disabled={collecting}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)]"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Traer noticias de hoy</span>
              </button>
            </div>
          )
        ) : tab === 'guardadas' ? (
          <SavedList saved={saved} onUpdate={handleUpdateSaved} onDelete={handleDeleteSaved} />
        ) : tab === 'personalizar' && profile ? (
          <CustomizeView
            profile={profile}
            onSave={handleSaveProfile}
            onAddTopic={handleAddTopic}
            onAddYoutube={handleAddYoutube}
            onImportOpml={handleImportOpml}
          />
        ) : (
          <EditionsHistory
            editions={editions}
            activeId={activeEdition?.id ?? null}
            onSelect={handleSelectEdition}
          />
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Navegación móvil"
        className="fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-[var(--line)] bg-[var(--paper-elevated)]/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:hidden"
      >
        {navTabs.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition ${
                active ? 'text-[var(--accent)]' : 'text-[var(--ink-soft)]'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{id === 'guardadas' && saved.length > 0 ? `${label} (${saved.length})` : label}</span>
            </button>
          );
        })}
      </nav>

      <ReaderDrawer
        item={readerItem}
        isSaved={readerItem ? savedUrls.has(readerItem.url) : false}
        onClose={() => setReaderItem(null)}
        onToggleSave={handleToggleSave}
        onToggleRead={handleToggleRead}
        onFeedback={handleFeedback}
        onSaveHighlight={handleSaveHighlight}
      />

      <GlobalSearchModal
        open={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onOpenItem={(it) => setReaderItem(it)}
        onOpenSaved={() => setTab('guardadas')}
      />

      <CurateModal open={curateOpen} onClose={() => setCurateOpen(false)} />
      <MobileModal open={mobileOpen} onClose={() => setMobileOpen(false)} />

      {toast && (
        <div className="fixed right-4 bottom-20 z-50 rounded-xl border border-[var(--line)] bg-[var(--ink)] px-4 py-2.5 text-xs font-semibold text-[var(--paper)] shadow-lg sm:right-5 sm:bottom-5">
          {toast}
        </div>
      )}
    </div>
  );
}
