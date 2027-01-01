import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { AlertCircle, Check, ChevronDown, Download, Loader2, Play, Plus, Radio, Trash2, Upload, X } from 'lucide-react';
import type { FeedConfig, SectionId, UserProfile } from '../../../shared/types';
import { IS_CLOUD_MODE } from '../api';
import { SECTION_LIST, SECTION_META } from '../lib/sections';
import { buildProfileOpml, downloadTextFile } from '../staticApi';

interface CustomizeViewProps {
  profile: UserProfile;
  onSave: (next: UserProfile) => Promise<void>;
  onAddTopic: (topic: string, section: SectionId) => Promise<void>;
  onAddYoutube: (channel: string, section: SectionId) => Promise<void>;
  onImportOpml: (xml: string) => Promise<void>;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const AUTOSAVE_DELAY_MS = 600;
const UNDO_MS = 8000;
const STORIES_OPTIONS = [2, 3, 4, 5, 6];

function weightLabel(weight: number): string {
  if (weight < 0.9) return 'Poco';
  if (weight < 1.2) return 'Normal';
  if (weight < 1.6) return 'Más';
  return 'Mucho';
}

export function CustomizeView({
  profile,
  onSave,
  onAddTopic,
  onAddYoutube,
  onImportOpml,
}: CustomizeViewProps) {
  const [draft, setDraftState] = useState<UserProfile>(() => structuredClone(profile));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [removedFeed, setRemovedFeed] = useState<{ feed: FeedConfig; index: number } | null>(null);
  const draftRef = useRef(draft);
  const pendingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const savingRef = useRef<Promise<void>>(Promise.resolve());
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const [topicText, setTopicText] = useState('');
  const [topicSection, setTopicSection] = useState<SectionId>('actualidad');
  const [addingTopic, setAddingTopic] = useState(false);

  const [ytInput, setYtInput] = useState('');
  const [ytSection, setYtSection] = useState<SectionId>('tecnologia');
  const [addingYt, setAddingYt] = useState(false);

  const [newInterest, setNewInterest] = useState('');
  const [newMuted, setNewMuted] = useState('');
  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedSection, setFeedSection] = useState<SectionId>('actualidad');
  const [importingOpml, setImportingOpml] = useState(false);
  const opmlInputRef = useRef<HTMLInputElement>(null);

  const handleOpmlFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingOpml(true);
    try {
      const xml = await file.text();
      await flush();
      await onImportOpml(xml);
    } catch {
      // Toast is shown by parent
    } finally {
      setImportingOpml(false);
    }
  };

  /** Guarda de a uno: un guardado lento nunca puede pisar a uno más nuevo. */
  const flush = useCallback((): Promise<void> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    savingRef.current = savingRef.current.then(async () => {
      if (!pendingRef.current) return;
      pendingRef.current = false;
      setSaveState('saving');
      try {
        await onSaveRef.current(draftRef.current);
        if (!pendingRef.current) setSaveState('saved');
      } catch {
        pendingRef.current = true;
        setSaveState('error');
      }
    });
    return savingRef.current;
  }, []);

  const setDraft = useCallback(
    (next: UserProfile) => {
      draftRef.current = next;
      pendingRef.current = true;
      setDraftState(next);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    if (pendingRef.current) return;
    draftRef.current = structuredClone(profile);
    setDraftState(draftRef.current);
  }, [profile]);

  useEffect(() => () => void flush(), [flush]);

  useEffect(() => {
    if (!removedFeed) return;
    const timer = window.setTimeout(() => setRemovedFeed(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [removedFeed]);

  const removeFeed = (feed: FeedConfig) => {
    setRemovedFeed({ feed, index: draft.feeds.findIndex((f) => f.id === feed.id) });
    setDraft({ ...draft, feeds: draft.feeds.filter((f) => f.id !== feed.id) });
  };

  const undoRemoveFeed = () => {
    if (!removedFeed) return;
    const feeds = [...draft.feeds];
    feeds.splice(removedFeed.index, 0, removedFeed.feed);
    setDraft({ ...draft, feeds });
    setRemovedFeed(null);
  };

  const handleAddTopic = async () => {
    const clean = topicText.trim();
    if (!clean) return;
    setAddingTopic(true);
    try {
      await flush();
      await onAddTopic(clean, topicSection);
      setTopicText('');
    } finally {
      setAddingTopic(false);
    }
  };

  const handleAddYoutube = async () => {
    const clean = ytInput.trim();
    if (!clean) return;
    setAddingYt(true);
    try {
      await flush();
      await onAddYoutube(clean, ytSection);
      setYtInput('');
    } finally {
      setAddingYt(false);
    }
  };

  const addInterest = () => {
    const kw = newInterest.trim().toLowerCase();
    if (!kw || draft.interests.some((i) => i.keyword.toLowerCase() === kw)) return;
    setDraft({ ...draft, interests: [...draft.interests, { keyword: kw, weight: 1.5 }] });
    setNewInterest('');
  };

  const addMuted = () => {
    const kw = newMuted.trim().toLowerCase();
    if (!kw || draft.mutedKeywords.some((k) => k.toLowerCase() === kw)) return;
    setDraft({ ...draft, mutedKeywords: [...draft.mutedKeywords, kw] });
    setNewMuted('');
  };

  const addCustomFeed = () => {
    const name = feedName.trim();
    const url = feedUrl.trim();
    if (!name || !url) return;
    const id = `feed-${Date.now()}`;
    setDraft({
      ...draft,
      feeds: [{ id, name, url, section: feedSection, enabled: true }, ...draft.feeds],
    });
    setFeedName('');
    setFeedUrl('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-editorial text-3xl text-[var(--ink)]">Personalizar tu diario</h2>
          <p className="text-sm text-[var(--ink-soft)]">
            Elige qué temas, medios y canales quieres ver, y cuánto de cada uno.
          </p>
        </div>
        <div aria-live="polite" className="text-xs font-semibold text-[var(--ink-soft)]">
          {saveState === 'saving' ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-4 w-4 animate-spin" />
              Guardando...
            </span>
          ) : saveState === 'saved' ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--ok)]">
              <Check className="h-4 w-4" />
              Cambios guardados
            </span>
          ) : saveState === 'idle' ? (
            <span className="font-normal">Tus cambios se guardan solos.</span>
          ) : null}
        </div>
      </div>

      {/* 1-click Topic & YouTube trackers */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-3xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/45 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-ink)]">
              <Radio className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">Seguir un tema</h3>
                <p className="text-xs text-[var(--ink-soft)]">
                  Busca ese tema en Google News Chile y trae sus noticias (ej. <em>dólar en Chile</em>, <em>Colo-Colo</em>,{' '}
                  <em>Fórmula 1</em>).
                </p>
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={topicText}
                  onChange={(e) => setTopicText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleAddTopic()}
                  placeholder="Ej: dólar en Chile, cine..."
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3.5 py-2 text-sm text-[var(--ink)]"
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Sección del tema"
                    value={topicSection}
                    onChange={(e) => setTopicSection(e.target.value as SectionId)}
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2 text-sm text-[var(--ink)] sm:min-h-9"
                  >
                    {SECTION_LIST.map((sec) => (
                      <option key={sec} value={sec}>
                        {SECTION_META[sec].shortLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleAddTopic()}
                    disabled={addingTopic || !topicText.trim()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] disabled:opacity-50 sm:min-h-9"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{addingTopic ? 'Agregando...' : 'Seguir tema'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-3xl border border-[#b91c1c]/25 bg-[#b91c1c]/8 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#b91c1c] text-white">
              <Play className="h-4 w-4 fill-current" />
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">Seguir un canal de YouTube</h3>
                <p className="text-xs text-[var(--ink-soft)]">
                  Pega un <em>@usuario</em> o enlace de YouTube (ej. <em>@QuantumFracture</em> o{' '}
                  <em>@NateGentile7</em>) y verás sus videos nuevos aquí.
                </p>
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={ytInput}
                  onChange={(e) => setYtInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleAddYoutube()}
                  placeholder="Ej: @QuantumFracture o youtube.com/@canal"
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3.5 py-2 text-sm text-[var(--ink)]"
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Sección del canal de YouTube"
                    value={ytSection}
                    onChange={(e) => setYtSection(e.target.value as SectionId)}
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2 text-sm text-[var(--ink)] sm:min-h-9"
                  >
                    {SECTION_LIST.map((sec) => (
                      <option key={sec} value={sec}>
                        {SECTION_META[sec].shortLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleAddYoutube()}
                    disabled={addingYt || !ytInput.trim()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#b91c1c] px-4 py-2 text-xs font-semibold whitespace-nowrap text-white disabled:opacity-50 sm:min-h-9"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{addingYt ? 'Buscando...' : 'Agregar canal'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Reading preferences */}
      <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5">
        <h3 className="text-sm font-bold text-[var(--ink)]">Cómo se ve tu portada</h3>
        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-10">
          <fieldset className="flex flex-wrap items-center gap-3">
            <legend className="float-left mr-3 text-sm text-[var(--ink)]">Noticias por sección</legend>
            <div className="inline-flex overflow-hidden rounded-xl border border-[var(--line)]">
              {STORIES_OPTIONS.map((count) => {
                const active = draft.readingPreferences.storiesPerSection === count;
                return (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        readingPreferences: { ...draft.readingPreferences, storiesPerSection: count },
                      })
                    }
                    className={`h-11 w-11 text-sm font-semibold tabular-nums transition sm:h-9 sm:w-10 ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--paper)]'
                        : 'bg-[var(--paper)] text-[var(--ink-soft)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              checked={draft.readingPreferences.showImages}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  readingPreferences: { ...draft.readingPreferences, showImages: e.target.checked },
                })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span>Mostrar fotos</span>
          </label>
        </div>
      </section>

      {/* Sections */}
      <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5">
        <h3 className="text-sm font-bold text-[var(--ink)]">Cuánto quieres ver de cada sección</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SECTION_LIST.map((secId) => {
            const cfg = draft.sections[secId];
            const meta = SECTION_META[secId];
            return (
              <div key={secId} className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          sections: { ...draft.sections, [secId]: { ...cfg, enabled: e.target.checked } },
                        })
                      }
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                    <span>{cfg.shortLabel}</span>
                  </label>
                  <span className="text-xs font-semibold text-[var(--accent)]">
                    {weightLabel(cfg.weight)}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-soft)]">{cfg.description}</p>
                <input
                  type="range"
                  aria-label={`Cuánto quieres ver de ${cfg.shortLabel}`}
                  aria-valuetext={weightLabel(cfg.weight)}
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  disabled={!cfg.enabled}
                  value={cfg.weight}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sections: { ...draft.sections, [secId]: { ...cfg, weight: Number(e.target.value) } },
                    })
                  }
                  className="editorial-range mt-3 w-full disabled:opacity-40"
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Interests & muted */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5">
          <h3 className="text-sm font-bold text-[var(--ink)]">Palabras que te interesan (suben prioridad)</h3>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={newInterest}
              onChange={(e) => setNewInterest(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addInterest()}
              placeholder="Ej: chile, dólar, ciencia..."
              className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={addInterest}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--paper-muted)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ok-soft)] hover:text-[var(--ok)]"
            >
              <Plus className="h-4 w-4" />
              <span>Sumar</span>
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {draft.interests.map((item) => (
              <span
                key={item.keyword}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ok-soft)] px-3 py-1 text-xs font-medium text-[var(--ok)]"
              >
                <span>{item.keyword}</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      interests: draft.interests.filter((i) => i.keyword !== item.keyword),
                    })
                  }
                  aria-label={`Quitar ${item.keyword}`}
                  className="-my-1 -mr-2 rounded-full p-2 opacity-70 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5">
          <h3 className="text-sm font-bold text-[var(--ink)]">Palabras que prefieres evitar</h3>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={newMuted}
              onChange={(e) => setNewMuted(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addMuted()}
              placeholder="Ej: horóscopo, farándula..."
              className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={addMuted}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--paper-muted)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
            >
              <Plus className="h-4 w-4" />
              <span>Silenciar</span>
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {draft.mutedKeywords.map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]"
              >
                <span>{kw}</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      mutedKeywords: draft.mutedKeywords.filter((k) => k !== kw),
                    })
                  }
                  aria-label={`Quitar ${kw}`}
                  className="-my-1 -mr-2 rounded-full p-2 opacity-70 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* Media outlets grouped by section */}
      <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5 space-y-5">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">
            Medios, temas y canales ({draft.feeds.filter((f) => f.enabled).length} activos)
          </h3>
          <p className="text-xs text-[var(--ink-soft)]">
            Activa, desactiva o agrega tus propios medios favoritos por RSS.
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-[1fr_1.8fr_1fr_auto]">
          <input
            type="text"
            value={feedName}
            onChange={(e) => setFeedName(e.target.value)}
            placeholder="Nombre del medio"
            className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink)]"
          />
          <input
            type="url"
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
            placeholder="https://medio.cl/rss.xml"
            className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink)]"
          />
          <select
            aria-label="Sección del medio"
            value={feedSection}
            onChange={(e) => setFeedSection(e.target.value as SectionId)}
            className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink)]"
          >
            {SECTION_LIST.map((sec) => (
              <option key={sec} value={sec}>
                {SECTION_META[sec].shortLabel}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={addCustomFeed}
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[var(--paper-muted)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
          >
            <Plus className="h-4 w-4" />
            <span>Agregar</span>
          </button>
        </div>

        <div className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
          {SECTION_LIST.map((secId) => {
            const feedsInSec = draft.feeds.filter((f) => f.section === secId);
            if (feedsInSec.length === 0) return null;
            const meta = SECTION_META[secId];
            return (
              <details key={secId} className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden">
                  <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                  <h4 className="text-sm font-semibold text-[var(--ink)]">{meta.label}</h4>
                  <span className="ml-auto text-xs whitespace-nowrap text-[var(--ink-soft)] tabular-nums">
                    {feedsInSec.filter((f) => f.enabled).length} de {feedsInSec.length} activos
                  </span>
                  <ChevronDown className="h-4 w-4 text-[var(--ink-soft)] transition-transform group-open:rotate-180" />
                </summary>
                <div className="grid gap-x-6 pb-3 sm:grid-cols-2">
                  {feedsInSec.map((feed) => (
                    <div
                      key={feed.id}
                      className="flex items-center justify-between gap-2"
                    >
                      <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={feed.enabled}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              feeds: draft.feeds.map((f) =>
                                f.id === feed.id ? { ...f, enabled: e.target.checked } : f,
                              ),
                            })
                          }
                          className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                        />
                        <span className="truncate font-medium text-[var(--ink)]">{feed.name}</span>
                        {feed.isYoutube && (
                          <span className="shrink-0 rounded bg-[#b91c1c]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#b91c1c] dark:text-[#fca5a5]">
                            YouTube
                          </span>
                        )}
                        {feed.isTopic && (
                          <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                            Tema
                          </span>
                        )}
                      </label>
                      <button
                        type="button"
                        onClick={() => removeFeed(feed)}
                        aria-label={`Quitar ${feed.name}`}
                        className="shrink-0 rounded-lg p-3 text-[var(--ink-soft)] hover:text-[var(--accent)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </details>
            );
          })}
        </div>
      </section>

      {/* OPML Backup & Import */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[var(--paper-elevated)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[var(--ink)]">Respaldar o importar fuentes (OPML)</h3>
          <p className="max-w-xl text-xs leading-relaxed text-[var(--ink-soft)]">
            Guarda una copia de todos tus medios y canales, o trae una lista que ya tengas en otro lector
            (como Feedly, NetNewsWire o Inoreader) sin configurarla de nuevo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {IS_CLOUD_MODE ? (
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  buildProfileOpml(draft),
                  'radar-editorial-fuentes.opml',
                  'text/xml; charset=utf-8',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Descargar respaldo</span>
            </button>
          ) : (
            <a
              href="/api/profile/opml"
              download="radar-editorial-fuentes.opml"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Descargar respaldo</span>
            </a>
          )}
          <input
            ref={opmlInputRef}
            type="file"
            accept=".opml,.xml,text/xml"
            onChange={(e) => void handleOpmlFileChange(e)}
            className="hidden"
            aria-label="Seleccionar archivo OPML o XML para importar"
          />
          <button
            type="button"
            onClick={() => opmlInputRef.current?.click()}
            disabled={importingOpml}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ink)] px-3.5 py-2 text-xs font-semibold text-[var(--paper)] transition hover:opacity-90 disabled:opacity-60"
          >
            {importingOpml ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{importingOpml ? 'Importando...' : 'Importar archivo OPML'}</span>
          </button>
        </div>
      </section>

      {(removedFeed || saveState === 'error') && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-24 z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl bg-[var(--ink)] py-1.5 pr-1.5 pl-4 text-sm text-[var(--paper)] shadow-lg sm:bottom-6"
        >
          {saveState === 'error' ? (
            <>
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="flex-1">No se pudieron guardar tus cambios.</span>
              <button
                type="button"
                onClick={() => void flush()}
                className="min-h-11 rounded-lg px-3 font-semibold underline underline-offset-4"
              >
                Reintentar
              </button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">Quitaste {removedFeed?.feed.name}</span>
              <button
                type="button"
                onClick={undoRemoveFeed}
                className="min-h-11 rounded-lg px-3 font-semibold underline underline-offset-4"
              >
                Deshacer
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
