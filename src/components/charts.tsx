"use client";

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { signedMoney } from "@/lib/format";

/*
 * Single-series charts on the card surface (ink-900). The series colour is the
 * theme's pen ink (iris), validated per theme: lightness band, chroma floor, ≥3:1 contrast.
 * Text always uses ink tokens, never the series colour. Hairline grid, 2px lines,
 * ≥8px markers with a 2px surface ring, hit targets ≥24px, and a table fallback.
 */
const SERIES = "var(--color-iris)";
const SURFACE = "var(--color-ink-900)";
const GRID = "color-mix(in oklab, var(--color-edge) 8%, transparent)";
const AXIS = "color-mix(in oklab, var(--color-edge) 18%, transparent)";
const INK_MUTED = "var(--color-muted)";

/** Rendered width of a container, kept in state via ResizeObserver (no ref reads during render). */
function useWidth(ref: RefObject<HTMLElement | null>, fallback: number) {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, fallback]);
  return w;
}

type Tip = { x: number; y: number; lines: [string, string][] } | null;

function Tooltip({ tip, width }: { tip: Tip; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 70), width - 70);
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-xl border border-edge/10 bg-ink-800/95 px-3 py-2 text-xs shadow-xl backdrop-blur"
      style={{ left, top: tip.y - 10 }}
    >
      {tip.lines.map(([value, label], i) => (
        <div key={i} className="flex items-baseline gap-2 whitespace-nowrap">
          <span className="num text-sm font-semibold text-fg">{value}</span>
          <span className="text-muted">{label}</span>
        </div>
      ))}
    </div>
  );
}

/* ───────── Calibration: how sure they said vs. how often they were right ───────── */

export type Bucket = { lo: number; hi: number; n: number; predicted: number; actual: number };

/**
 * One dot per confidence level against the "spot on" diagonal. A stem ties each
 * dot to where it should have been, so the gap is what you see; dots are never
 * joined to each other, because that zigzag looks like a trend and isn't one.
 */
export function CalibrationChart({ buckets }: { buckets: Bucket[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  // Coordinates follow the real pixel width so text stays 11px at any size.
  const W = Math.round(useWidth(box, 320));
  const H = Math.round(Math.min(340, Math.max(280, W * 0.7)));
  const pad = { l: 38, r: 16, t: 48, b: 58 };
  const x = (p: number) => pad.l + p * (W - pad.l - pad.r);
  const y = (p: number) => pad.t + (1 - p) * (H - pad.t - pad.b);
  const rows = buckets.filter((b) => b.n > 0);
  const slope = (Math.atan2(y(1) - y(0), x(1) - x(0)) * 180) / Math.PI;

  // Counts sit on the far side of the dot from its stem; close neighbours step outward.
  const placed: { cx: number; ty: number }[] = [];
  const dots = rows.map((b) => {
    const cx = x(b.predicted);
    const cy = y(b.actual);
    const r = Math.min(9, 4 + Math.sqrt(b.n));
    const dir = b.actual >= b.predicted ? -1 : 1;
    let ty = cy + dir * (r + 10);
    while (placed.some((p) => Math.abs(p.cx - cx) < 26 && Math.abs(p.ty - ty) < 13)) ty += dir * 13;
    placed.push({ cx, ty });
    return { b, cx, cy, r, ty };
  });

  return (
    <div ref={box} className="relative" onPointerLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="How sure versus how often right; the table below has the numbers">
        <polygon points={`${x(0)},${y(0)} ${x(0)},${y(1)} ${x(1)},${y(1)}`} fill="var(--color-sky)" opacity={0.07} />
        <polygon points={`${x(0)},${y(0)} ${x(1)},${y(0)} ${x(1)},${y(1)}`} fill="var(--color-gold)" opacity={0.07} />
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} />
            <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill={INK_MUTED} className="num">
              {t * 100}%
            </text>
            <text x={x(t)} y={H - 26} textAnchor={t === 1 ? "end" : t === 0 ? "start" : "middle"} fontSize="11" fill={INK_MUTED} className="num">
              {t * 100}%
            </text>
          </g>
        ))}
        <text x={0} y={12} fontSize="12" fontWeight={600} fill="var(--color-soft)">
          How often right
        </text>
        <text x={x(1)} y={H - 6} textAnchor="end" fontSize="12" fontWeight={600} fill="var(--color-soft)">
          How sure →
        </text>

        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="color-mix(in oklab, var(--color-edge) 40%, transparent)" strokeWidth={1.5} strokeDasharray="4 4" />
        <text transform={`translate(${x(0.2)} ${y(0.2)}) rotate(${slope})`} dy={-7} textAnchor="middle" fontSize="11" fill={INK_MUTED}>
          Spot on
        </text>

        {dots.map(({ b, cx, cy }) => (
          <line key={b.lo} x1={cx} x2={cx} y1={y(b.predicted)} y2={cy} stroke={SERIES} strokeWidth={2} opacity={0.5} />
        ))}
        {/* Over the stems, under the dots, so a line never strikes through a label. */}
        <text y={y(1) + 20} fontSize="12" fontWeight={600} fill="var(--color-sky)" stroke={SURFACE} strokeWidth={3} paintOrder="stroke">
          <tspan x={x(0) + 10}>Not sure</tspan>
          <tspan x={x(0) + 10} dy={15}>
            enough
          </tspan>
        </text>
        <text x={x(1) - 10} y={y(0) - 12} textAnchor="end" fontSize="12" fontWeight={600} fill="var(--color-gold)" stroke={SURFACE} strokeWidth={3} paintOrder="stroke">
          Too sure
        </text>
        {dots.map(({ b, cx, cy, r, ty }) => {
          const right = Math.round(b.actual * b.n);
          const show = () =>
            setTip({
              x: cx,
              y: cy,
              lines: [
                [`${Math.round(b.predicted * 100)}%`, "sure"],
                [`${Math.round(b.actual * 100)}%`, `right (${right} of ${b.n})`],
              ],
            });
          return (
            <g key={b.lo} tabIndex={0} onPointerEnter={show} onFocus={show} onBlur={() => setTip(null)} className="cursor-default outline-none">
              <circle cx={cx} cy={cy} r={Math.max(12, r + 6)} fill="transparent" />
              <circle cx={cx} cy={cy} r={r} fill={SERIES} stroke={SURFACE} strokeWidth={2} />
              <text x={cx} y={ty} dy="0.32em" textAnchor="middle" fontSize="12" fontWeight={600} fill="var(--color-fg)" stroke={SURFACE} strokeWidth={3} paintOrder="stroke" className="num">
                {right}/{b.n}
              </text>
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} width={W} />
      {/* Wrapped: a table ignores sr-only's 1px width and would widen the page on phones. */}
      <div className="sr-only">
        <table>
          <caption>How often picks were right at each level of confidence</caption>
          <thead>
            <tr>
              <th>How sure</th>
              <th>Calls</th>
              <th>How often right</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.lo}>
                <td>{Math.round(b.predicted * 100)}%</td>
                <td>{b.n}</td>
                <td>{Math.round(b.actual * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ───────── Cumulative profit over time (single series, crosshair) ───────── */

export function PnlChart({ points, tz }: { points: { t: number; v: number }[]; tz: string }) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box, 560);
  const W = Math.round(width);
  const H = 200;
  const pad = { l: 52, r: 14, t: 14, b: 26 };
  const gid = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);

  const series = useMemo(() => (points.length ? [{ t: points[0].t - 1, v: 0 }, ...points] : []), [points]);
  if (series.length < 2) return <p className="text-sm text-muted">No settled money bets yet.</p>;
  const t0 = series[0].t;
  const t1 = series[series.length - 1].t;
  const vs = series.map((p) => p.v);
  const lo = Math.min(0, ...vs);
  const hi = Math.max(0, ...vs);
  const span = hi - lo || 100;
  const step = niceStep(span / 3);
  const yMin = Math.floor(lo / step) * step;
  const yMax = Math.ceil(hi / step) * step || step;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * iw;
  const y = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * ih;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax + 1; v += step) ticks.push(v);
  const path = series.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const area = `${path}L${x(t1)},${y(0)}L${x(t0)},${y(0)}Z`;
  const last = series[series.length - 1];
  const fmtDate = (t: number) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(t);

  const onMove = (e: React.PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 1;
    for (let i = 1; i < series.length; i++) if (Math.abs(x(series[i].t) - px) < Math.abs(x(series[best].t) - px)) best = i;
    setHover(best);
  };
  const h = hover !== null ? series[hover] : null;
  const s = width / W;

  return (
    <div ref={box} className="relative touch-pan-y" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Cumulative profit, now ${signedMoney(last.v)}`}>
        <defs>
          <linearGradient id={`pnl-${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={SERIES} stopOpacity="0.16" />
            <stop offset="1" stopColor={SERIES} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? AXIS : GRID} />
            <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize="10" fill={INK_MUTED} className="num">
              {v === 0 ? "$0" : signedMoney(v)}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 6} fontSize="10" fill={INK_MUTED}>
          {fmtDate(points[0].t)}
        </text>
        <text x={W - pad.r} y={H - 6} fontSize="10" fill={INK_MUTED} textAnchor="end">
          {fmtDate(t1)}
        </text>
        <path d={area} fill={`url(#pnl-${gid})`} />
        <path d={path} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(last.t)} cy={y(last.v)} r={4.5} fill={SERIES} stroke={SURFACE} strokeWidth={2} />
        {h && (
          <>
            <line x1={x(h.t)} x2={x(h.t)} y1={pad.t} y2={H - pad.b} stroke="color-mix(in oklab, var(--color-edge) 28%, transparent)" />
            <circle cx={x(h.t)} cy={y(h.v)} r={5} fill={SERIES} stroke={SURFACE} strokeWidth={2} />
          </>
        )}
      </svg>
      {h && (
        <Tooltip
          tip={{ x: x(h.t) * s, y: y(h.v) * s, lines: [[signedMoney(h.v), `on ${fmtDate(h.t)}`]] }}
          width={width}
        />
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}

/* ───────── Horizontal bars: win rate by category ───────── */

export function CategoryBars({ rows }: { rows: { label: string; value: number; n: number; detail: string }[] }) {
  const [tip, setTip] = useState<Tip>(null);
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box, 300);
  if (rows.length === 0) return <p className="text-sm text-muted">No graded calls yet.</p>;
  return (
    <div ref={box} className="relative space-y-3" onPointerLeave={() => setTip(null)}>
      {rows.map((r) => {
        const show = (el: HTMLElement) => {
          const a = el.getBoundingClientRect();
          const b = box.current!.getBoundingClientRect();
          setTip({ x: a.left - b.left + a.width / 2, y: a.top - b.top, lines: [[`${Math.round(r.value * 100)}%`, "hit rate"], [r.detail, ""]] });
        };
        return (
          <div
            key={r.label}
            tabIndex={0}
            className="group grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 rounded-lg outline-none"
            onPointerEnter={(e) => show(e.currentTarget)}
            onFocus={(e) => show(e.currentTarget)}
            onBlur={() => setTip(null)}
          >
            <span className="truncate text-sm text-soft">{r.label}</span>
            <span className="relative h-3 rounded-r-[4px] bg-edge/[0.05]">
              <span
                className="absolute inset-y-0 left-0 origin-left animate-grow rounded-r-[4px] transition-[filter] group-hover:brightness-125"
                style={{ width: `${r.value * 100}%`, background: SERIES }}
              />
            </span>
            <span className="num text-right text-sm text-fg">{Math.round(r.value * 100)}%</span>
          </div>
        );
      })}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

/* ───────── Sparkline (figure, no hover: values live in the row) ───────── */

export function Sparkline({ points, width = 96, height = 28 }: { points: { t: number; v: number }[]; width?: number; height?: number }) {
  if (points.length < 2) return <span className="inline-block text-xs text-faint">—</span>;
  const vs = [0, ...points.map((p) => p.v)];
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const x = (t: number) => 2 + ((t - t0) / Math.max(1, t1 - t0)) * (width - 6);
  const y = (v: number) => 3 + (1 - (v - lo) / Math.max(1, hi - lo)) * (height - 6);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const last = points[points.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="overflow-visible">
      <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="color-mix(in oklab, var(--color-edge) 12%, transparent)" />
      <path d={d} fill="none" stroke="var(--color-faint)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last.t)} cy={y(last.v)} r={3} fill={last.v >= 0 ? "var(--color-yes)" : "var(--color-no)"} stroke={SURFACE} strokeWidth={1.5} />
    </svg>
  );
}
