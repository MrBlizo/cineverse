import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Small SVG charts following the house rules: one axis, bars ≤ 24px with a
 * 4px rounded data end and a square baseline, 2px surface gap between stacked
 * segments, recessive grid, hover tooltip on every column.
 */

export interface Series {
  name: string;
  /** CSS colour, e.g. "var(--viz-1)". */
  color: string;
}

export interface Column {
  label: string;
  values: number[];
  tooltip: ReactNode;
}

/** Round tick step (1, 2 or 5 × 10ⁿ, never below 1) giving about four gridlines. */
function niceScale(v: number) {
  const raw = Math.max(v, 1) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  const step = Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p);
  const max = Math.max(step, Math.ceil(v / step) * step);
  return { step, max };
}

/** Path for a bar with rounded top corners and a square bottom. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function BarChart({
  columns,
  series,
  height = 220,
  format = (v: number) => String(Math.round(v)),
  ariaLabel,
}: {
  columns: Column[];
  series: Series[];
  height?: number;
  format?: (v: number) => string;
  ariaLabel: string;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const left = 44;
  const bottom = 26;
  const top = 10;
  const plotW = width - left - 6;
  const plotH = height - bottom - top;
  const totals = columns.map((c) => c.values.reduce((a, b) => a + b, 0));
  const { step, max } = niceScale(Math.max(...totals, 0));
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const band = plotW / Math.max(1, columns.length);
  const barW = Math.min(24, band * 0.62);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const empty = totals.every((t) => t === 0);

  return (
    <div className="chart" ref={wrap}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={width - 6} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={left - 8} y={y(t)} className="chart-tick" textAnchor="end" dominantBaseline="middle">
              {format(t)}
            </text>
          </g>
        ))}
        {columns.map((c, i) => {
          const cx = left + band * i + band / 2;
          let acc = 0;
          const visible = c.values.map((v, s) => ({ v, s })).filter((x) => x.v > 0);
          return (
            <g key={c.label + i} className={hover === i ? "col hover" : "col"}>
              {visible.map(({ v, s }, k) => {
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                const isTop = k === visible.length - 1;
                const gap = k > 0 ? 2 : 0; // surface gap between stacked segments
                const h = Math.max(0, y0 - y1 - gap);
                return isTop ? (
                  <path key={s} d={topRounded(cx - barW / 2, y1, barW, h, 4)} fill={series[s].color} />
                ) : (
                  <rect key={s} x={cx - barW / 2} y={y1} width={barW} height={h} fill={series[s].color} />
                );
              })}
              <text x={cx} y={height - 8} className="chart-tick" textAnchor="middle">
                {c.label}
              </text>
              <rect
                x={left + band * i}
                y={top}
                width={band}
                height={plotH}
                className="chart-hit"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            </g>
          );
        })}
        <line x1={left} x2={width - 6} y1={y(0)} y2={y(0)} className="chart-axis" />
      </svg>
      {empty && <div className="chart-empty muted-small">No dated activity here yet.</div>}
      {hover !== null && !empty && (
        <div
          className="chart-tip glass"
          style={{
            left: Math.min(Math.max(left + band * hover + band / 2, 90), width - 90),
            top: Math.max(0, y(totals[hover]) - 12),
          }}
        >
          {columns[hover].tooltip}
        </div>
      )}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.name}>
          <i style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

/** Ranked horizontal bars with the value written at the end of each bar. */
export function RankBars({ rows, color = "var(--viz-1)", unit }: { rows: { name: string; count: number; hint?: string }[]; color?: string; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="rank-bars">
      {rows.map((r) => (
        <li key={r.name} title={r.hint ? `${r.name}: ${r.hint}` : `${r.name}: ${r.count} ${unit}`}>
          <span className="rank-name">{r.name}</span>
          <span className="rank-track">
            <span className="rank-fill" style={{ width: `${(r.count / max) * 100}%`, background: color }} />
          </span>
          <span className="rank-value">{r.count}</span>
        </li>
      ))}
    </ul>
  );
}
