import { useEffect, useRef, useState } from 'react';
import { TEXT_SIZES, type ReadingPrefs } from '../lib/readingPrefs';

interface ReaderPreferencesProps {
  prefs: ReadingPrefs;
  onChange: (patch: Partial<ReadingPrefs>) => void;
}

const FONTS = [
  { id: 'sans', label: 'Simple', className: '' },
  { id: 'serif', label: 'De diario', className: 'reader-serif' },
] as const;

export function ReaderPreferences({ prefs, onChange }: ReaderPreferencesProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sizeIndex = TEXT_SIZES.indexOf(prefs.size);

  const changeSize = (step: 1 | -1) => {
    const size = TEXT_SIZES[sizeIndex + step];
    if (size) onChange({ size });
  };

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      data-own-arrows={open ? '' : undefined}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        // App.tsx cierra el lector con Escape; aquí solo se cierra este panel.
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Tamaño y tipo de letra"
        title="Tamaño y tipo de letra"
        className="reader-action"
      >
        <span aria-hidden="true" className="font-editorial text-xl leading-none">
          Aa
        </span>
      </button>

      {open && (
        <div
          role="group"
          aria-label="Letra del lector"
          className="absolute top-full right-0 z-30 mt-1 w-60 rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] p-2 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => changeSize(-1)}
              aria-disabled={sizeIndex === 0}
              aria-label="Letra más chica"
              className="reader-action text-sm"
            >
              A−
            </button>
            <span aria-live="polite" className="text-xs text-[var(--ink-soft)]">
              Tamaño {sizeIndex + 1} de {TEXT_SIZES.length}
            </span>
            <button
              type="button"
              onClick={() => changeSize(1)}
              aria-disabled={sizeIndex === TEXT_SIZES.length - 1}
              aria-label="Letra más grande"
              className="reader-action text-lg"
            >
              A+
            </button>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1 border-t border-[var(--line)] pt-2">
            {FONTS.map((font) => (
              <button
                key={font.id}
                type="button"
                onClick={() => onChange({ font: font.id })}
                aria-pressed={prefs.font === font.id}
                className={`min-h-11 rounded-lg px-2 text-[15px] transition ${font.className} ${
                  prefs.font === font.id
                    ? 'bg-[var(--paper-muted)] font-semibold text-[var(--ink)]'
                    : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
                }`}
              >
                {font.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
