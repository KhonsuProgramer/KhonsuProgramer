/**
 * Khonsu Script: indicadores personalizados escritos en JavaScript.
 *
 * El script recibe las series de la vela (open, high, low, close, volume, time) y una API:
 *   indicator(nombre, { overlay })    → define si se dibuja sobre el precio o en un panel aparte
 *   input(nombre, valorPorDefecto)    → parámetro editable desde la interfaz
 *   ta.sma / ta.ema / ta.rsi / ta.atr / ta.bb / ta.macd / ta.vwap / ta.stoch / ...
 *   plot(serie, { title, color, style: 'line'|'histogram', lineWidth })
 *   hline(precio, { title, color })
 *   signal(índice, 'buy'|'sell'|'info', texto)
 *
 * El código se ejecuta en el propio dispositivo; sólo ejecuta scripts que hayas escrito tú
 * o que entiendas.
 */
import type { Candle } from './types';
import * as ind from './indicators';

export interface ScriptPlot {
  title: string;
  color: string;
  values: number[];
  style: 'line' | 'histogram';
  lineWidth: number;
}

export interface ScriptMarker {
  index: number;
  kind: 'buy' | 'sell' | 'info';
  text: string;
}

export interface ScriptInput {
  name: string;
  default: number | string | boolean;
}

export interface ScriptOutput {
  name: string;
  overlay: boolean;
  plots: ScriptPlot[];
  hlines: { price: number; title: string; color: string }[];
  markers: ScriptMarker[];
  inputs: ScriptInput[];
  error?: string;
}

export interface UserScript {
  id: string;
  name: string;
  code: string;
  builtIn?: boolean;
  updatedAt: number;
}

const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#9887ef'];

const PARAMS = ['open', 'high', 'low', 'close', 'volume', 'time', 'hl2', 'hlc3', 'ta', 'indicator', 'input', 'plot', 'hline', 'signal', 'barCount', 'Math'];

const cache = new Map<string, Function>();

function compile(code: string): Function {
  let fn = cache.get(code);
  if (!fn) {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    fn = new Function(...PARAMS, `"use strict";\n${code}`);
    if (cache.size > 50) cache.clear();
    cache.set(code, fn);
  }
  return fn;
}

export function checkSyntax(code: string): string | null {
  try {
    compile(code);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function runScript(code: string, bars: Candle[], inputValues: Record<string, number | string | boolean> = {}, fallbackName = 'Script'): ScriptOutput {
  const out: ScriptOutput = { name: fallbackName, overlay: true, plots: [], hlines: [], markers: [], inputs: [] };
  const open = bars.map((b) => b.open);
  const high = bars.map((b) => b.high);
  const low = bars.map((b) => b.low);
  const close = bars.map((b) => b.close);
  const volume = bars.map((b) => b.volume);
  const time = bars.map((b) => b.time);
  const hl2 = bars.map((b) => (b.high + b.low) / 2);
  const hlc3 = bars.map((b) => (b.high + b.low + b.close) / 3);
  const ta = {
    sma: ind.sma, ema: ind.ema, rma: ind.rma, wma: ind.wma, stdev: ind.stdev, bb: ind.bb, rsi: ind.rsi,
    change: ind.change, highest: ind.highest, lowest: ind.lowest, crossover: ind.crossover, crossunder: ind.crossunder,
    macd: ind.macd, atr: (len = 14) => ind.atr(high, low, close, len), tr: () => ind.trueRange(high, low, close),
    stoch: (len = 14, k = 3, d = 3) => ind.stoch(close, high, low, len, k, d),
    vwap: () => ind.vwap(time, high, low, close, volume), pivots: (l = 5, r = 5) => ind.pivots(high, low, l, r),
  };
  const api = {
    indicator: (name: string, opts?: { overlay?: boolean }) => {
      out.name = String(name);
      if (opts && typeof opts.overlay === 'boolean') out.overlay = opts.overlay;
    },
    input: (name: string, def: number | string | boolean) => {
      out.inputs.push({ name, default: def });
      const v = inputValues[name];
      return v === undefined ? def : typeof def === 'number' ? Number(v) : v;
    },
    plot: (values: number[] | number, opts: Partial<Omit<ScriptPlot, 'values'>> = {}) => {
      const vals = typeof values === 'number' ? new Array(bars.length).fill(values) : Array.from(values);
      if (vals.length !== bars.length) throw new Error(`plot(): la serie tiene ${vals.length} valores y hay ${bars.length} velas.`);
      out.plots.push({
        title: opts.title ?? `Serie ${out.plots.length + 1}`,
        color: opts.color ?? PALETTE[out.plots.length % PALETTE.length],
        values: vals.map((v) => (typeof v === 'number' ? v : NaN)),
        style: opts.style === 'histogram' ? 'histogram' : 'line',
        lineWidth: opts.lineWidth ?? 2,
      });
    },
    hline: (price: number, opts: { title?: string; color?: string } = {}) => {
      out.hlines.push({ price, title: opts.title ?? '', color: opts.color ?? '#7d8590' });
    },
    signal: (index: number, kind: 'buy' | 'sell' | 'info' = 'info', text = '') => {
      if (index >= 0 && index < bars.length) out.markers.push({ index, kind, text });
    },
  };
  try {
    const fn = compile(code);
    fn(open, high, low, close, volume, time, hl2, hlc3, ta, api.indicator, api.input, api.plot, api.hline, api.signal, bars.length, Math);
  } catch (e) {
    out.error = (e as Error).message;
  }
  return out;
}

export const BUILTIN_SCRIPTS: UserScript[] = [
  {
    id: 'builtin-sma', name: 'Media móvil simple', builtIn: true, updatedAt: 0,
    code: `indicator('SMA', { overlay: true });
const len = input('Periodo', 20);
plot(ta.sma(close, len), { title: 'SMA ' + len, color: '#338ced' });`,
  },
  {
    id: 'builtin-ema', name: 'EMA 50 / 200', builtIn: true, updatedAt: 0,
    code: `indicator('EMA 50/200', { overlay: true });
const fast = input('Rápida', 50);
const slow = input('Lenta', 200);
const f = ta.ema(close, fast), s = ta.ema(close, slow);
plot(f, { title: 'EMA ' + fast, color: '#00a888' });
plot(s, { title: 'EMA ' + slow, color: '#e76624' });
for (let i = 1; i < barCount; i++) {
  if (ta.crossover(f, s, i)) signal(i, 'buy', 'Cruce dorado');
  if (ta.crossunder(f, s, i)) signal(i, 'sell', 'Cruce de la muerte');
}`,
  },
  {
    id: 'builtin-bb', name: 'Bandas de Bollinger', builtIn: true, updatedAt: 0,
    code: `indicator('Bollinger', { overlay: true });
const len = input('Periodo', 20);
const mult = input('Desviaciones', 2);
const b = ta.bb(close, len, mult);
plot(b.upper, { title: 'Superior', color: '#9887ef', lineWidth: 1 });
plot(b.middle, { title: 'Media', color: '#7d8590', lineWidth: 1 });
plot(b.lower, { title: 'Inferior', color: '#9887ef', lineWidth: 1 });`,
  },
  {
    id: 'builtin-vwap', name: 'VWAP diario', builtIn: true, updatedAt: 0,
    code: `indicator('VWAP', { overlay: true });
plot(ta.vwap(), { title: 'VWAP', color: '#d28e05' });`,
  },
  {
    id: 'builtin-rsi', name: 'RSI', builtIn: true, updatedAt: 0,
    code: `indicator('RSI', { overlay: false });
const len = input('Periodo', 14);
plot(ta.rsi(close, len), { title: 'RSI ' + len, color: '#9887ef' });
hline(70, { title: 'Sobrecompra' });
hline(30, { title: 'Sobreventa' });`,
  },
  {
    id: 'builtin-macd', name: 'MACD', builtIn: true, updatedAt: 0,
    code: `indicator('MACD', { overlay: false });
const m = ta.macd(close, input('Rápida', 12), input('Lenta', 26), input('Señal', 9));
plot(m.hist, { title: 'Histograma', style: 'histogram', color: '#7d8590' });
plot(m.macd, { title: 'MACD', color: '#338ced' });
plot(m.signal, { title: 'Señal', color: '#e76624' });`,
  },
  {
    id: 'builtin-atr', name: 'ATR', builtIn: true, updatedAt: 0,
    code: `indicator('ATR', { overlay: false });
plot(ta.atr(input('Periodo', 14)), { title: 'ATR', color: '#00a888' });`,
  },
  {
    id: 'builtin-fractals', name: 'Fractales (máximos/mínimos)', builtIn: true, updatedAt: 0,
    code: `indicator('Fractales', { overlay: true });
const n = input('Velas a cada lado', 2);
const p = ta.pivots(n, n);
p.highs.forEach((i) => signal(i, 'sell', ''));
p.lows.forEach((i) => signal(i, 'buy', ''));`,
  },
];

export const SCRIPT_TEMPLATE = `// Khonsu Script: escribe tu indicador en JavaScript.
indicator('Mi indicador', { overlay: true });

const periodo = input('Periodo', 21);
const media = ta.ema(close, periodo);
const rango = ta.atr(14);

plot(media, { title: 'EMA', color: '#338ced' });
plot(media.map((m, i) => m + 2 * rango[i]), { title: 'Canal sup.', color: '#7d8590', lineWidth: 1 });
plot(media.map((m, i) => m - 2 * rango[i]), { title: 'Canal inf.', color: '#7d8590', lineWidth: 1 });

for (let i = 1; i < barCount; i++) {
  if (ta.crossover(close, media, i)) signal(i, 'buy', 'Rompe arriba');
  if (ta.crossunder(close, media, i)) signal(i, 'sell', 'Rompe abajo');
}
`;
