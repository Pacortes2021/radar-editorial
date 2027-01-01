import { formatPercent } from '../lib/markets';

interface PriceChangeProps {
  percent: number | null;
  /** Texto visible; por defecto, el porcentaje con su signo. */
  text?: string;
  className?: string;
}

/** Alza o baja con flecha, signo y palabra (para lectores de pantalla): el color nunca es la única señal. */
export function PriceChange({ percent, text, className = '' }: PriceChangeProps) {
  if (percent === null) return <span className={`text-[var(--ink-soft)] ${className}`}>—</span>;
  const tone = percent > 0 ? 'text-[var(--ok)]' : percent < 0 ? 'text-[var(--accent)]' : 'text-[var(--ink-soft)]';
  return (
    <span className={`relative inline-flex items-baseline gap-1 font-semibold whitespace-nowrap tabular-nums ${tone} ${className}`}>
      {percent !== 0 && (
        <svg viewBox="0 0 8 7" aria-hidden="true" className={`h-[0.5em] w-[0.58em] shrink-0 ${percent < 0 ? 'rotate-180' : ''}`}>
          <path d="M4 0 8 7H0Z" fill="currentColor" />
        </svg>
      )}
      <span className="sr-only">{percent > 0 ? 'sube' : percent < 0 ? 'baja' : 'sin cambio'}</span>
      <span>{text ?? formatPercent(percent)}</span>
    </span>
  );
}
