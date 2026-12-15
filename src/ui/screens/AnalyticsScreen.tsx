import { useMemo, useState } from 'react';
import { useApp } from '../../store/app';
import { computeStats, equityCurve, fmtDuration, fmtMoney, fmtNum, fmtPct, groupBy } from '../../core/stats';
import { histogram } from '../../core/montecarlo';
import { BarChart, XYChart } from '../components/charts';
import { Seg, Tile } from '../components/ui';

export function useTradeFilter() {
  const sessions = useApp((s) => s.sessions);
  const journal = useApp((s) => s.journal);
  const [session, setSession] = useState('all');
  const trades = useMemo(() => journal.filter((t) => session === 'all' || t.sessionId === session), [journal, session]);
  const startBalance = session === 'all'
    ? sessions.find((s) => s.id === trades[0]?.sessionId)?.startBalance ?? 100_000
    : sessions.find((s) => s.id === session)?.startBalance ?? 100_000;
  const selector = (
    <select value={session} onChange={(e) => setSession(e.target.value)} style={{ width: 'auto' }} aria-label="Sesión">
      <option value="all">Todas las sesiones</option>
      {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
  return { trades, startBalance, selector };
}

export function AnalyticsScreen() {
  const { trades, startBalance, selector } = useTradeFilter();
  const [by, setBy] = useState<'weekday' | 'hour' | 'session' | 'symbol' | 'setup'>('weekday');
  const st = useMemo(() => computeStats(trades, startBalance), [trades, startBalance]);
  const curve = useMemo(() => equityCurve(trades, startBalance), [trades, startBalance]);
  const groups = useMemo(() => groupBy(trades, by), [trades, by]);
  const rHist = useMemo(() => histogram(trades.filter((t) => t.r !== undefined).map((t) => t.r!), 16), [trades]);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Analíticas</h1>
        {selector}
      </div>
      {!trades.length ? <div className="card empty">Cierra algunas operaciones en el replay para ver tus estadísticas.</div> : (
        <>
          <div className="tiles">
            <Tile label="Resultado neto" value={fmtMoney(st.netPnl, true)} tone={st.netPnl >= 0 ? 'pos' : 'neg'} sub={fmtPct(st.returnPct, 2, true)} />
            <Tile label="Operaciones" value={st.count} sub={`${st.wins} G · ${st.losses} P · ${st.breakeven} BE`} />
            <Tile label="Tasa de acierto" value={fmtPct(st.winRate)} sub={`Compras ${fmtPct(st.longWinRate, 0)} · Ventas ${fmtPct(st.shortWinRate, 0)}`} />
            <Tile label="Factor de beneficio" value={fmtNum(st.profitFactor)} />
            <Tile label="Esperanza / operación" value={fmtMoney(st.expectancy, true)} sub={st.avgR !== undefined ? `${st.avgR.toFixed(2)} R de media` : undefined} />
            <Tile label="Total en R" value={st.totalR !== undefined ? `${st.totalR.toFixed(1)} R` : '—'} />
            <Tile label="Drawdown máximo" value={fmtMoney(st.maxDrawdown)} tone="neg" sub={fmtPct(st.maxDrawdownPct, 2)} />
            <Tile label="Factor de recuperación" value={fmtNum(st.recoveryFactor)} />
            <Tile label="Ganancia / pérdida media" value={`${fmtMoney(st.avgWin)} / ${fmtMoney(st.avgLoss)}`} />
            <Tile label="Mayor ganancia / pérdida" value={`${fmtMoney(st.largestWin)} / ${fmtMoney(st.largestLoss)}`} />
            <Tile label="Rachas máx." value={`${st.maxConsecWins} G / ${st.maxConsecLosses} P`} />
            <Tile label="Duración media" value={fmtDuration(st.avgHoldSec)} sub={`Comisiones ${fmtMoney(st.commissions)}`} />
          </div>
          <div className="card">
            <h3>Curva de balance</h3>
            <XYChart
              x={curve.map((p) => p.i)}
              lines={[{ name: 'Balance', color: 'var(--series-1)', values: curve.map((p) => p.equity) }]}
              area={{ color: 'var(--series-1)', values: curve.map((p) => p.equity), baseline: startBalance }}
              refLines={[{ y: startBalance, label: 'Capital inicial', color: 'var(--muted)' }]}
              yFmt={(v) => `$${Math.round(v).toLocaleString('es')}`}
              xFmt={(v) => `#${v}`}
            />
          </div>
          <div className="card">
            <h3>Drawdown</h3>
            <p className="small text2">Caída desde el máximo de balance tras cada operación.</p>
            <XYChart
              x={curve.map((p) => p.i)}
              lines={[{ name: 'Drawdown', color: 'var(--sell)', values: curve.map((p) => -p.drawdownPct * 100) }]}
              area={{ color: 'var(--sell)', values: curve.map((p) => -p.drawdownPct * 100), baseline: 0 }}
              yFmt={(v) => `${v.toFixed(1)}%`}
              xFmt={(v) => `#${v}`}
              height={180}
            />
          </div>
          <div className="card">
            <div className="row wrap" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Resultado por</h3>
              <Seg value={by} onChange={setBy} options={[
                { value: 'weekday', label: 'Día' }, { value: 'hour', label: 'Hora (UTC)' }, { value: 'session', label: 'Sesión' },
                { value: 'symbol', label: 'Mercado' }, { value: 'setup', label: 'Setup' },
              ]} />
            </div>
            <BarChart
              items={groups.map((g) => ({ label: g.label, value: g.pnl, tip: <>{fmtMoney(g.pnl, true)} · {g.count} op. · acierto {fmtPct(g.winRate, 0)}</> }))}
              yFmt={(v) => `$${Math.round(v).toLocaleString('es')}`}
            />
          </div>
          {rHist.length > 0 && (
            <div className="card">
              <h3>Distribución de resultados en R</h3>
              <BarChart
                single="var(--series-1)"
                items={rHist.map((b) => ({ label: b.x0.toFixed(1), value: b.count, tip: <>{b.x0.toFixed(2)}R a {b.x1.toFixed(2)}R: {b.count} op.</> }))}
                yFmt={(v) => String(Math.round(v))}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
