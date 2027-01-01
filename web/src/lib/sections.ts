import type { ExchangeState, ExchangeStatus, SectionId } from '../../../shared/types';

export const SECTION_LIST: SectionId[] = [
  'actualidad',
  'bolsa',
  'economia',
  'tecnologia',
  'ciencia',
  'entretenimiento',
];

export const SECTION_META: Record<
  SectionId,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
    placeholderBg: string;
  }
> = {
  actualidad: {
    label: 'Actualidad (Chile y Mundo)',
    shortLabel: 'Actualidad',
    badgeClass: 'bg-[#a63d24]/12 text-[#8f311b] dark:bg-[#e17252]/20 dark:text-[#f4977d]',
    dotClass: 'bg-[#a63d24] dark:bg-[#e17252]',
    placeholderBg: 'from-[#a63d24]/20 via-[#d68c60]/15 to-[#ece5d7]',
  },
  bolsa: {
    label: 'Bolsa y Mercados',
    shortLabel: 'Bolsa',
    badgeClass: 'bg-[#0f5257]/12 text-[#0c4246] dark:bg-[#5ec2c6]/20 dark:text-[#8fdde0]',
    dotClass: 'bg-[#0f5257] dark:bg-[#5ec2c6]',
    placeholderBg: 'from-[#0f5257]/20 via-[#4d9ca1]/15 to-[#ece5d7]',
  },
  economia: {
    label: 'Economía y Finanzas',
    shortLabel: 'Economía',
    badgeClass: 'bg-[#266041]/12 text-[#1e4d34] dark:bg-[#78c99e]/20 dark:text-[#9be0bb]',
    dotClass: 'bg-[#266041] dark:bg-[#78c99e]',
    placeholderBg: 'from-[#266041]/20 via-[#6da685]/15 to-[#ece5d7]',
  },
  tecnologia: {
    label: 'Tecnología e IA',
    shortLabel: 'Tecnología e IA',
    badgeClass: 'bg-[#1f5673]/12 text-[#19465f] dark:bg-[#6cb4dc]/20 dark:text-[#96d0f0]',
    dotClass: 'bg-[#1f5673] dark:bg-[#6cb4dc]',
    placeholderBg: 'from-[#1f5673]/20 via-[#5a94b0]/15 to-[#ece5d7]',
  },
  ciencia: {
    label: 'Ciencia y Salud',
    shortLabel: 'Ciencia y Salud',
    badgeClass: 'bg-[#5c4b8a]/12 text-[#483a70] dark:bg-[#b5a4e8]/20 dark:text-[#d0c4f5]',
    dotClass: 'bg-[#5c4b8a] dark:bg-[#b5a4e8]',
    placeholderBg: 'from-[#5c4b8a]/20 via-[#9b8bc7]/15 to-[#ece5d7]',
  },
  entretenimiento: {
    label: 'Cultura, Juegos y Deportes',
    shortLabel: 'Cultura y Deportes',
    badgeClass: 'bg-[#946218]/12 text-[#734a10] dark:bg-[#e9b96a]/20 dark:text-[#f2cfa0]',
    dotClass: 'bg-[#946218] dark:bg-[#e9b96a]',
    placeholderBg: 'from-[#946218]/20 via-[#d9aa63]/15 to-[#ece5d7]',
  },
};

export function formatRelativeTime(isoDate: string | null): string {
  if (!isoDate) return 'Reciente';
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return 'Reciente';
  const diffMin = Math.max(1, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `Hace ${diffHrs} h`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return 'Ayer';
  return `Hace ${diffDays} días`;
}

export function formatQuoteDate(isoDate: string | null): string {
  const ms = isoDate ? Date.parse(isoDate) : Number.NaN;
  if (!Number.isFinite(ms)) return 'Dato antiguo';
  return `Dato del ${new Date(ms).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function formatQuotePrice(price: number | null, currency: string, symbol: string): string {
  if (price === null || !Number.isFinite(price)) return '—';
  if (symbol === 'CLP=X') {
    return `$${price.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
  }
  if (symbol === '^GSPC' || symbol === '^IXIC' || symbol === 'SPIPSA.SN') {
    return price.toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  }
  if (currency === 'CLP') {
    return `$${price.toLocaleString('es-CL', { maximumFractionDigits: price >= 100 ? 0 : 1 })}`;
  }
  return `US$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatVolume(volume: number | null | undefined): string {
  if (volume === null || volume === undefined || !Number.isFinite(volume) || volume <= 0) return '—';
  if (volume >= 1_000_000_000) {
    return `${(volume / 1_000_000_000).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} B`;
  }
  if (volume >= 1_000_000) {
    return `${(volume / 1_000_000).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;
  }
  if (volume >= 1_000) {
    return `${Math.round(volume / 1_000).toLocaleString('es-CL')} mil`;
  }
  return volume.toLocaleString('es-CL');
}

export function getExchangeBadgeMeta(state: ExchangeState): {
  pillClass: string;
  dotClass: string;
} {
  if (state === 'open') {
    return {
      pillClass: 'border-[var(--ok)]/30 bg-[var(--ok-soft)] text-[var(--ok)]',
      dotClass: 'bg-[var(--ok)] animate-pulse',
    };
  }
  if (state === 'pre' || state === 'post') {
    return {
      pillClass: 'border-[var(--warn)]/30 bg-[var(--warn-soft)] text-[var(--warn)]',
      dotClass: 'bg-[var(--warn)]',
    };
  }
  return {
    pillClass: 'border-[var(--line)] bg-[var(--paper-muted)] text-[var(--ink-soft)]',
    dotClass: 'bg-[var(--ink-soft)]/70',
  };
}

export function getExchangeShortName(exchange: ExchangeStatus): string {
  return exchange.id === 'ny' ? 'Wall Street' : 'Santiago';
}
