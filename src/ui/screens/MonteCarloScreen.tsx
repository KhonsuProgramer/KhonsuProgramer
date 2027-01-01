import { useMemo, useState } from 'react';
import { runMonteCarlo, histogram, type MonteCarloResult } from '../../core/montecarlo';
import { fmtMoney, fmtPct } from '../../core/stats';
import { BarChart, XYChart } from '../components/charts';
import { NumField, Seg, Tile } from '../components/ui';
import { useTradeFilter } from './AnalyticsScreen';

export function MonteCarloScreen() {
  const { trades, startBalance, selector } = useTradeFilter();
  const withR = trades.filter((t) => t.r !== undefined);
  const [mode, setMode] = useState<'R' | 'pct'>('R');
  const [risk, setRisk] = useState(1);
  const [balance, setBalance] = useState(startBalance);
  const [n, setN] = useState(100);
  const [sims, setSims] = useState(2000);
  const [compound, setCompound] = useState(false);
  const [ruin, setRuin] = useState(30);
  const [propOn, setPropOn] = useState(true);
  const [target, setTarget] = useState(8);
  const [maxLoss, setMaxLoss] = useState(10);
  const [res, setRes] = useState<MonteCarloResult | null>(null);

  const samples = useMemo(
    () => (mode === 'R' ? withR.map((t) => t.r!) : trades.map((t) => t.pnl / Math.max(1, t.balanceAfter - t.pnl))),
    [mode, trades, withR],
  );
  const run = () =>
    setRes(runMonteCarlo({
      samples, mode, riskPct: risk, startBalance: balance, trades: n, simulations: sims, compounding: compound,
      ruinPct: ruin / 100, prop: propOn ? { targetPct: target, maxLossPct: maxLoss } : undefined, seed: Date.now() % 1e9,
    }));
  const finalsHist = useMemo(() => (res ? histogram(res.finals.map((f) => (f / balance - 1) * 100), 24) : []), [res, balance]);
  const ddHist = useMemo(() => (res ? histogram(res.maxDDs.map((d) => d * 100), 20) : []), [res]);
  const money = (v: number) => `$${Math.round(v).toLocaleString('es')}`;

  return (
    <div className="page">
      <div className="page-head"><h1>Simulación de Monte Carlo</h1>{selector}</div>
      <p className="text2">Remuestrea al azar tus operaciones reales para ver miles de futuros posibles: la dispersión de resultados, el drawdown que debes esperar y la probabilidad de superar un desafío.</p>
      <div className="card">
        <div className="row wrap" style={{ marginBottom: 10 }}>
          <Seg value={mode} onChange={setMode} options={[{ value: 'R', label: `Por múltiplos de R (${withR.length} op.)` }, { value: 'pct', label: `Por % del balance (${trades.length} op.)` }]} />
        </div>
        <div className="grid3">
          {mode === 'R' && <NumField label="Riesgo por operación" suffix="%" value={risk} step={0.25} onChange={(v) => setRisk(v ?? 1)} />}
          <NumField label="Capital inicial" value={balance} onChange={(v) => setBalance(v ?? 10_000)} />
          <NumField label="Operaciones por simulación" value={n} min={10} max={2000} onChange={(v) => setN(Math.min(2000, v ?? 100))} />
          <NumField label="Número de simulaciones" value={sims} min={100} max={20000} onChange={(v) => setSims(Math.min(20000, v ?? 1000))} />
          <NumField label="Ruina = caída de" suffix="%" value={ruin} onChange={(v) => setRuin(v ?? 30)} />
          <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={compound} onChange={(e) => setCompound(e.target.checked)} /> Interés compuesto</label>
        </div>
        <div className="row wrap" style={{ marginTop: 10 }}>
          <label className="check"><input type="checkbox" checked={propOn} onChange={(e) => setPropOn(e.target.checked)} /> Evaluar desafío de fondeo:</label>
          {propOn && <>
            <div style={{ width: 120 }}><NumField label="Objetivo %" value={target} onChange={(v) => setTarget(v ?? 8)} /></div>
            <div style={{ width: 120 }}><NumField label="Pérdida máx. %" value={maxLoss} onChange={(v) => setMaxLoss(v ?? 10)} /></div>
          </>}
          <span className="spacer" />
          <button className="btn primary" onClick={run} disabled={samples.length < 5}>Simular</button>
        </div>
        {samples.length < 5 && <p className="badge warning" style={{ marginTop: 8 }}>Necesitas al menos 5 operaciones{mode === 'R' ? ' con stop loss' : ''} para simular.</p>}
      </div>
      {res && (
        <>
          <div className="tiles" style={{ marginTop: 14 }}>
            <Tile label="Balance final (mediana)" value={fmtMoney(res.medianFinal)} tone={res.medianFinal >= balance ? 'pos' : 'neg'} sub={fmtPct(res.medianFinal / balance - 1, 1, true)} />
            <Tile label="Probabilidad de beneficio" value={fmtPct(res.probProfit)} />
            <Tile label={`Probabilidad de ruina (−${ruin}%)`} value={fmtPct(res.probRuin)} tone={res.probRuin > 0.05 ? 'neg' : undefined} />
            <Tile label="Drawdown máx. (mediana)" value={fmtPct(res.medianMaxDD)} sub={`Peor 5%: ${fmtPct(res.p95MaxDD)}`} />
            <Tile label="Racha perdedora (mediana)" value={`${res.maxLosingStreakMedian} seguidas`} />
            <Tile label="Mejor / peor escenario" value={`${fmtPct(res.bestFinal / balance - 1, 0, true)} / ${fmtPct(res.worstFinal / balance - 1, 0, true)}`} />
            {res.propPass !== undefined && <Tile label="Desafío superado" value={fmtPct(res.propPass)} tone="pos" sub={`Suspendido: ${fmtPct(res.propFail!)} · sin decidir: ${fmtPct(1 - res.propPass - res.propFail!)}`} />}
          </div>
          <div className="card">
            <h3>Abanico de trayectorias</h3>
            <p className="small text2">Banda clara: 90% central de los escenarios (p5–p95). Banda oscura: 50% central (p25–p75). Línea: mediana.</p>
            <XYChart
              x={res.bands.map((b) => b.i)}
              bands={[
                { name: 'p5 – p95', color: 'var(--series-1)', lo: res.bands.map((b) => b.p5), hi: res.bands.map((b) => b.p95), opacity: 0.18 },
                { name: 'p25 – p75', color: 'var(--series-1)', lo: res.bands.map((b) => b.p25), hi: res.bands.map((b) => b.p75), opacity: 0.38 },
              ]}
              lines={[{ name: 'Mediana', color: 'var(--series-1)', values: res.bands.map((b) => b.p50) }]}
              refLines={[
                { y: balance, label: 'Capital inicial', color: 'var(--muted)' },
                ...(propOn ? [{ y: balance * (1 + target / 100), label: `Objetivo +${target}%`, color: 'var(--good)' }, { y: balance * (1 - maxLoss / 100), label: `Límite −${maxLoss}%`, color: 'var(--critical)' }] : []),
              ]}
              yFmt={money}
              xFmt={(v) => `op. ${v}`}
              height={300}
            />
          </div>
          <div className="grid2" style={{ marginTop: 12 }}>
            <div className="card">
              <h3>Distribución del resultado final (%)</h3>
              <BarChart single="var(--series-1)" items={finalsHist.map((b) => ({ label: b.x0.toFixed(0), value: b.count, tip: <>{b.x0.toFixed(1)}% a {b.x1.toFixed(1)}%: {b.count} simulaciones</> }))} yFmt={(v) => String(Math.round(v))} />
            </div>
            <div className="card">
              <h3>Distribución del drawdown máximo (%)</h3>
              <BarChart single="var(--series-2)" items={ddHist.map((b) => ({ label: b.x0.toFixed(0), value: b.count, tip: <>{b.x0.toFixed(1)}% a {b.x1.toFixed(1)}%: {b.count} simulaciones</> }))} yFmt={(v) => String(Math.round(v))} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
