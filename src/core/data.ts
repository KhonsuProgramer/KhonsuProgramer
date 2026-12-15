import type { Candle, Instrument } from './types';
import { gaussian, hashString, mulberry32 } from './rng';

export interface Timeframe {
  id: string;
  label: string;
  sec: number;
  /** Temporalidad por debajo del minuto (sólo plan Pro). */
  seconds?: boolean;
}

export const TIMEFRAMES: Timeframe[] = [
  { id: '1s', label: '1s', sec: 1, seconds: true },
  { id: '5s', label: '5s', sec: 5, seconds: true },
  { id: '15s', label: '15s', sec: 15, seconds: true },
  { id: '30s', label: '30s', sec: 30, seconds: true },
  { id: '1m', label: '1m', sec: 60 },
  { id: '3m', label: '3m', sec: 180 },
  { id: '5m', label: '5m', sec: 300 },
  { id: '15m', label: '15m', sec: 900 },
  { id: '30m', label: '30m', sec: 1800 },
  { id: '1h', label: '1H', sec: 3600 },
  { id: '4h', label: '4H', sec: 14400 },
  { id: '1D', label: '1D', sec: 86400 },
  { id: '1W', label: '1S', sec: 604800 },
];

export const tfBySec = (sec: number) => TIMEFRAMES.find((t) => t.sec === sec);

export function tfLabel(sec: number): string {
  return tfBySec(sec)?.label ?? `${sec}s`;
}

// ---------------------------------------------------------------------------
// Datos sintéticos
// ---------------------------------------------------------------------------

/** Multiplicador de volatilidad según la hora UTC (sesiones Asia / Londres / Nueva York). */
function sessionFactor(inst: Instrument, t: number): number {
  const d = new Date(t * 1000);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (inst.kind === 'index' || inst.kind === 'future') {
    if (h >= 13.5 && h < 20) return h < 15 ? 1.9 : 1.25; // sesión de contado de EE. UU.
    if (h >= 7 && h < 13.5) return 0.7;
    return 0.4;
  }
  if (inst.kind === 'crypto') return h >= 13 && h < 21 ? 1.2 : 0.85;
  if (h >= 12 && h < 16) return 1.6; // solape Londres-NY
  if (h >= 7 && h < 12) return 1.3; // Londres
  if (h >= 16 && h < 20) return 0.9;
  if (h >= 0 && h < 7) return 0.6; // Asia
  return 0.45;
}

/** ¿Está abierto el mercado en ese instante? Forex/CFD: dom 22:00 → vie 22:00 UTC. */
export function marketOpen(inst: Instrument, t: number): boolean {
  if (inst.allWeek) return true;
  const d = new Date(t * 1000);
  const dow = d.getUTCDay();
  const h = d.getUTCHours();
  if (dow === 6) return false;
  if (dow === 5 && h >= 22) return false;
  if (dow === 0 && h < 22) return false;
  if (inst.kind === 'future' && h === 21) return false; // pausa diaria CME
  return true;
}

export interface SyntheticOptions {
  inst: Instrument;
  seed: number;
  start: number; // segundos
  end: number; // segundos
  tfSec: number;
  startPrice?: number;
}

/**
 * Genera velas sintéticas realistas: volatilidad por sesión, agrupamiento de volatilidad,
 * regímenes de tendencia/rango, saltos ocasionales y huecos de fin de semana.
 * Es determinista: misma semilla → mismos datos (útil para batallas).
 */
export function generateSynthetic(o: SyntheticOptions): Candle[] {
  const { inst, tfSec } = o;
  const rand = mulberry32(o.seed ^ hashString(inst.symbol));
  const gauss = gaussian(rand);
  const out: Candle[] = [];
  const yearSec = 365 * 86400;
  const baseSigma = inst.annualVol * Math.sqrt(tfSec / yearSec);
  const subSteps = tfSec >= 60 ? 4 : 2;
  const round = (p: number) => Number(p.toFixed(inst.digits));
  let price = o.startPrice ?? inst.basePrice * (0.92 + rand() * 0.16);
  let volMult = 1;
  let drift = 0;
  let regimeLeft = 0;
  let anchor = price;
  let wasClosed = false;
  const align = Math.floor(o.start / tfSec) * tfSec;
  for (let t = align; t < o.end; t += tfSec) {
    if (!marketOpen(inst, t)) {
      wasClosed = true;
      continue;
    }
    if (regimeLeft <= 0) {
      const r = rand();
      const strength = baseSigma * (0.03 + rand() * 0.09);
      drift = r < 0.35 ? strength : r < 0.7 ? -strength : 0;
      regimeLeft = Math.floor((3600 * (2 + rand() * 30)) / tfSec);
      anchor = price;
    }
    regimeLeft--;
    // Agrupamiento de volatilidad (GARCH simplificado).
    volMult = 0.985 * volMult + 0.015 + Math.abs(gauss()) * 0.02 * (rand() < 0.02 ? 6 : 1);
    volMult = Math.min(Math.max(volMult, 0.4), 3.5);
    const sigma = baseSigma * sessionFactor(inst, t) * volMult;
    let open = price;
    if (wasClosed) {
      open = price * (1 + gauss() * baseSigma * 6); // hueco del lunes
      wasClosed = false;
    }
    let p = open;
    let hi = open;
    let lo = open;
    const reversion = drift === 0 ? (anchor - p) / p * 0.02 : 0;
    for (let s = 0; s < subSteps; s++) {
      let ret = (drift + reversion) / subSteps + (gauss() * sigma) / Math.sqrt(subSteps);
      if (rand() < 0.0008) ret += gauss() * sigma * 4; // salto (noticia)
      p = p * (1 + ret);
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
    const wick = Math.abs(gauss()) * sigma * 0.35 * p;
    hi += wick * rand();
    lo -= wick * rand();
    const c: Candle = {
      time: t,
      open: round(open),
      high: round(Math.max(hi, open, p)),
      low: round(Math.min(lo, open, p)),
      close: round(p),
      volume: Math.round((50 + rand() * 120) * sessionFactor(inst, t) * volMult * Math.max(1, tfSec / 60)),
    };
    out.push(c);
    price = p;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Agregación a temporalidades mayores
// ---------------------------------------------------------------------------

export function bucketStart(t: number, tfSec: number): number {
  if (tfSec === 604800) {
    // Semanas que empiezan el lunes (el 1-1-1970 fue jueves).
    const offset = 3 * 86400;
    return Math.floor((t + offset) / tfSec) * tfSec - offset;
  }
  return Math.floor(t / tfSec) * tfSec;
}

export interface Aggregated {
  bars: Candle[];
  /** Índice de la primera vela base de cada vela agregada. */
  startIdx: Int32Array;
}

export function aggregate(base: Candle[], tfSec: number, baseTf: number): Aggregated {
  if (tfSec <= baseTf) {
    const startIdx = new Int32Array(base.length);
    for (let i = 0; i < base.length; i++) startIdx[i] = i;
    return { bars: base, startIdx };
  }
  const bars: Candle[] = [];
  const starts: number[] = [];
  let cur: Candle | null = null;
  let curBucket = -Infinity;
  for (let i = 0; i < base.length; i++) {
    const b = base[i];
    const bk = bucketStart(b.time, tfSec);
    if (!cur || bk !== curBucket) {
      cur = { time: bk, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume };
      bars.push(cur);
      starts.push(i);
      curBucket = bk;
    } else {
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  return { bars, startIdx: Int32Array.from(starts) };
}

/** Vela parcial (en formación) a partir de las velas base [from..to]. */
export function partialBar(base: Candle[], from: number, to: number, bucket: number): Candle {
  const f = base[from];
  const c: Candle = { time: bucket, open: f.open, high: f.high, low: f.low, close: f.close, volume: f.volume };
  for (let i = from + 1; i <= to; i++) {
    const b = base[i];
    if (b.high > c.high) c.high = b.high;
    if (b.low < c.low) c.low = b.low;
    c.close = b.close;
    c.volume += b.volume;
  }
  return c;
}

/** Último índice con time <= t (o -1). */
export function lastIndexAtOrBefore(arr: { time: number }[], t: number): number {
  let lo = 0;
  let hi = arr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

export function lastIndexLE(arr: Int32Array, v: number): number {
  let lo = 0;
  let hi = arr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= v) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

// ---------------------------------------------------------------------------
// Importación CSV (MT4/MT5, TradingView, Dukascopy, NinjaTrader, ticks bid/ask)
// ---------------------------------------------------------------------------

export interface ParseResult {
  candles: Candle[];
  tfSec: number;
  format: string;
  warnings: string[];
}

/** Convierte una fecha/hora de texto a segundos UTC. Devuelve NaN si no la reconoce. */
export function parseDateTime(a: string, b?: string, tzOffsetMin = 0): number {
  let s = a.trim().replace(/^"|"$/g, '');
  if (b !== undefined) s = `${s} ${b.trim().replace(/^"|"$/g, '')}`;
  if (/^\d{9,13}(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Math.floor(n > 1e11 ? n / 1000 : n);
  }
  // ISO con zona horaria explícita: dejar que Date lo resuelva.
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const ms = Date.parse(s);
    return Number.isNaN(ms) ? NaN : Math.floor(ms / 1000);
  }
  let y: number, mo: number, d: number;
  let rest = '';
  let m = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})[ T]?(.*)$/);
  if (m) {
    y = +m[1]; mo = +m[2]; d = +m[3]; rest = m[4];
  } else if ((m = s.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})[ T]?(.*)$/))) {
    const p1 = +m[1];
    const p2 = +m[2];
    y = +m[3];
    rest = m[4];
    // Punto → formato europeo (DD.MM.YYYY, Dukascopy). Barra → MM/DD salvo que el primero sea > 12.
    if (s.includes('.') || p1 > 12) { d = p1; mo = p2; } else { mo = p1; d = p2; }
  } else if ((m = s.match(/^(\d{4})(\d{2})(\d{2})[ T]?(\d{2})?:?(\d{2})?:?(\d{2})?/))) {
    y = +m[1]; mo = +m[2]; d = +m[3];
    rest = `${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
  } else return NaN;
  const tm = rest.trim().match(/^(\d{1,2}):?(\d{2})(?::?(\d{2})(?:[.,](\d+))?)?/);
  const hh = tm ? +tm[1] : 0;
  const mi = tm ? +tm[2] : 0;
  const ss = tm && tm[3] ? +tm[3] : 0;
  const ms = Date.UTC(y, mo - 1, d, hh, mi, ss);
  if (Number.isNaN(ms)) return NaN;
  return Math.floor(ms / 1000) - tzOffsetMin * 60;
}

function num(v: string | undefined, decimalComma: boolean): number {
  if (v === undefined) return NaN;
  let s = v.trim().replace(/^"|"$/g, '');
  if (decimalComma) s = s.replace(',', '.');
  return Number(s);
}

export function detectTf(candles: { time: number }[]): number {
  const counts = new Map<number, number>();
  for (let i = 1; i < Math.min(candles.length, 5000); i++) {
    const d = candles[i].time - candles[i - 1].time;
    if (d > 0) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  let best = 60;
  let bestN = -1;
  for (const [d, n] of counts) if (n > bestN) { best = d; bestN = n; }
  return best;
}

export function parseCsv(text: string, tzOffsetMin = 0): ParseResult {
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error('El archivo no tiene suficientes filas.');
  const first = lines[0];
  const delim = [',', ';', '\t', '|']
    .map((d) => ({ d, n: first.split(d).length }))
    .sort((a, b) => b.n - a.n)[0].d;
  const decimalComma = delim !== ',' && /\d,\d/.test(lines[1]);
  const headerCells = first.split(delim).map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase());
  const hasHeader = headerCells.some((c) => /[a-z]/.test(c) && !/^\d/.test(c));
  const find = (...names: string[]) => headerCells.findIndex((c) => names.some((n) => c === n || c.startsWith(n)));

  let iDate = -1, iTime = -1, iO = -1, iH = -1, iL = -1, iC = -1, iV = -1, iBid = -1, iAsk = -1;
  let format = 'desconocido';
  if (hasHeader) {
    iDate = find('timestamp', 'datetime', 'date', 'gmt time', 'local time', 'time', '<date>', 'fecha');
    iTime = headerCells.findIndex((c, i) => i !== iDate && (c === 'time' || c === '<time>' || c === 'hora'));
    iO = find('open', '<open>', 'apertura');
    iH = find('high', '<high>', 'máximo', 'maximo');
    iL = find('low', '<low>', 'mínimo', 'minimo');
    iC = find('close', '<close>', 'cierre', 'last');
    iV = find('volume', 'vol', '<tickvol>', 'tickvol', '<vol>', 'volumen');
    iBid = find('bid');
    iAsk = find('ask');
    format = iO >= 0 ? 'OHLC con cabecera' : iBid >= 0 ? 'ticks bid/ask' : 'desconocido';
  } else {
    const n = first.split(delim).length;
    const c0 = first.split(delim)[0];
    const c1 = first.split(delim)[1] ?? '';
    const twoCols = /^\d{1,2}:\d{2}/.test(c1.trim());
    if (twoCols) {
      iDate = 0; iTime = 1; iO = 2; iH = 3; iL = 4; iC = 5; iV = n > 6 ? 6 : -1;
      format = 'MetaTrader (fecha, hora, OHLC)';
    } else if (n >= 5) {
      iDate = 0; iO = 1; iH = 2; iL = 3; iC = 4; iV = n > 5 ? 5 : -1;
      format = 'fecha + OHLC';
    } else if (n >= 3 && !Number.isNaN(parseDateTime(c0))) {
      iDate = 0; iBid = 1; iAsk = 2;
      format = 'ticks bid/ask';
    }
  }
  if (iDate < 0) throw new Error('No se encontró la columna de fecha/hora.');
  const rows = hasHeader ? lines.slice(1) : lines;

  // Ticks → velas de 1 segundo (usando el BID).
  if (iO < 0 && iBid >= 0) {
    const map = new Map<number, Candle>();
    let spreadSum = 0;
    let spreadN = 0;
    for (const line of rows) {
      const cells = line.split(delim);
      const t = parseDateTime(cells[iDate], iTime >= 0 ? cells[iTime] : undefined, tzOffsetMin);
      const bid = num(cells[iBid], decimalComma);
      const ask = iAsk >= 0 ? num(cells[iAsk], decimalComma) : NaN;
      if (!Number.isFinite(t) || !Number.isFinite(bid)) continue;
      if (Number.isFinite(ask)) { spreadSum += ask - bid; spreadN++; }
      const c = map.get(t);
      if (!c) map.set(t, { time: t, open: bid, high: bid, low: bid, close: bid, volume: 1 });
      else { c.high = Math.max(c.high, bid); c.low = Math.min(c.low, bid); c.close = bid; c.volume++; }
    }
    const candles = [...map.values()].sort((a, b) => a.time - b.time);
    if (spreadN) warnings.push(`Spread medio detectado en los ticks: ${(spreadSum / spreadN).toPrecision(3)} (precio).`);
    return { candles, tfSec: 1, format, warnings };
  }
  if (iO < 0 || iH < 0 || iL < 0 || iC < 0) throw new Error('No se encontraron las columnas Open/High/Low/Close.');

  const out: Candle[] = [];
  let bad = 0;
  for (const line of rows) {
    const cells = line.split(delim);
    const t = parseDateTime(cells[iDate], iTime >= 0 ? cells[iTime] : undefined, tzOffsetMin);
    const o = num(cells[iO], decimalComma);
    const h = num(cells[iH], decimalComma);
    const l = num(cells[iL], decimalComma);
    const c = num(cells[iC], decimalComma);
    const v = iV >= 0 ? num(cells[iV], decimalComma) : 0;
    if (![t, o, h, l, c].every(Number.isFinite)) { bad++; continue; }
    out.push({ time: t, open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c, volume: Number.isFinite(v) ? v : 0 });
  }
  if (bad) warnings.push(`${bad} filas ignoradas por formato inválido.`);
  out.sort((a, b) => a.time - b.time);
  const dedup: Candle[] = [];
  for (const c of out) if (!dedup.length || dedup[dedup.length - 1].time !== c.time) dedup.push(c);
  if (dedup.length < out.length) warnings.push(`${out.length - dedup.length} velas duplicadas eliminadas.`);
  if (!dedup.length) throw new Error('No se pudo leer ninguna vela.');
  return { candles: dedup, tfSec: detectTf(dedup), format, warnings };
}
