import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries, CrosshairMode, HistogramSeries, LineSeries, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import { useApp, usePlan, type PaneConfig, type SessionMeta } from '../../store/app';
import { resolveTicket, useReplay, visibleBars } from '../../store/replay';
import { TIMEFRAMES, bucketStart, tfLabel } from '../../core/data';
import { BUILTIN_SCRIPTS, runScript, type UserScript } from '../../core/script';
import { chartAssist } from '../../core/mentor';
import { fmtPrice } from '../../core/instruments';
import type { Candle } from '../../core/types';
import { ScalperBar } from './ScalperBar';

interface LineDef {
  key: string;
  price: number;
  color: string;
  title: string;
  style: LineStyle;
  width?: 1 | 2 | 3 | 4;
  drag?: { kind: 'pos' | 'order' | 'ticket'; id: string; field: 'sl' | 'tp' | 'price' | 'entry' };
}

interface ScriptSeries {
  sig: string;
  series: ISeriesApi<'Line' | 'Histogram'>[];
  hlines: IPriceLine[];
}

const UP = '#26a69a';
const DOWN = '#ef5350';
const QUICK_TFS = ['1s', '15s', '1m', '5m', '15m', '1h', '4h', '1D'];

export function ChartPane(props: { index: number; config: PaneConfig; meta: SessionMeta; onChange: (c: PaneConfig) => void; hideDates?: boolean }) {
  const { index, config, meta } = props;
  const boxRef = useRef<HTMLDivElement>(null);
  const ohlcRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const linesRef = useRef<{ sig: string; lines: { def: LineDef; line: IPriceLine }[] }>({ sig: '', lines: [] });
  const scriptsRef = useRef(new Map<string, ScriptSeries>());
  const prevRef = useRef({ first: -1, len: 0, last: -1 });
  const markerSigRef = useRef('');
  const levelsRef = useRef<{ sig: string; levels: number[] }>({ sig: '', levels: [] });
  const dragRef = useRef<{ def: LineDef; line: IPriceLine; price: number } | null>(null);
  const rafRef = useRef(0);
  const scriptMarkers = useRef(new Map<string, { time: number; kind: string; text: string }[]>());
  const [hoverLine, setHoverLine] = useState(false);

  const active = useReplay((s) => s.activePane === index);
  const scalper = useReplay((s) => s.scalper);
  const pick = useReplay((s) => (s.ticket?.pick && s.ticket.symbol === config.symbol ? s.ticket.pick : null));
  const userScripts = useApp((s) => s.scripts);
  const plan = usePlan();
  const inst = meta.instruments[config.symbol];
  const allScripts = useMemo<UserScript[]>(() => [...BUILTIN_SCRIPTS, ...userScripts], [userScripts]);

  // ---------- creación del gráfico ----------
  useEffect(() => {
    const el = boxRef.current!;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: '#0d1016' }, textColor: '#8b95a5', fontSize: 11, attributionLogo: true, panes: { separatorColor: '#242a38' } },
      grid: { vertLines: { color: '#161a23' }, horzLines: { color: '#161a23' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#242a38' },
      timeScale: { borderColor: '#242a38', timeVisible: true, rightOffset: 8, barSpacing: 7 },
      localization: { locale: 'es-ES' },
    });
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false,
    });
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    chartRef.current = chart;
    candleRef.current = candle;
    volRef.current = vol;
    markersRef.current = createSeriesMarkers(candle, []);

    chart.subscribeCrosshairMove((p) => {
      const el2 = ohlcRef.current;
      if (!el2) return;
      const d = p.seriesData.get(candle) as Candle | undefined;
      if (!d) { el2.textContent = ''; return; }
      const dg = useReplay.getState().ctx?.instruments[config.symbol]?.digits ?? 5;
      el2.textContent = `O ${d.open.toFixed(dg)}  H ${d.high.toFixed(dg)}  L ${d.low.toFixed(dg)}  C ${d.close.toFixed(dg)}`;
    });
    chart.subscribeClick((p) => {
      const st = useReplay.getState();
      st.setActivePane(index);
      const t = st.ticket;
      if (t?.pick && p.point && t.symbol === config.symbol) {
        const price = candle.coordinateToPrice(p.point.y);
        if (price !== null) st.setTicketPrice(t.pick, Number(price.toFixed(inst.digits)));
      }
    });
    return () => {
      cancelAnimationFrame(rafRef.current);
      scriptsRef.current.clear();
      linesRef.current = { sig: '', lines: [] };
      chart.remove();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.symbol]);

  // ---------- cambio de temporalidad/símbolo ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    prevRef.current = { first: -1, len: 0, last: -1 };
    markerSigRef.current = '';
    levelsRef.current = { sig: '', levels: [] };
    chart.applyOptions({ timeScale: { secondsVisible: config.tf < 60, visible: !props.hideDates } });
    candleRef.current?.applyOptions({ priceFormat: { type: 'price', precision: inst.digits, minMove: 10 ** -inst.digits } });
    volRef.current?.applyOptions({ visible: config.showVolume });
    for (const s of scriptsRef.current.values()) {
      s.series.forEach((x) => chart.removeSeries(x));
    }
    scriptsRef.current.clear();
    render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.tf, config.symbol, config.showVolume, config.showLevels, JSON.stringify(config.scripts), allScripts, props.hideDates]);

  // ---------- suscripción al replay ----------
  useEffect(() => {
    const unsub = useReplay.subscribe((s, p) => {
      if (s.version !== p.version || s.ticket !== p.ticket || s.ticketActive !== p.ticketActive) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(render);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, allScripts]);

  function render() {
    const chart = chartRef.current;
    const candle = candleRef.current;
    if (!chart || !candle) return;
    const bars = visibleBars(config.symbol, config.tf);
    if (!bars.length) return;
    const prev = prevRef.current;
    const first = bars[0].time;
    const last = bars[bars.length - 1].time;
    const incremental = first === prev.first && (bars.length === prev.len || bars.length === prev.len + 1);
    const toCandle = (b: Candle) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close });
    const toVol = (b: Candle) => ({ time: b.time as UTCTimestamp, value: b.volume, color: b.close >= b.open ? 'rgba(38,166,154,.35)' : 'rgba(239,83,80,.35)' });
    if (incremental) {
      if (bars.length === prev.len + 1 && bars.length > 1) {
        candle.update(toCandle(bars[bars.length - 2]));
        volRef.current?.update(toVol(bars[bars.length - 2]));
      }
      candle.update(toCandle(bars[bars.length - 1]));
      volRef.current?.update(toVol(bars[bars.length - 1]));
    } else {
      candle.setData(bars.map(toCandle));
      volRef.current?.setData(bars.map(toVol));
      if (prev.first === -1) chart.timeScale().scrollToRealTime();
    }
    const newBar = !incremental || bars.length !== prev.len;
    prevRef.current = { first, len: bars.length, last };

    renderScripts(chart, bars, incremental);
    renderMarkers(bars, newBar);
    renderLines(bars, newBar);
    if (ohlcRef.current && !ohlcRef.current.dataset.hover) {
      const b = bars[bars.length - 1];
      ohlcRef.current.textContent = `O ${b.open.toFixed(inst.digits)}  H ${b.high.toFixed(inst.digits)}  L ${b.low.toFixed(inst.digits)}  C ${b.close.toFixed(inst.digits)}`;
    }
  }

  function renderScripts(chart: IChartApi, bars: Candle[], incremental: boolean) {
    const map = scriptsRef.current;
    let paneIdx = 1;
    const seen = new Set<string>();
    for (const ps of config.scripts) {
      const sc = allScripts.find((x) => x.id === ps.id);
      if (!sc) continue;
      seen.add(ps.id);
      const out = runScript(sc.code, bars, ps.inputs, sc.name);
      if (out.error) continue;
      const pane = out.overlay ? 0 : paneIdx++;
      const sig = `${pane}|${out.plots.map((p) => `${p.title}:${p.style}:${p.color}`).join(',')}|${out.hlines.map((h) => h.price).join(',')}`;
      let entry = map.get(ps.id);
      if (!entry || entry.sig !== sig) {
        if (entry) entry.series.forEach((x) => chart.removeSeries(x));
        const series = out.plots.map((p) =>
          p.style === 'histogram'
            ? chart.addSeries(HistogramSeries, { color: p.color, priceLineVisible: false, lastValueVisible: false, title: '' }, pane)
            : chart.addSeries(LineSeries, { color: p.color, lineWidth: p.lineWidth as 1 | 2 | 3 | 4, priceLineVisible: false, lastValueVisible: !out.overlay, crosshairMarkerVisible: false, title: '' }, pane),
        ) as ISeriesApi<'Line' | 'Histogram'>[];
        const hlines = series.length
          ? out.hlines.map((h) => series[0].createPriceLine({ price: h.price, color: h.color, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false, title: h.title }))
          : [];
        entry = { sig, series, hlines };
        map.set(ps.id, entry);
        incremental = false;
      }
      out.plots.forEach((p, k) => {
        const s = entry!.series[k];
        const pt = (i: number) => {
          const v = p.values[i];
          const time = bars[i].time as UTCTimestamp;
          if (!Number.isFinite(v)) return { time };
          return p.style === 'histogram' ? { time, value: v, color: v >= 0 ? 'rgba(0,168,136,.6)' : 'rgba(239,83,80,.6)' } : { time, value: v };
        };
        if (incremental) {
          const n = bars.length;
          if (n > 1) s.update(pt(n - 2));
          s.update(pt(n - 1));
        } else s.setData(bars.map((_, i) => pt(i)));
      });
      scriptMarkers.current.set(ps.id, out.markers.map((m) => ({ ...m, time: bars[m.index].time })));
    }
    for (const [id, entry] of map) {
      if (!seen.has(id)) {
        entry.series.forEach((x) => chart.removeSeries(x));
        map.delete(id);
        scriptMarkers.current.delete(id);
      }
    }
  }
  function renderMarkers(_bars: Candle[], newBar: boolean) {
    const st = useReplay.getState();
    const trades = st.engine?.trades.filter((t) => t.symbol === config.symbol) ?? [];
    const sm = [...scriptMarkers.current.values()].flat();
    const sig = `${trades.length}|${sm.length}|${newBar ? prevRef.current.last : ''}|${st.engine?.positions.length}`;
    if (sig === markerSigRef.current && !newBar) return;
    markerSigRef.current = sig;
    const ms: SeriesMarker<Time>[] = [];
    for (const t of trades.slice(-200)) {
      const buy = t.side === 'buy';
      ms.push({ time: bucketStart(t.entryTime, config.tf) as UTCTimestamp, position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown', color: buy ? UP : DOWN, text: '' });
      ms.push({ time: bucketStart(t.exitTime, config.tf) as UTCTimestamp, position: buy ? 'aboveBar' : 'belowBar', shape: 'circle', color: t.pnl >= 0 ? '#338ced' : '#d28e05', text: `${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(0)}` });
    }
    for (const p of st.engine?.positions.filter((x) => x.symbol === config.symbol) ?? []) {
      const buy = p.side === 'buy';
      ms.push({ time: bucketStart(p.entryTime, config.tf) as UTCTimestamp, position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown', color: buy ? UP : DOWN, text: '' });
    }
    for (const m of sm) {
      ms.push({
        time: m.time as UTCTimestamp,
        position: m.kind === 'buy' ? 'belowBar' : 'aboveBar',
        shape: m.kind === 'buy' ? 'arrowUp' : m.kind === 'sell' ? 'arrowDown' : 'circle',
        color: m.kind === 'buy' ? '#00a888' : m.kind === 'sell' ? '#e76624' : '#9887ef',
        text: m.text,
        size: 0.6,
      });
    }
    ms.sort((a, b) => (a.time as number) - (b.time as number));
    markersRef.current?.setMarkers(ms);
  }

  function renderLines(bars: Candle[], newBar: boolean) {
    const candle = candleRef.current!;
    const st = useReplay.getState();
    const defs: LineDef[] = [];
    const d = inst.digits;
    for (const p of st.engine?.positions ?? []) {
      if (p.symbol !== config.symbol) continue;
      const buy = p.side === 'buy';
      defs.push({ key: `pe${p.id}`, price: p.entry, color: buy ? UP : DOWN, title: `${buy ? 'Compra' : 'Venta'} ${p.lots}`, style: LineStyle.Solid, width: 1 });
      if (p.sl !== undefined) defs.push({ key: `ps${p.id}`, price: p.sl, color: '#ef5350', title: p.beApplied ? 'SL (BE)' : 'SL', style: LineStyle.Dashed, drag: { kind: 'pos', id: p.id, field: 'sl' } });
      if (p.tp !== undefined) defs.push({ key: `pt${p.id}`, price: p.tp, color: '#26a69a', title: 'TP', style: LineStyle.Dashed, drag: { kind: 'pos', id: p.id, field: 'tp' } });
    }
    for (const o of st.engine?.orders ?? []) {
      if (o.symbol !== config.symbol) continue;
      defs.push({ key: `oe${o.id}`, price: o.price, color: '#9887ef', title: `${o.side === 'buy' ? 'Compra' : 'Venta'} ${o.type === 'limit' ? 'lim.' : 'stop'} ${o.lots}`, style: LineStyle.Solid, width: 1, drag: { kind: 'order', id: o.id, field: 'price' } });
      if (o.sl !== undefined) defs.push({ key: `os${o.id}`, price: o.sl, color: '#ef5350', title: 'SL', style: LineStyle.Dotted, drag: { kind: 'order', id: o.id, field: 'sl' } });
      if (o.tp !== undefined) defs.push({ key: `ot${o.id}`, price: o.tp, color: '#26a69a', title: 'TP', style: LineStyle.Dotted, drag: { kind: 'order', id: o.id, field: 'tp' } });
    }
    const t = st.ticket;
    if (t?.visible && st.ticketActive && t.symbol === config.symbol && st.engine && st.ctx) {
      const lv = resolveTicket(t, st.engine, st.ctx);
      if (t.type !== 'market' && lv.entry !== undefined) defs.push({ key: 'te', price: lv.entry, color: '#a3acba', title: 'Entrada', style: LineStyle.LargeDashed, drag: { kind: 'ticket', id: '', field: 'entry' } });
      if (lv.sl !== undefined) defs.push({ key: 'ts', price: lv.sl, color: 'rgba(239,83,80,.8)', title: 'SL nuevo', style: LineStyle.LargeDashed, drag: { kind: 'ticket', id: '', field: 'sl' } });
      if (lv.tp !== undefined) defs.push({ key: 'tt', price: lv.tp, color: 'rgba(38,166,154,.8)', title: 'TP nuevo', style: LineStyle.LargeDashed, drag: { kind: 'ticket', id: '', field: 'tp' } });
    }
    if (config.showLevels) {
      if (newBar || !levelsRef.current.sig) {
        const a = chartAssist(bars.slice(-600), inst);
        levelsRef.current = { sig: String(prevRef.current.last), levels: a ? [...a.supports, ...a.resistances] : [] };
      }
      levelsRef.current.levels.forEach((lv, k) => defs.push({ key: `lv${k}`, price: lv, color: 'rgba(210,142,5,.55)', title: 'IA', style: LineStyle.Dotted, width: 1 }));
    }
    const sig = defs.map((x) => `${x.key}:${x.price.toFixed(d)}:${x.title}`).join('|');
    if (sig === linesRef.current.sig || dragRef.current) return;
    linesRef.current.lines.forEach((l) => candle.removePriceLine(l.line));
    linesRef.current = {
      sig,
      lines: defs.map((def) => ({
        def,
        line: candle.createPriceLine({ price: def.price, color: def.color, lineStyle: def.style, lineWidth: def.width ?? 2, axisLabelVisible: true, title: def.title }),
      })),
    };
  }

  // ---------- arrastrar líneas de SL/TP/órdenes ----------
  function findLine(y: number) {
    const candle = candleRef.current;
    if (!candle) return null;
    let best: { def: LineDef; line: IPriceLine; dist: number } | null = null;
    for (const l of linesRef.current.lines) {
      if (!l.def.drag) continue;
      const c = candle.priceToCoordinate(l.def.price);
      if (c === null) continue;
      const dist = Math.abs(c - y);
      if (dist < 8 && (!best || dist < best.dist)) best = { ...l, dist };
    }
    return best;
  }
  const relY = (e: React.PointerEvent) => e.clientY - boxRef.current!.getBoundingClientRect().top;

  const onPointerDown = (e: React.PointerEvent) => {
    useReplay.getState().setActivePane(index);
    const hit = findLine(relY(e));
    if (!hit) return;
    e.stopPropagation();
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    dragRef.current = { def: hit.def, line: hit.line, price: hit.def.price };
    chartRef.current?.applyOptions({ handleScroll: false, handleScale: false });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) {
      if (e.pointerType === 'mouse') setHoverLine(!!findLine(relY(e)));
      return;
    }
    e.stopPropagation();
    const price = candleRef.current?.coordinateToPrice(relY(e));
    if (price === null || price === undefined) return;
    drag.price = Number(price.toFixed(inst.digits));
    drag.line.applyOptions({ price: drag.price });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    dragRef.current = null;
    chartRef.current?.applyOptions({ handleScroll: true, handleScale: true });
    const st = useReplay.getState();
    const { kind, id, field } = drag.def.drag!;
    linesRef.current.sig = ''; // forzar redibujado
    if (kind === 'pos') st.modifyPosition(id, { [field]: drag.price });
    else if (kind === 'order') st.modifyOrder(id, { [field]: drag.price });
    else st.setTicketPrice(field as 'entry' | 'sl' | 'tp', drag.price);
    render();
  };

  const tfs = TIMEFRAMES.filter((t) => t.sec >= meta.baseTf && (!t.seconds || plan.secondsData));
  const quick = tfs.filter((t) => QUICK_TFS.includes(t.id));
  const toggleScript = (id: string) => {
    const has = config.scripts.some((s) => s.id === id);
    props.onChange({ ...config, scripts: has ? config.scripts.filter((s) => s.id !== id) : [...config.scripts, { id, inputs: {} }] });
  };

  return (
    <div className={`pane ${active ? 'active' : ''}`} onPointerDownCapture={() => useReplay.getState().setActivePane(index)}>
      <div className="pane-head">
        {meta.battle ? <b style={{ padding: '0 4px' }}>Mercado oculto</b> : (
          <select value={config.symbol} onChange={(e) => props.onChange({ ...config, symbol: e.target.value })} aria-label="Símbolo">
            {meta.symbols.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <div className="seg tfs">
          {quick.map((t) => (
            <button key={t.id} className={t.sec === config.tf ? 'on' : ''} onClick={() => props.onChange({ ...config, tf: t.sec })}>{t.label}</button>
          ))}
        </div>
        <select value={config.tf} onChange={(e) => props.onChange({ ...config, tf: Number(e.target.value) })} aria-label="Temporalidad" title="Todas las temporalidades">
          {tfs.map((t) => <option key={t.id} value={t.sec}>{t.label}</option>)}
        </select>
        <details className="ind-menu" style={{ position: 'relative' }}>
          <summary className="btn sm">ƒx Indicadores{config.scripts.length ? ` (${config.scripts.length})` : ''}</summary>
          <div className="card" style={{ position: 'absolute', zIndex: 20, top: 30, left: 0, width: 260, maxHeight: 320, overflow: 'auto', padding: 8 }}>
            {allScripts.map((s) => (
              <label key={s.id} className="check" style={{ padding: '4px 2px' }}>
                <input type="checkbox" checked={config.scripts.some((x) => x.id === s.id)} onChange={() => toggleScript(s.id)} />
                <span>{s.name}</span>
                {!s.builtIn && <span className="badge info">script</span>}
              </label>
            ))}
            <hr style={{ borderColor: 'var(--border)' }} />
            <label className="check"><input type="checkbox" checked={config.showVolume} onChange={(e) => props.onChange({ ...config, showVolume: e.target.checked })} /> Volumen</label>
            <label className="check"><input type="checkbox" checked={config.showLevels} onChange={(e) => props.onChange({ ...config, showLevels: e.target.checked })} /> Niveles IA (soporte/resistencia)</label>
          </div>
        </details>
        <span className="spacer" />
        <span className="muted small">{tfLabel(config.tf)}{meta.battle ? '' : ` · ${inst.name}`}</span>
      </div>
      <div
        ref={boxRef}
        className={`chart-box ${pick ? 'pick' : ''}`}
        style={{ cursor: hoverLine ? 'ns-resize' : undefined }}
        onPointerDownCapture={onPointerDown}
        onPointerMoveCapture={onPointerMove}
        onPointerUpCapture={onPointerUp}
      >
        <div className="pane-ohlc" ref={ohlcRef} />
        <div className="watermark">
          {meta.battle ? 'BATALLA' : config.symbol} · {tfLabel(config.tf)}
          {meta.source.type === 'synthetic' && <div style={{ fontSize: 11 }}>DATOS SINTÉTICOS (SIMULADOS)</div>}
        </div>
        {scalper && active && <ScalperBar symbol={config.symbol} />}
        {pick && <div className="badge info" style={{ position: 'absolute', right: 70, top: 6, zIndex: 5 }}>Haz clic en el gráfico para fijar {pick === 'sl' ? 'el SL' : pick === 'tp' ? 'el TP' : 'la entrada'}</div>}
      </div>
    </div>
  );
}

export function priceText(meta: SessionMeta, symbol: string, p?: number) {
  return fmtPrice(meta.instruments[symbol], p);
}
