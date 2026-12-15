/** Funciones de análisis técnico. Las series son arrays de números; NaN = sin valor. */
export type Series = number[];

export function sma(src: Series, len: number): Series {
  const out = new Array<number>(src.length).fill(NaN);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (Number.isFinite(v)) { sum += v; n++; }
    if (i >= len) {
      const old = src[i - len];
      if (Number.isFinite(old)) { sum -= old; n--; }
    }
    if (i >= len - 1 && n === len) out[i] = sum / len;
  }
  return out;
}

export function ema(src: Series, len: number): Series {
  const out = new Array<number>(src.length).fill(NaN);
  const k = 2 / (len + 1);
  let prev = NaN;
  let seed = 0;
  let cnt = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (!Number.isFinite(v)) continue;
    if (!Number.isFinite(prev)) {
      seed += v;
      cnt++;
      if (cnt === len) { prev = seed / len; out[i] = prev; }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Media de Wilder (RMA). */
export function rma(src: Series, len: number): Series {
  const out = new Array<number>(src.length).fill(NaN);
  let prev = NaN;
  let seed = 0;
  let cnt = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (!Number.isFinite(v)) continue;
    if (!Number.isFinite(prev)) {
      seed += v;
      cnt++;
      if (cnt === len) { prev = seed / len; out[i] = prev; }
      continue;
    }
    prev = (prev * (len - 1) + v) / len;
    out[i] = prev;
  }
  return out;
}

export function wma(src: Series, len: number): Series {
  const out = new Array<number>(src.length).fill(NaN);
  const denom = (len * (len + 1)) / 2;
  for (let i = len - 1; i < src.length; i++) {
    let s = 0;
    for (let k = 0; k < len; k++) s += src[i - k] * (len - k);
    out[i] = s / denom;
  }
  return out;
}

export function stdev(src: Series, len: number): Series {
  const m = sma(src, len);
  const out = new Array<number>(src.length).fill(NaN);
  for (let i = len - 1; i < src.length; i++) {
    if (!Number.isFinite(m[i])) continue;
    let s = 0;
    for (let k = 0; k < len; k++) s += (src[i - k] - m[i]) ** 2;
    out[i] = Math.sqrt(s / len);
  }
  return out;
}

export function bb(src: Series, len = 20, mult = 2) {
  const middle = sma(src, len);
  const sd = stdev(src, len);
  return {
    middle,
    upper: middle.map((m, i) => m + mult * sd[i]),
    lower: middle.map((m, i) => m - mult * sd[i]),
  };
}

export function change(src: Series, len = 1): Series {
  return src.map((v, i) => (i >= len ? v - src[i - len] : NaN));
}

export function rsi(src: Series, len = 14): Series {
  const up: number[] = [NaN];
  const dn: number[] = [NaN];
  for (let i = 1; i < src.length; i++) {
    const d = src[i] - src[i - 1];
    up.push(Math.max(d, 0));
    dn.push(Math.max(-d, 0));
  }
  const ru = rma(up, len);
  const rd = rma(dn, len);
  return ru.map((u, i) => (rd[i] === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / rd[i])));
}

export function trueRange(high: Series, low: Series, close: Series): Series {
  return high.map((h, i) => (i === 0 ? h - low[i] : Math.max(h - low[i], Math.abs(h - close[i - 1]), Math.abs(low[i] - close[i - 1]))));
}

export function atr(high: Series, low: Series, close: Series, len = 14): Series {
  return rma(trueRange(high, low, close), len);
}

export function macd(src: Series, fast = 12, slow = 26, signal = 9) {
  const f = ema(src, fast);
  const s = ema(src, slow);
  const line = f.map((v, i) => v - s[i]);
  const sig = ema(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

export function highest(src: Series, len: number): Series {
  return src.map((_, i) => (i < len - 1 ? NaN : Math.max(...src.slice(i - len + 1, i + 1))));
}

export function lowest(src: Series, len: number): Series {
  return src.map((_, i) => (i < len - 1 ? NaN : Math.min(...src.slice(i - len + 1, i + 1))));
}

export function stoch(close: Series, high: Series, low: Series, len = 14, smoothK = 3, smoothD = 3) {
  const hh = highest(high, len);
  const ll = lowest(low, len);
  const raw = close.map((c, i) => (hh[i] - ll[i] === 0 ? 50 : (100 * (c - ll[i])) / (hh[i] - ll[i])));
  const k = sma(raw, smoothK);
  return { k, d: sma(k, smoothD) };
}

/** VWAP que se reinicia cada día UTC. */
export function vwap(time: Series, high: Series, low: Series, close: Series, volume: Series): Series {
  const out: number[] = [];
  let day = -1;
  let pv = 0;
  let vv = 0;
  for (let i = 0; i < close.length; i++) {
    const d = Math.floor(time[i] / 86400);
    if (d !== day) { day = d; pv = 0; vv = 0; }
    const tp = (high[i] + low[i] + close[i]) / 3;
    const v = volume[i] || 1;
    pv += tp * v;
    vv += v;
    out.push(pv / vv);
  }
  return out;
}

export function crossover(a: Series, b: Series | number, i: number): boolean {
  const bi = typeof b === 'number' ? b : b[i];
  const bp = typeof b === 'number' ? b : b[i - 1];
  return i > 0 && a[i - 1] <= bp && a[i] > bi;
}

export function crossunder(a: Series, b: Series | number, i: number): boolean {
  const bi = typeof b === 'number' ? b : b[i];
  const bp = typeof b === 'number' ? b : b[i - 1];
  return i > 0 && a[i - 1] >= bp && a[i] < bi;
}

/** Pivotes (máximos/mínimos locales) con `left` velas a la izquierda y `right` a la derecha. */
export function pivots(high: Series, low: Series, left = 5, right = 5) {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = left; i < high.length - right; i++) {
    let isH = true;
    let isL = true;
    for (let k = i - left; k <= i + right; k++) {
      if (k === i) continue;
      if (high[k] >= high[i]) isH = false;
      if (low[k] <= low[i]) isL = false;
    }
    if (isH) highs.push(i);
    if (isL) lows.push(i);
  }
  return { highs, lows };
}
