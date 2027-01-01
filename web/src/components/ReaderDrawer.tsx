import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCheck,
  ExternalLink,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { RadarItem } from '../../../shared/types';
import { useReadingPrefs } from '../lib/readingPrefs';
import { parseNotes } from '../lib/savedNotes';
import { isTopDialog, useDialog } from '../lib/useDialog';
import { ReaderArticle } from './ReaderArticle';
import { ReaderPreferences } from './ReaderPreferences';
import { ReaderQuoteBar } from './ReaderQuoteBar';

interface ReaderDrawerProps {
  item: RadarItem | null;
  isSaved: boolean;
  onClose: () => void;
  onToggleSave: (item: RadarItem) => void;
  onToggleRead: (item: RadarItem) => void;
  onFeedback: (keyword: string, action: 'boost' | 'mute') => void;
  onSaveHighlight: (item: RadarItem, quote: string) => Promise<void>;
  /** Noticia anterior/siguiente de la lista desde la que se abrió; sin definir si no hay. */
  onPrev?: () => void;
  onNext?: () => void;
  /** Por ejemplo "3 de 20". */
  positionLabel?: string;
}

export function ReaderDrawer({ item, ...props }: ReaderDrawerProps) {
  return item ? <ReaderPanel {...props} item={item} /> : null;
}

/** Notas de la noticia si está guardada: para pintar sus frases y no borrarlas sin avisar. */
function useSavedNotes(url: string, isSaved: boolean): [string, () => Promise<void>] {
  const [loaded, setLoaded] = useState({ url: '', notes: '' });

  const reload = useCallback(async () => {
    try {
      const { saved } = await api.listSaved();
      setLoaded({ url, notes: saved.find((entry) => entry.url === url)?.notes ?? '' });
    } catch {
      // Sin las notas el lector funciona igual.
    }
  }, [url]);

  useEffect(() => {
    if (isSaved) void reload();
  }, [isSaved, reload]);

  return [isSaved && loaded.url === url ? loaded.notes : '', reload];
}

interface ActionProps {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  pressed?: boolean;
  disabled?: boolean;
}

/** Botón de la barra: ícono sobre texto en el celular, en línea en el computador. */
function Action({ icon, label, onClick, href, pressed, disabled }: ActionProps) {
  const className = `reader-action max-sm:min-h-14 max-sm:flex-1 max-sm:flex-col max-sm:gap-1 max-sm:px-0 max-sm:text-[11px] ${
    pressed ? 'text-[var(--accent)]' : ''
  }`;
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        {icon}
        <span>{label}</span>
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed} disabled={disabled} className={className}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ReaderPanel({
  item,
  isSaved,
  onClose,
  onToggleSave,
  onToggleRead,
  onFeedback,
  onSaveHighlight,
  onPrev,
  onNext,
  positionLabel,
}: ReaderDrawerProps & { item: RadarItem }) {
  const [prefs, updatePrefs] = useReadingPrefs();
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [notes, reloadNotes] = useSavedNotes(item.url, isSaved);
  const savedQuotes = useMemo(() => parseNotes(notes).quotes, [notes]);

  const dialogRef = useRef<HTMLElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useDialog(dialogRef);

  useLayoutEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    if (progressRef.current) progressRef.current.style.transform = 'scaleX(0)';
    setConfirmingRemoval(false);
    titleRef.current?.focus({ preventScroll: true });
  }, [item.id]);

  useEffect(() => {
    const handleArrows = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (!isTopDialog(dialogRef.current)) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable], [data-own-arrows]')) return;
      if (window.getSelection()?.isCollapsed === false) return;
      const go = e.key === 'ArrowLeft' ? onPrev : onNext;
      if (!go) return;
      e.preventDefault();
      go();
    };
    window.addEventListener('keydown', handleArrows);
    return () => window.removeEventListener('keydown', handleArrows);
  }, [onPrev, onNext]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || !progressRef.current) return;
    const total = el.scrollHeight - el.clientHeight;
    const ratio = total > 0 ? Math.min(1, Math.max(0, el.scrollTop / total)) : 0;
    progressRef.current.style.transform = `scaleX(${ratio})`;
  };

  const handleToggleSave = () => {
    if (isSaved && notes.trim()) setConfirmingRemoval(true);
    else onToggleSave(item);
  };

  const handleSaveQuote = async (quote: string) => {
    await onSaveHighlight(item, quote);
    updatePrefs({ knowsQuotes: true });
    void reloadNotes();
  };

  const isVideo = item.mediaType === 'video' && Boolean(item.videoId);
  const hasNavigation = Boolean(onPrev || onNext);
  const saveAction = (
    <Action
      icon={isSaved ? <BookmarkCheck className="h-5 w-5 sm:h-4 sm:w-4" /> : <Bookmark className="h-5 w-5 sm:h-4 sm:w-4" />}
      label={isSaved ? 'Guardada' : 'Guardar'}
      pressed={isSaved}
      onClick={handleToggleSave}
    />
  );
  const readAction = (
    <Action
      icon={item.isRead ? <CheckCheck className="h-5 w-5 sm:h-4 sm:w-4" /> : <Check className="h-5 w-5 sm:h-4 sm:w-4" />}
      label={item.isRead ? 'Leída' : 'Marcar leída'}
      pressed={item.isRead}
      onClick={() => onToggleRead(item)}
    />
  );
  const originalAction = (
    <Action
      icon={<ExternalLink className="h-5 w-5 sm:h-4 sm:w-4" />}
      label={isVideo ? 'Ver en YouTube' : 'Ver original'}
      href={item.url}
    />
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45" onClick={onClose}>
      <aside
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reader-title"
        onClick={(e) => e.stopPropagation()}
        className="animate-drawer-in flex h-full w-full max-w-[56rem] flex-col bg-[var(--paper-elevated)] shadow-2xl"
      >
        <div className="relative shrink-0 border-b border-[var(--line)] pt-[env(safe-area-inset-top)]">
          <div className="flex h-14 items-center px-2 sm:px-4">
            {hasNavigation && (
              <div className="hidden items-center sm:flex">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!onPrev}
                  aria-label="Noticia anterior"
                  title="Noticia anterior (flecha izquierda)"
                  className="reader-action"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!onNext}
                  aria-label="Noticia siguiente"
                  title="Noticia siguiente (flecha derecha)"
                  className="reader-action"
                >
                  <ArrowRight className="h-5 w-5" />
                </button>
              </div>
            )}
            {positionLabel && (
              <p className="px-2 text-[13px] tabular-nums text-[var(--ink-soft)]">{positionLabel}</p>
            )}

            <div className="ml-auto flex items-center">
              <div className="hidden items-center sm:flex">
                {originalAction}
                {readAction}
                {saveAction}
              </div>
              <ReaderPreferences prefs={prefs} onChange={updatePrefs} />
              <button type="button" onClick={onClose} aria-label="Cerrar lector" className="reader-action">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div
            ref={progressRef}
            aria-hidden="true"
            style={{ transform: 'scaleX(0)' }}
            className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-[var(--accent)]"
          />
        </div>

        {confirmingRemoval && (
          <div role="alert" className="shrink-0 border-b border-[var(--line)] bg-[var(--warn-soft)] px-5 py-3">
            <div className="mx-auto flex max-w-[41rem] flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--ink)]">
              <p className="min-w-52 flex-1">
                Esta noticia tiene notas o frases tuyas. Si la quitas de guardadas, se borran.
              </p>
              <button
                type="button"
                onClick={() => {
                  setConfirmingRemoval(false);
                  onToggleSave(item);
                }}
                className="min-h-11 rounded-lg px-3 font-semibold text-[var(--accent)] hover:underline"
              >
                Quitar y borrar
              </button>
              <button
                type="button"
                onClick={() => setConfirmingRemoval(false)}
                className="min-h-11 rounded-lg px-3 font-semibold hover:underline"
              >
                Dejarla
              </button>
            </div>
          </div>
        )}

        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollerRef}
            onScroll={handleScroll}
            tabIndex={-1}
            className="h-full overflow-x-hidden overflow-y-auto overscroll-contain outline-none"
          >
            <ReaderArticle
              key={item.id}
              item={item}
              prefs={prefs}
              savedQuotes={savedQuotes}
              titleRef={titleRef}
              onFeedback={onFeedback}
              onNext={onNext}
              isLast={Boolean(onPrev) && !onNext}
            />
          </div>
          <ReaderQuoteBar key={item.id} container={scrollerRef} onSave={handleSaveQuote} />
        </div>

        <nav
          aria-label="Acciones de la noticia"
          className="flex shrink-0 items-stretch border-t border-[var(--line)] px-1 pb-[env(safe-area-inset-bottom)] sm:hidden"
        >
          {hasNavigation && (
            <Action icon={<ArrowLeft className="h-5 w-5" />} label="Anterior" onClick={onPrev} disabled={!onPrev} />
          )}
          {originalAction}
          {saveAction}
          {readAction}
          {hasNavigation && (
            <Action icon={<ArrowRight className="h-5 w-5" />} label="Siguiente" onClick={onNext} disabled={!onNext} />
          )}
        </nav>
      </aside>
    </div>
  );
}
