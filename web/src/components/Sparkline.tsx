interface SparklineProps {
  values: number[];
  width?: number;
  height?: number;
}

/** Tendencia de los últimos cierres. Va en tinta neutra: el alza o baja del día la dice el número de al lado. */
export function Sparkline({ values, width = 56, height = 22 }: SparklineProps) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const pad = 3;
  const points = values.map((v, i) => [
    pad + (i / (values.length - 1)) * (width - pad * 2),
    height - pad - ((v - min) / range) * (height - pad * 2),
  ]);
  const [endX, endY] = points[points.length - 1];

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" aria-hidden="true">
      <polyline
        fill="none"
        stroke="var(--ink-soft)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
      />
      <circle cx={endX} cy={endY} r="2.25" fill="var(--ink)" />
    </svg>
  );
}
