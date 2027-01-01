import type { Trade } from './types';

export interface Stats {
  count: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  commissions: number;
  profitFactor: number;
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  largestWin: number;
  largestLoss: number;
  avgR?: number;
  totalR?: number;
  maxConsecWins: number;
  maxConsecLosses: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  avgHoldSec: number;
  longWinRate: number;
  shortWinRate: number;
  returnPct: number;
  recoveryFactor: number;
  sharpePerTrade: number;
}

export interface CurvePoint {
  i: number;
  time: number;
  equity: number;
  drawdown: number;
  drawdownPct: number;
}

/** Curva de balance (por operación cerrada) y su drawdown. */
export function equityCurve(trades: Trade[], startBalance: number): CurvePoint[] {
  const sorted = [...trades].sort((a, b) => a.exitTime - b.exitTime);
  const pts: CurvePoint[] = [{ i: 0, time: sorted[0]?.entryTime ?? 0, equity: startBalance, drawdown: 0, drawdownPct: 0 }];
  let eq = startBalance;
  let peak = startBalance;
  sorted.forEach((t, k) => {
    eq += t.pnl;
    peak = Math.max(peak, eq);
    pts.push({ i: k + 1, time: t.exitTime, equity: eq, drawdown: peak - eq, drawdownPct: peak > 0 ? (peak - eq) / peak : 0 });
  });
  return pts;
}

export function computeStats(trades: Trade[], startBalance: number): Stats {
  const n = trades.length;
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const grossProfit = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = -losses.reduce((a, t) => a + t.pnl, 0);
  const netPnl = grossProfit - grossLoss;
  const withR = trades.filter((t) => t.r !== undefined);
  const sorted = [...trades].sort((a, b) => a.exitTime - b.exitTime);
  let cw = 0, cl = 0, mcw = 0, mcl = 0;
  for (const t of sorted) {
    if (t.pnl > 0) { cw++; cl = 0; } else if (t.pnl < 0) { cl++; cw = 0; } else { cw = 0; cl = 0; }
    mcw = Math.max(mcw, cw);
    mcl = Math.max(mcl, cl);
  }
  const curve = equityCurve(trades, startBalance);
  const maxDD = Math.max(0, ...curve.map((p) => p.drawdown));
  const maxDDPct = Math.max(0, ...curve.map((p) => p.drawdownPct));
  const longs = trades.filter((t) => t.side === 'buy');
  const shorts = trades.filter((t) => t.side === 'sell');
  const rets = sorted.map((t) => t.pnl / Math.max(1, t.balanceAfter - t.pnl));
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const sd = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1));
  return {
    count: n,
    wins: wins.length,
    losses: losses.length,
    breakeven: n - wins.length - losses.length,
    winRate: n ? wins.length / n : 0,
    netPnl,
    grossProfit,
    grossLoss,
    commissions: trades.reduce((a, t) => a + t.commission, 0),
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0,
    expectancy: n ? netPnl / n : 0,
    avgWin: wins.length ? grossProfit / wins.length : 0,
    avgLoss: losses.length ? grossLoss / losses.length : 0,
    largestWin: wins.length ? Math.max(...wins.map((t) => t.pnl)) : 0,
    largestLoss: losses.length ? Math.min(...losses.map((t) => t.pnl)) : 0,
    avgR: withR.length ? withR.reduce((a, t) => a + (t.r ?? 0), 0) / withR.length : undefined,
    totalR: withR.length ? withR.reduce((a, t) => a + (t.r ?? 0), 0) : undefined,
    maxConsecWins: mcw,
    maxConsecLosses: mcl,
    maxDrawdown: maxDD,
    maxDrawdownPct: maxDDPct,
    avgHoldSec: n ? trades.reduce((a, t) => a + (t.exitTime - t.entryTime), 0) / n : 0,
    longWinRate: longs.length ? longs.filter((t) => t.pnl > 0).length / longs.length : 0,
    shortWinRate: shorts.length ? shorts.filter((t) => t.pnl > 0).length / shorts.length : 0,
    returnPct: startBalance > 0 ? netPnl / startBalance : 0,
    recoveryFactor: maxDD > 0 ? netPnl / maxDD : 0,
    sharpePerTrade: sd > 0 ? mean / sd : 0,
  };
}

export interface Bucket {
  key: string;
  label: string;
  pnl: number;
  count: number;
  winRate: number;
}

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function groupBy(trades: Trade[], by: 'weekday' | 'hour' | 'symbol' | 'setup' | 'side' | 'session'): Bucket[] {
  const map = new Map<string, Trade[]>();
  const keyOf = (t: Trade): [string, string] => {
    const d = new Date(t.entryTime * 1000);
    switch (by) {
      case 'weekday': return [String(d.getUTCDay()), DAYS[d.getUTCDay()]];
      case 'hour': return [String(d.getUTCHours()).padStart(2, '0'), `${String(d.getUTCHours()).padStart(2, '0')}h`];
      case 'symbol': return [t.symbol, t.symbol];
      case 'setup': return [t.setup || '—', t.setup || 'Sin setup'];
      case 'side': return [t.side, t.side === 'buy' ? 'Compras' : 'Ventas'];
      case 'session': {
        const h = d.getUTCHours();
        const s = h < 7 ? 'Asia' : h < 12 ? 'Londres' : h < 16 ? 'Londres/NY' : h < 21 ? 'Nueva York' : 'Cierre';
        return [s, s];
      }
    }
  };
  const labels = new Map<string, string>();
  for (const t of trades) {
    const [k, l] = keyOf(t);
    labels.set(k, l);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(t);
  }
  const out = [...map.entries()].map(([k, ts]) => ({
    key: k,
    label: labels.get(k)!,
    pnl: ts.reduce((a, t) => a + t.pnl, 0),
    count: ts.length,
    winRate: ts.filter((t) => t.pnl > 0).length / ts.length,
  }));
  if (by === 'weekday') {
    const order = ['1', '2', '3', '4', '5', '6', '0'];
    out.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  } else if (by === 'hour') out.sort((a, b) => a.key.localeCompare(b.key));
  else if (by === 'session') {
    const order = ['Asia', 'Londres', 'Londres/NY', 'Nueva York', 'Cierre'];
    out.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  } else out.sort((a, b) => b.pnl - a.pnl);
  return out;
}

export const fmtMoney = (v: number, sign = false) =>
  `${sign && v > 0 ? '+' : ''}${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtPct = (v: number, digits = 1, sign = false) =>
  `${sign && v > 0 ? '+' : ''}${(v * 100).toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
export const fmtNum = (v: number, digits = 2) => (Number.isFinite(v) ? v.toLocaleString('es', { maximumFractionDigits: digits }) : '∞');

export function fmtDuration(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)}h`;
  return `${(sec / 86400).toFixed(1)}d`;
}

export function fmtTime(t: number, withSeconds = false): string {
  const d = new Date(t * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}${withSeconds ? `:${p(d.getUTCSeconds())}` : ''}`;
}
