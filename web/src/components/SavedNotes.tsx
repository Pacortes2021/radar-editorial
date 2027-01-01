import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import type { SavedArticle } from '../../../shared/types';
import { cleanNoteText, composeNotes, mergeNoteText, parseNotes, type ParsedNotes } from '../lib/savedNotes';

const AUTOSAVE_MS = 900;
const draftKey = (id: string) => `radar-editorial-nota:${id}`;

function readDraft(id: string): string | null {
  try {
    return window.localStorage.getItem(draftKey(id));
  } catch {
    return null;
  }
}

/** Respaldo de lo que se está escribiendo; `null` lo borra. */
export function storeNoteDraft(id: string, text: string | null): void {
  try {
    if (text === null) window.localStorage.removeItem(draftKey(id));
    else window.localStorage.setItem(draftKey(id), text);
  } catch {
    // Sin almacenamiento solo se pierde el respaldo; el guardado normal sigue funcionando.
  }
}

interface SavedNotesProps {
  article: SavedArticle;
  onSave: (notes: string) => Promise<void>;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const STATE_LABEL: Record<SaveState, string> = {
  idle: '',
  saving: 'Guardando…',
  saved: 'Guardado',
  error: 'No se pudo guardar. Tu texto sigue aquí.',
};

export function SavedNotes({ article, onSave }: SavedNotesProps) {
  const parsed = parseNotes(article.notes);
  const [draft, setDraft] = useState<string | null>(() => readDraft(article.id));
  const [opened, setOpened] = useState(false);
  const [state, setState] = useState<SaveState>('idle');
  const [removedQuote, setRemovedQuote] = useState<string | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef(0);
  const noteId = useId();

  const latestRef = useRef({ draft, onSave });
  latestRef.current = { draft, onSave };
  /** Último contenido del servidor que conoce esta página. */
  const knownNotesRef = useRef(article.notes);
  useEffect(() => {
    knownNotesRef.current = article.notes;
  }, [article.notes]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  /** Parte de lo último que tiene el servidor: el celular pudo agregar algo mientras tanto. */
  const saveNotes = (change: (current: ParsedNotes) => ParsedNotes) => {
    const result = queueRef.current.then(async () => {
      const { saved } = await api.listSaved();
      const current = saved.find((entry) => entry.id === article.id);
      if (!current) throw new Error('Esta noticia ya no está en tus guardadas.');
      const next = composeNotes(change(parseNotes(current.notes)));
      await latestRef.current.onSave(next);
      knownNotesRef.current = next;
    });
    queueRef.current = result.catch(() => undefined);
    return result;
  };

  /** El borrador deja de hacer falta, salvo que se siga escribiendo: ahí movería el cursor. */
  const releaseDraft = () => {
    storeNoteDraft(article.id, null);
    if (document.activeElement !== fieldRef.current) setDraft(null);
  };

  const flushDraft = async () => {
    window.clearTimeout(timerRef.current);
    const text = latestRef.current.draft;
    if (text === null) return;
    if (cleanNoteText(text) === parseNotes(knownNotesRef.current).text) {
      releaseDraft();
      return;
    }
    setState('saving');
    try {
      await saveNotes(({ text: latest, quotes }) => ({
        text: mergeNoteText(parseNotes(knownNotesRef.current).text, latest, text),
        quotes,
      }));
      if (latestRef.current.draft === text) {
        releaseDraft();
        setState('saved');
      }
    } catch {
      setState('error');
    }
  };
  const flushRef = useRef(flushDraft);
  flushRef.current = flushDraft;

  useEffect(() => {
    // Un borrador que quedó sin guardar (se cerró la página o se cortó la red) se guarda ahora.
    void flushRef.current();
    return () => void flushRef.current();
  }, []);

  const handleChange = (text: string) => {
    setDraft(text);
    storeNoteDraft(article.id, text);
    setState('idle');
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void flushRef.current(), AUTOSAVE_MS);
  };

  const changeQuotes = async (change: (quotes: string[]) => string[], removed: string | null) => {
    try {
      await saveNotes(({ text, quotes }) => ({ text, quotes: change(quotes) }));
      setRemovedQuote(removed);
    } catch {
      setState('error');
    }
  };

  const value = draft ?? parsed.text;
  const showField = opened || Boolean(value);

  return (
    <div className="space-y-3">
      {(parsed.quotes.length > 0 || removedQuote) && (
        <div className="space-y-3">
          {parsed.quotes.length > 0 && (
            <ul aria-label="Frases subrayadas" className="space-y-3">
              {parsed.quotes.map((quote, idx) => (
                <li key={`${idx}-${quote}`} className="flex items-start gap-1">
                  <blockquote className="saved-quote min-w-0 flex-1">“{quote}”</blockquote>
                  <button
                    type="button"
                    onClick={() => void changeQuotes((quotes) => quotes.filter((q) => q !== quote), quote)}
                    aria-label={`Quitar la frase: ${quote.slice(0, 60)}`}
                    title="Quitar esta frase"
                    className="reader-action -mt-2 shrink-0 text-[var(--ink-soft)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {removedQuote && (
            <p role="status" className="flex items-center text-sm text-[var(--ink-soft)]">
              Frase quitada.
              <button
                type="button"
                onClick={() => void changeQuotes((quotes) => [...quotes, removedQuote], null)}
                className="reader-action text-[var(--accent)]"
              >
                Deshacer
              </button>
            </p>
          )}
        </div>
      )}

      {showField ? (
        <div>
          <div className="flex min-h-5 items-baseline justify-between gap-3 text-[13px] text-[var(--ink-soft)]">
            <label htmlFor={noteId} className="font-semibold">
              Mi nota
            </label>
            <span role="status" className={state === 'error' ? 'font-semibold text-[var(--accent)]' : ''}>
              {STATE_LABEL[state]}
              {state === 'error' && (
                <button type="button" onClick={() => void flushDraft()} className="ml-2 underline">
                  Reintentar
                </button>
              )}
            </span>
          </div>
          <textarea
            ref={fieldRef}
            id={noteId}
            // Enfoca dentro del mismo toque: así el celular sí abre el teclado.
            autoFocus={opened}
            value={value}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={() => void flushDraft()}
            rows={2}
            placeholder="¿Qué quieres recordar de esta noticia?"
            className="mt-1 block field-sizing-content min-h-16 w-full resize-y rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] px-3 py-2 text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-soft)] sm:text-[15px]"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpened(true)}
          className="reader-action -ml-2.5 text-[var(--ink-soft)] hover:text-[var(--ink)]"
        >
          Escribir una nota
        </button>
      )}
    </div>
  );
}
