import type { ExchangeStatus } from '../shared/types.js';

type ExchangeId = ExchangeStatus['id'];

export interface TradingSession {
  /** Minutos desde medianoche, hora local de la bolsa. */
  open: number;
  close: number;
  isHalfDay: boolean;
}

const OPEN = 9 * 60 + 30;
const CLOSE = 16 * 60;
const HALF_DAY_CLOSE = 13 * 60;

const SUN = 0;
const MON = 1;
const TUE = 2;
const WED = 3;
const THU = 4;
const FRI = 5;
const SAT = 6;

// Las fechas se manejan como días UTC para no depender de la zona horaria del computador.
function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function toKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isWeekend(date: Date): boolean {
  return date.getUTCDay() === SAT || date.getUTCDay() === SUN;
}

/** Domingo de Pascua (algoritmo gregoriano de Meeus/Jones/Butcher). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utcDate(year, Math.floor(n / 31), (n % 31) + 1);
}

/** n-ésimo día de la semana del mes; n = -1 devuelve el último. */
function nthWeekday(year: number, month: number, weekday: number, n: number): Date {
  if (n === -1) {
    const last = utcDate(year, month + 1, 0);
    return addDays(last, -((last.getUTCDay() - weekday + 7) % 7));
  }
  const first = utcDate(year, month, 1);
  return addDays(first, ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7);
}

/** NYSE: si cae domingo se celebra el lunes; si cae sábado, el viernes anterior. */
function nyseObserved(date: Date): Date {
  if (date.getUTCDay() === SUN) return addDays(date, 1);
  if (date.getUTCDay() === SAT) return addDays(date, -1);
  return date;
}

function nyseCalendar(year: number): { holidays: Set<string>; halfDays: Set<string> } {
  const newYear = utcDate(year, 1, 1);
  const thanksgiving = nthWeekday(year, 11, THU, 4);
  const holidays = new Set(
    [
      // Única excepción: si Año Nuevo cae sábado, el NYSE no cierra el viernes 31.
      newYear.getUTCDay() === SAT ? newYear : nyseObserved(newYear),
      nthWeekday(year, 1, MON, 3),
      nthWeekday(year, 2, MON, 3),
      addDays(easterSunday(year), -2),
      nthWeekday(year, 5, MON, -1),
      nyseObserved(utcDate(year, 6, 19)),
      nyseObserved(utcDate(year, 7, 4)),
      nthWeekday(year, 9, MON, 1),
      thanksgiving,
      nyseObserved(utcDate(year, 12, 25)),
    ].map(toKey),
  );
  const halfDays = new Set([utcDate(year, 7, 3), addDays(thanksgiving, 1), utcDate(year, 12, 24)].map(toKey));
  return { holidays, halfDays };
}

/** Ley 19.668: martes a jueves se corre al lunes anterior; viernes, al lunes siguiente. */
function chileMovable(date: Date): Date {
  const day = date.getUTCDay();
  if (day === TUE || day === WED || day === THU) return addDays(date, MON - day);
  if (day === FRI) return addDays(date, 3);
  return date;
}

/** Día de los Pueblos Indígenas: solsticio de junio en hora de Chile (UTC-4). Aproximación de Meeus. */
function chileIndigenousDay(year: number): Date {
  const y = (year - 2000) / 1000;
  const julianDay = 2451716.56767 + 365241.62603 * y + 0.00325 * y ** 2 + 0.00888 * y ** 3;
  const chileLocal = new Date((julianDay - 2440587.5) * 86_400_000 - 4 * 3_600_000);
  return utcDate(year, 6, chileLocal.getUTCDate());
}

/** Ley 20.299: si cae martes se corre al viernes anterior; si cae miércoles, al viernes siguiente. */
function chileReformationDay(year: number): Date {
  const date = utcDate(year, 10, 31);
  if (date.getUTCDay() === TUE) return addDays(date, -4);
  if (date.getUTCDay() === WED) return addDays(date, 2);
  return date;
}

function santiagoCalendar(year: number): { holidays: Set<string>; halfDays: Set<string> } {
  const goodFriday = addDays(easterSunday(year), -2);
  const dates = [
    utcDate(year, 1, 1),
    goodFriday,
    utcDate(year, 5, 1),
    utcDate(year, 5, 21),
    chileIndigenousDay(year),
    chileMovable(utcDate(year, 6, 29)),
    utcDate(year, 7, 16),
    utcDate(year, 8, 15),
    utcDate(year, 9, 18),
    utcDate(year, 9, 19),
    chileMovable(utcDate(year, 10, 12)),
    chileReformationDay(year),
    utcDate(year, 11, 1),
    utcDate(year, 12, 8),
    utcDate(year, 12, 25),
    utcDate(year, 12, 31), // feriado bancario: la bolsa no opera
  ];
  // "Sándwich" fijos por ley: lunes 2 de enero, lunes o viernes 17 y viernes 20 de septiembre.
  const jan2 = utcDate(year, 1, 2);
  if (jan2.getUTCDay() === MON) dates.push(jan2);
  const sep17 = utcDate(year, 9, 17);
  if (sep17.getUTCDay() === MON || sep17.getUTCDay() === FRI) dates.push(sep17);
  const sep20 = utcDate(year, 9, 20);
  if (sep20.getUTCDay() === FRI) dates.push(sep20);

  const holidays = new Set(dates.map(toKey));
  const lastSessionBefore = (date: Date): string => {
    let d = addDays(date, -1);
    while (isWeekend(d) || holidays.has(toKey(d))) d = addDays(d, -1);
    return toKey(d);
  };
  const halfDays = new Set([
    toKey(addDays(goodFriday, -1)),
    lastSessionBefore(utcDate(year, 9, 18)),
    toKey(utcDate(year, 12, 24)),
    lastSessionBefore(utcDate(year, 12, 31)),
  ]);
  return { holidays, halfDays };
}

/**
 * Horario de la bolsa para una fecha local (YYYY-MM-DD), o null si ese día no opera.
 * Solo cubre feriados permanentes: un cierre decretado por única vez no aparece aquí.
 */
export function getTradingSession(exchange: ExchangeId, dateKey: string): TradingSession | null {
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (isWeekend(date)) return null;
  const { holidays, halfDays } = (exchange === 'ny' ? nyseCalendar : santiagoCalendar)(date.getUTCFullYear());
  if (holidays.has(dateKey)) return null;
  const isHalfDay = halfDays.has(dateKey);
  return { open: OPEN, close: isHalfDay ? HALF_DAY_CLOSE : CLOSE, isHalfDay };
}

/** Próximo día con operaciones después de una fecha local (YYYY-MM-DD). */
export function nextTradingDay(exchange: ExchangeId, dateKey: string): string {
  let date = addDays(new Date(`${dateKey}T00:00:00Z`), 1);
  while (!getTradingSession(exchange, toKey(date))) date = addDays(date, 1);
  return toKey(date);
}
