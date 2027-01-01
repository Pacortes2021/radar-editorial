import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { MarketHistory } from '../../../shared/types';
import { formatClock, formatDay, formatNumber } from '../lib/markets';

interface PriceChartProps {
  history: MarketHistory;
  name: string;
  formatValue: (price: number) => string;
}

const HEIGHT = 232;
const TOP = 14;
const BOTTOM = 26;
const RIGHT = 8;
const MIN_LABEL_GAP = 46;

interface Tick {
  x: number;
  label: string;
}

/** Fecha local (YYYY-MM-DD) de un punto diario u horario. */
export function dayOf(at: string): string {
  return at.length === 10 ? at : new Intl.DateTimeFormat('en-CA').format(new Date(at));
}

export function describePoint(at: string): string {
  return at.length === 10 ? formatDay(at, 'dated') : `${formatDay(dayOf(at), 'weekday')}, ${formatClock(at)}`;
}

/** Escala vertical con valores redondos (1, 2, 2,5 o 5 por cada potencia de diez). */
function niceScale(min: number, max: number): { ticks: number[]; decimals: number } {
  const spread = max - min || Math.abs(max) * 0.02 || 1;
  const rough = spread / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const factor = [1, 2, 2.5, 5, 10].find((f) => f * power >= rough) ?? 10;
  const step = factor * power;
  const ticks: number[] = [];
  for (let i = Math.floor(min / step); i <= Math.ceil(max / step); i += 1) ticks.push(i * step);
  const decimals = Math.max(0, -Math.floor(Math.log10(power)) + (factor === 2.5 ? 1 : 0) - (factor === 10 ? 1 : 0));
  return { ticks, decimals };
}

/** Marcas de fecha: días en una semana, semanas en un mes y meses en los períodos largos. */
function dateTicks(history: MarketHistory, xOfDay: (day: string) => number | null): Tick[] {
  const ticks: Tick[] = [];
  const add = (day: string, label: string) => {
    const x = xOfDay(day);
    if (x !== null) ticks.push({ x, label });
  };
  const days = Array.from(new Set(history.points.map((p) => dayOf(p.at))));
  if (history.intraday) {
    days.slice(1).forEach((day) => add(day, formatDay(day)));
  } else if (history.range === '1m') {
    for (let ms = Date.parse(history.to); ms >= Date.parse(history.from); ms -= 7 * 86_400_000) {
      const day = new Date(ms).toISOString().slice(0, 10);
      add(day, formatDay(day));
    }
    ticks.reverse();
  } else {
    const cursor = new Date(`${history.from.slice(0, 7)}-01T00:00:00Z`);
    for (; cursor.toISOString().slice(0, 10) <= history.to; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
      const day = cursor.toISOString().slice(0, 10);
      if (day < history.from) continue;
      add(day, cursor.getUTCMonth() === 0 ? day.slice(0, 4) : formatDay(day).replace(/^\d+ /, ''));
    }
  }
  return ticks;
}

export function PriceChart({ history, name, formatValue }: PriceChartProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const { points } = history;

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => setActive(null), [history]);

  const plot = useMemo(() => {
    if (width === 0) return null;
    const prices = points.map((p) => p.price);
    const { ticks, decimals } = niceScale(Math.min(...prices), Math.max(...prices));
    const low = ticks[0];
    const high = ticks[ticks.length - 1];
    const left = Math.max(...ticks.map((t) => formatNumber(t, decimals).length)) * 7 + 10;
    const innerWidth = width - left - RIGHT;
    const yOf = (price: number) => TOP + (1 - (price - low) / (high - low)) * (HEIGHT - TOP - BOTTOM);

    // En la semana, las horas sin operaciones se saltan; en los demás períodos el eje es el calendario real,
    // para que se note si los datos empiezan tarde o terminan antes.
    const start = Math.min(Date.parse(points[0].at), Date.parse(history.from));
    const end = Date.parse(history.to);
    const xOfTime = (ms: number) => left + ((ms - start) / (end - start)) * innerWidth;
    const xs = points.map((p, i) =>
      history.intraday ? left + (i / (points.length - 1)) * innerWidth : xOfTime(Date.parse(p.at)),
    );
    const xOfDay = (day: string): number | null => {
      if (!history.intraday) return xOfTime(Date.parse(day));
      const index = points.findIndex((p) => dayOf(p.at) === day);
      return index === -1 ? null : xs[index];
    };

    const dates: Tick[] = [];
    for (const tick of dateTicks(history, xOfDay).reverse()) {
      if (dates.length === 0 || dates[dates.length - 1].x - tick.x >= MIN_LABEL_GAP) dates.push(tick);
    }
    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)} ${yOf(p.price).toFixed(1)}`).join('');
    return { ticks, decimals, left, yOf, xs, dates, line };
  }, [history, points, width]);

  const moveTo = (event: PointerEvent<HTMLDivElement>) => {
    if (!plot) return;
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    plot.xs.forEach((px, i) => {
      if (Math.abs(px - x) < Math.abs(plot.xs[nearest] - x)) nearest = i;
    });
    setActive(nearest);
  };

  const last = points.length - 1;
  const handleKeyDown = (event: KeyboardEvent) => {
    const from = active ?? last;
    const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, next)));
  };

  const shown = points[active ?? last];

  return (
    <div
      ref={boxRef}
      role="slider"
      tabIndex={0}
      aria-label={`Gráfico del precio de ${name}. Usa las flechas para recorrerlo.`}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={active ?? last}
      aria-valuetext={`${describePoint(shown.at)}: ${formatValue(shown.price)}`}
      onPointerMove={moveTo}
      onPointerDown={moveTo}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={handleKeyDown}
      style={{ height: HEIGHT }}
      className="relative w-full cursor-crosshair touch-pan-y rounded-sm outline-offset-4 select-none focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    >
      {plot && (
        <>
          <svg width={width} height={HEIGHT} aria-hidden="true" className="block text-[11px] tabular-nums">
            {plot.ticks.map((tick) => (
              <g key={tick}>
                <line x1={plot.left} x2={width - RIGHT} y1={plot.yOf(tick)} y2={plot.yOf(tick)} stroke="var(--line)" />
                <text x={plot.left - 8} y={plot.yOf(tick)} dy="0.35em" textAnchor="end" fill="var(--ink-soft)">
                  {formatNumber(tick, plot.decimals)}
                </text>
              </g>
            ))}
            {plot.dates.map(({ x, label }) => (
              <text
                key={`${label}-${x}`}
                x={Math.min(x, width - RIGHT)}
                y={HEIGHT - 6}
                textAnchor={x > width - RIGHT - 18 ? 'end' : x < plot.left + 14 ? 'start' : 'middle'}
                fill="var(--ink-soft)"
              >
                {label}
              </text>
            ))}
            {active !== null && (
              <line x1={plot.xs[active]} x2={plot.xs[active]} y1={TOP} y2={HEIGHT - BOTTOM} stroke="var(--ink-soft)" />
            )}
            <path d={plot.line} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <circle
              cx={plot.xs[active ?? last]}
              cy={plot.yOf(shown.price)}
              r="4.5"
              fill="var(--accent)"
              stroke="var(--paper-elevated)"
              strokeWidth="2"
            />
          </svg>
          {active !== null && (
            <div
              aria-hidden="true"
              style={{ left: Math.min(width - 72, Math.max(72, plot.xs[active])) }}
              className="pointer-events-none absolute -top-5 -translate-x-1/2 rounded-md bg-[var(--ink)] px-2.5 py-1 text-center whitespace-nowrap text-[var(--paper)]"
            >
              <span className="block text-sm font-semibold tabular-nums">{formatValue(points[active].price)}</span>
              <span className="block text-[11px]">{describePoint(points[active].at)}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
