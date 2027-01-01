/** Gráficos SVG ligeros para analíticas (con tooltip al pasar el cursor). */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

/** Ancho real del contenedor, para que el texto del SVG no se escale. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

export interface XYSeries {
  name: string;
  color: string;
  values: number[];
  width?: number;
  dash?: string;
}

export interface XYBand {
  name: string;
  color: string;
  lo: number[];
  hi: number[];
  opacity?: number;
}

export function XYChart(props: {
  x: number[];
  lines: XYSeries[];
  bands?: XYBand[];
  area?: { color: string; values: number[]; baseline?: number };
  height?: number;
  yFmt?: (v: number) => string;
  xFmt?: (v: number, i: number) => string;
  refLines?: { y: number; label: string; color: string }[];
  legend?: boolean;
}) {
  const H = props.height ?? 240;
  const pad = { l: 64, r: 12, t: 10, b: 24 };
  const [box, W] = useWidth();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const yFmt = props.yFmt ?? ((v: number) => v.toFixed(0));
  const xFmt = props.xFmt ?? ((v: number) => String(v));
  const n = props.x.length;
  const all = [
    ...props.lines.flatMap((l) => l.values),
    ...(props.bands ?? []).flatMap((b) => [...b.lo, ...b.hi]),
    ...(props.area ? [...props.area.values, props.area.baseline ?? props.area.values[0]] : []),
    ...(props.refLines ?? []).map((r) => r.y),
  ].filter(Number.isFinite);
  const minY = Math.min(...all);
  const maxY = Math.max(...all);
  const ticks = niceTicks(minY, maxY);
  const y0 = Math.min(minY, ticks[0] ?? minY);
  const y1 = Math.max(maxY, ticks[ticks.length - 1] ?? maxY);
  const sx = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
  const sy = (v: number) => pad.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - pad.t - pad.b);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join('');
  const bandPath = (lo: number[], hi: number[]) =>
    `${hi.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join('')}${lo
      .map((_, k) => { const i = lo.length - 1 - k; return `L${sx(i).toFixed(1)},${sy(lo[i]).toFixed(1)}`; }).join('')}Z`;
  const xTicks = useMemo(() => {
    const k = Math.min(Math.max(2, Math.floor(W / 120)), n);
    return Array.from({ length: k }, (_, j) => Math.round((j / Math.max(1, k - 1)) * (n - 1)));
  }, [n, W]);

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || n === 0) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const tipLeft = hover !== null ? `${(sx(hover) / W) * 100}%` : '0';
  return (
    <div className="viz" ref={box}>
      {!n && <div className="empty">Sin datos todavía.</div>}
      {props.legend !== false && props.lines.length + (props.bands?.length ?? 0) > 1 && (
        <div className="legend">
          {props.bands?.map((b) => <span key={b.name}><i style={{ background: b.color, opacity: b.opacity ?? 0.3 }} />{b.name}</span>)}
          {props.lines.map((l) => <span key={l.name}><i style={{ background: l.color }} />{l.name}</span>)}
        </div>
      )}
      {n > 0 && <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width={W} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img">
        <g className="grid">
          {ticks.map((t) => <line key={t} x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} />)}
        </g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={pad.l - 8} y={sy(t) + 4} textAnchor="end">{yFmt(t)}</text>)}
          {xTicks.map((i) => <text key={i} x={sx(i)} y={H - 6} textAnchor="middle">{xFmt(props.x[i], i)}</text>)}
        </g>
        {props.bands?.map((b) => <path key={b.name} d={bandPath(b.lo, b.hi)} fill={b.color} opacity={b.opacity ?? 0.3} />)}
        {props.area && (
          <path
            d={`${path(props.area.values)}L${sx(n - 1)},${sy(props.area.baseline ?? y0)}L${sx(0)},${sy(props.area.baseline ?? y0)}Z`}
            fill={props.area.color}
            opacity={0.25}
          />
        )}
        {props.refLines?.map((r) => (
          <g key={r.label}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(r.y)} y2={sy(r.y)} stroke={r.color} strokeDasharray="4 4" strokeWidth={1.5} />
            <text x={W - pad.r - 4} y={sy(r.y) - 5} textAnchor="end" fill="var(--text-2)" fontSize={11}>{r.label}</text>
          </g>
        ))}
        {props.lines.map((l) => (
          <path key={l.name} d={path(l.values)} fill="none" stroke={l.color} strokeWidth={l.width ?? 2} strokeDasharray={l.dash} strokeLinejoin="round" />
        ))}
        {hover !== null && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeDasharray="3 3" />
            {props.lines.map((l) => Number.isFinite(l.values[hover]) && (
              <circle key={l.name} cx={sx(hover)} cy={sy(l.values[hover])} r={4} fill={l.color} stroke="var(--bg)" strokeWidth={2} />
            ))}
          </g>
        )}
      </svg>}
      {hover !== null && (
        <div className="viz-tip" style={{ left: tipLeft, top: 0 }}>
          <div className="muted">{xFmt(props.x[hover], hover)}</div>
          {props.bands?.map((b) => <div key={b.name}>{b.name}: {yFmt(b.lo[hover])} – {yFmt(b.hi[hover])}</div>)}
          {props.lines.map((l) => <div key={l.name}><b>{l.name}</b>: {yFmt(l.values[hover])}</div>)}
          {props.area && !props.lines.length && <div>{yFmt(props.area.values[hover])}</div>}
        </div>
      )}
    </div>
  );
}

export interface BarItem {
  label: string;
  value: number;
  tip?: ReactNode;
}

/** Barras con signo: positivas en azul, negativas en rojo (par divergente). */
export function BarChart(props: { items: BarItem[]; height?: number; yFmt?: (v: number) => string; single?: string }) {
  const H = props.height ?? 220;
  const pad = { l: 64, r: 8, t: 10, b: 28 };
  const [box, W] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const yFmt = props.yFmt ?? ((v: number) => v.toFixed(0));
  const items = props.items;
  if (!items.length) return <div className="empty" ref={box}>Sin datos todavía.</div>;
  const vals = items.map((i) => i.value);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const y0 = Math.min(0, ticks[0]);
  const y1 = Math.max(0, ticks[ticks.length - 1]);
  const sy = (v: number) => pad.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - pad.t - pad.b);
  const bw = (W - pad.l - pad.r) / items.length;
  const barW = Math.max(4, Math.min(48, bw - 4));
  const every = Math.max(1, Math.ceil(items.length / Math.max(2, Math.floor(W / 48))));
  return (
    <div className="viz" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} onPointerLeave={() => setHover(null)} role="img">
        <g className="grid">{ticks.map((t) => <line key={t} x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} />)}</g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={pad.l - 8} y={sy(t) + 4} textAnchor="end">{yFmt(t)}</text>)}
          {items.map((it, i) => i % every === 0 && (
            <text key={i} x={pad.l + bw * i + bw / 2} y={H - 8} textAnchor="middle">{it.label}</text>
          ))}
        </g>
        <line x1={pad.l} x2={W - pad.r} y1={sy(0)} y2={sy(0)} stroke="var(--muted)" />
        {items.map((it, i) => {
          const x = pad.l + bw * i + (bw - barW) / 2;
          const top = sy(Math.max(0, it.value));
          const h = Math.max(1, Math.abs(sy(it.value) - sy(0)));
          const color = props.single ?? (it.value >= 0 ? 'var(--series-1)' : 'var(--sell)');
          return (
            <g key={i} onPointerEnter={() => setHover(i)}>
              <rect x={pad.l + bw * i} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              <rect x={x} y={top} width={barW} height={h} rx={Math.min(4, barW / 2)} fill={color} opacity={hover === null || hover === i ? 1 : 0.55} />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="viz-tip" style={{ left: `${((pad.l + bw * hover + bw / 2) / W) * 100}%`, top: 0 }}>
          <b>{items[hover].label}</b>
          <div>{items[hover].tip ?? yFmt(items[hover].value)}</div>
        </div>
      )}
    </div>
  );
}
