import { useEffect, useRef, useState, type RefObject } from 'react';
import { Highlighter, Loader2 } from 'lucide-react';

const MIN_LENGTH = 15;
const MAX_LENGTH = 320;

interface ReaderQuoteBarProps {
  /** Zona donde se puede subrayar: dentro de ella, los elementos con `data-quotable`. */
  container: RefObject<HTMLElement | null>;
  onSave: (quote: string) => Promise<void>;
}

function closestQuotable(node: Node | null, container: HTMLElement): HTMLElement | null {
  const el = node instanceof HTMLElement ? node : node?.parentElement;
  const quotable = el?.closest<HTMLElement>('[data-quotable]') ?? null;
  return quotable && container.contains(quotable) ? quotable : null;
}

/** Letras que faltan para no cortar la primera y la última palabra al seleccionar a pulso. */
function missingLetters({ startContainer, startOffset, endContainer, endOffset }: Range): [string, string] {
  let before = '';
  let after = '';
  if (startContainer instanceof Text && /^[\p{L}\p{N}]/u.test(startContainer.data.slice(startOffset))) {
    before = startContainer.data.slice(0, startOffset).match(/[\p{L}\p{N}]+$/u)?.[0] ?? '';
  }
  if (endContainer instanceof Text && /[\p{L}\p{N}]$/u.test(endContainer.data.slice(0, endOffset))) {
    after = endContainer.data.slice(endOffset).match(/^[\p{L}\p{N}]+/u)?.[0] ?? '';
  }
  return [before, after];
}

function readSelection(container: HTMLElement | null): string {
  const selection = window.getSelection();
  if (!container || !selection || selection.isCollapsed || selection.rangeCount === 0) return '';
  const range = selection.getRangeAt(0);
  const start = closestQuotable(range.startContainer, container);
  const end = closestQuotable(range.endContainer, container);
  const quotable = start ?? end;
  if (!quotable) return '';
  if (start === end) {
    const [before, after] = missingLetters(range);
    return `${before}${selection.toString()}${after}`.replace(/\s+/g, ' ').trim();
  }

  // Con triple clic la selección suele terminar fuera del párrafo: se recorta al texto de la nota.
  const clipped = range.cloneRange();
  if (!start) clipped.setStart(quotable, 0);
  else clipped.setEnd(quotable, quotable.childNodes.length);
  return clipped.toString().replace(/\s+/g, ' ').trim();
}

export function ReaderQuoteBar({ container, onSave }: ReaderQuoteBarProps) {
  const [quote, setQuote] = useState('');
  const [saving, setSaving] = useState(false);
  // En pantallas táctiles, tocar el botón borra la selección antes de que llegue el clic.
  const pressingRef = useRef(false);

  useEffect(() => {
    let timer = 0;
    const handleSelection = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!pressingRef.current) setQuote(readSelection(container.current));
      }, 150);
    };
    const handleRelease = () => {
      // El clic llega justo después de soltar; recién entonces se vuelve a mirar la selección.
      window.setTimeout(() => {
        pressingRef.current = false;
        handleSelection();
      }, 50);
    };
    document.addEventListener('selectionchange', handleSelection);
    document.addEventListener('pointerup', handleRelease);
    document.addEventListener('pointercancel', handleRelease);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', handleSelection);
      document.removeEventListener('pointerup', handleRelease);
      document.removeEventListener('pointercancel', handleRelease);
    };
  }, [container]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(quote);
      window.getSelection()?.removeAllRanges();
      setQuote('');
    } catch {
      // App.tsx avisa del error; la frase sigue aquí para intentarlo otra vez.
    } finally {
      setSaving(false);
    }
  };

  if (quote.length < MIN_LENGTH) return null;
  const tooLong = quote.length > MAX_LENGTH;

  return (
    <div
      onPointerDown={() => {
        pressingRef.current = true;
      }}
      className="absolute inset-x-0 bottom-0 z-20 border-t border-[var(--line)] bg-[var(--paper-elevated)] px-4 py-2.5 shadow-[0_-8px_24px_rgb(0_0_0/0.08)]"
    >
      <div className="mx-auto flex min-h-11 max-w-[41rem] items-center gap-3">
        {tooLong ? (
          <p role="status" className="text-sm text-[var(--ink-soft)]">
            Es un trozo muy largo para guardarlo como frase. Selecciona hasta {MAX_LENGTH} letras; llevas{' '}
            {quote.length.toLocaleString('es-CL')}.
          </p>
        ) : (
          <>
            <p className="min-w-0 flex-1 truncate text-sm text-[var(--ink-soft)]">“{quote}”</p>
            <button
              type="button"
              // Con ratón, evita que el clic deshaga la selección.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition hover:opacity-90 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Highlighter className="h-4 w-4" />}
              <span>{saving ? 'Guardando…' : 'Guardar frase'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
