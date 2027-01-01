import { useCallback, useState } from 'react';

const STORAGE_KEY = 'radar-editorial-lectura';

export const TEXT_SIZES = [16, 18, 20, 22, 24];

export interface ReadingPrefs {
  size: number;
  font: 'sans' | 'serif';
  /** Ya guardó una frase alguna vez: no hace falta seguir explicando cómo. */
  knowsQuotes: boolean;
}

const DEFAULT_PREFS: ReadingPrefs = { size: 18, font: 'sans', knowsQuotes: false };

function loadPrefs(): ReadingPrefs {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ReadingPrefs>;
    return {
      size: TEXT_SIZES.includes(stored.size ?? 0) ? (stored.size as number) : DEFAULT_PREFS.size,
      font: stored.font === 'serif' ? 'serif' : 'sans',
      knowsQuotes: stored.knowsQuotes === true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function useReadingPrefs(): [ReadingPrefs, (patch: Partial<ReadingPrefs>) => void] {
  const [prefs, setPrefs] = useState(loadPrefs);

  const update = useCallback((patch: Partial<ReadingPrefs>) => {
    // Se parte de lo guardado, no del estado: así dos pestañas no se pisan.
    const next = { ...loadPrefs(), ...patch };
    setPrefs(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Sin almacenamiento (modo privado): la preferencia dura solo esta visita.
    }
  }, []);

  return [prefs, update];
}
