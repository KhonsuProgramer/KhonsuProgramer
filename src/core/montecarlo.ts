import { mulberry32 } from './rng';

export interface MonteCarloInput {
  /** Resultados por operación. En modo 'R' son múltiplos de R; en modo 'pct' son % del balance (0.01 = 1%). */
  samples: number[];
  mode: 'R' | 'pct';
  riskPct: number; // sólo modo R: % del balance arriesgado por operación
  startBalance: number;
  trades: number;
  simulations: number;
  compounding: boolean;
  ruinPct: number; // caída que se considera ruina (p.ej. 0.5 = −50%)
  /** Opcional: evaluar un desafío de fondeo. */
  prop?: { targetPct: number; maxLossPct: number };
  seed?: number;
}

export interface MonteCarloResult {
  /** Percentiles por número de operación: p5, p25, p50, p75, p95. */
  bands: { i: number; p5: number; p25: number; p50: number; p75: number; p95: number }[];
  finals: number[];
  maxDDs: number[];
  medianFinal: number;
  meanFinal: number;
  probProfit: number;
  probRuin: number;
  medianMaxDD: number;
  p95MaxDD: number;
  worstFinal: number;
  bestFinal: number;
  propPass?: number;
  propFail?: number;
  maxLosingStreakMedian: number;
  samplePaths: number[][];
}

function pct(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx];
}

/** Simulación de Monte Carlo por remuestreo (bootstrap) de los resultados reales de tus operaciones. */
export function runMonteCarlo(inp: MonteCarloInput): MonteCarloResult {
  const rand = mulberry32(inp.seed ?? 12345);
  const { samples, trades, simulations } = inp;
  const paths: Float64Array[] = [];
  const finals: number[] = [];
  const maxDDs: number[] = [];
  const streaks: number[] = [];
  let ruined = 0;
  let pass = 0;
  let fail = 0;
  for (let s = 0; s < simulations; s++) {
    const path = new Float64Array(trades + 1);
    let eq = inp.startBalance;
    path[0] = eq;
    let peak = eq;
    let maxDD = 0;
    let isRuined = false;
    let propDone = false;
    let streak = 0;
    let maxStreak = 0;
    for (let t = 1; t <= trades; t++) {
      const x = samples[Math.floor(rand() * samples.length)];
      const base = inp.compounding ? eq : inp.startBalance;
      const pnl = inp.mode === 'R' ? base * (inp.riskPct / 100) * x : base * x;
      eq += pnl;
      if (pnl < 0) { streak++; maxStreak = Math.max(maxStreak, streak); } else streak = 0;
      peak = Math.max(peak, eq);
      maxDD = Math.max(maxDD, peak > 0 ? (peak - eq) / peak : 0);
      if (!isRuined && eq <= inp.startBalance * (1 - inp.ruinPct)) isRuined = true;
      if (inp.prop && !propDone) {
        if (eq >= inp.startBalance * (1 + inp.prop.targetPct / 100)) { pass++; propDone = true; }
        else if (eq <= inp.startBalance * (1 - inp.prop.maxLossPct / 100)) { fail++; propDone = true; }
      }
      path[t] = eq;
    }
    if (isRuined) ruined++;
    paths.push(path);
    finals.push(eq);
    maxDDs.push(maxDD);
    streaks.push(maxStreak);
  }
  const bands: MonteCarloResult['bands'] = [];
  const col = new Float64Array(simulations);
  const step = Math.max(1, Math.floor(trades / 200));
  for (let t = 0; t <= trades; t += step) {
    for (let s = 0; s < simulations; s++) col[s] = paths[s][t];
    const sorted = Array.from(col).sort((a, b) => a - b);
    bands.push({ i: t, p5: pct(sorted, 0.05), p25: pct(sorted, 0.25), p50: pct(sorted, 0.5), p75: pct(sorted, 0.75), p95: pct(sorted, 0.95) });
  }
  const sf = [...finals].sort((a, b) => a - b);
  const sdd = [...maxDDs].sort((a, b) => a - b);
  const sst = [...streaks].sort((a, b) => a - b);
  return {
    bands,
    finals,
    maxDDs,
    medianFinal: pct(sf, 0.5),
    meanFinal: finals.reduce((a, b) => a + b, 0) / Math.max(1, finals.length),
    probProfit: finals.filter((f) => f > inp.startBalance).length / Math.max(1, simulations),
    probRuin: ruined / Math.max(1, simulations),
    medianMaxDD: pct(sdd, 0.5),
    p95MaxDD: pct(sdd, 0.95),
    worstFinal: sf[0] ?? inp.startBalance,
    bestFinal: sf[sf.length - 1] ?? inp.startBalance,
    propPass: inp.prop ? pass / simulations : undefined,
    propFail: inp.prop ? fail / simulations : undefined,
    maxLosingStreakMedian: pct(sst, 0.5),
    samplePaths: paths.slice(0, 20).map((p) => Array.from(p)),
  };
}

export function histogram(values: number[], bins: number): { x0: number; x1: number; count: number }[] {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const w = (max - min) / bins || 1;
  const out = Array.from({ length: bins }, (_, k) => ({ x0: min + k * w, x1: min + (k + 1) * w, count: 0 }));
  for (const v of values) out[Math.min(bins - 1, Math.floor((v - min) / w))].count++;
  return out;
}
