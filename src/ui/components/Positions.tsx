import { useState } from 'react';
import { useReplay, useEquity } from '../../store/replay';
import type { SessionMeta } from '../../store/app';
import { floating, propLevels, riskUsd } from '../../core/engine';
import { fmtPrice } from '../../core/instruments';
import { fmtMoney, fmtPct, fmtTime } from '../../core/stats';
import { Progress } from './ui';

export function PositionsPanel({ meta }: { meta: SessionMeta }) {
  const engine = useReplay((s) => s.engine);
  const ctx = useReplay((s) => s.ctx);
  const st = useReplay.getState();
  const [edit, setEdit] = useState<string | null>(null);
  const [sl, setSl] = useState('');
  const [tp, setTp] = useState('');
  if (!engine || !ctx) return null;
  const recent = [...engine.trades].slice(-15).reverse();
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row">
        <h3 style={{ margin: 0 }}>Posiciones ({engine.positions.length})</h3>
        <span className="spacer" />
        <button className="btn sm" disabled={!engine.positions.length} onClick={() => st.breakeven()} title="E">BE todas</button>
        <button className="btn sm danger" disabled={!engine.positions.length} onClick={() => st.closeAll()} title="X">Cerrar todas</button>
      </div>
      {!engine.positions.length && <div className="muted small">Sin posiciones abiertas.</div>}
      {engine.positions.map((p) => {
        const inst = meta.instruments[p.symbol];
        const fl = floating(engine, ctx, p);
        const risk = riskUsd(p, ctx);
        return (
          <div key={p.id} className="pos-card">
            <div className="row">
              <span className={`badge ${p.side === 'buy' ? 'good' : 'critical'}`}>{p.side === 'buy' ? 'COMPRA' : 'VENTA'}</span>
              <b>{p.symbol}</b> <span className="muted">{p.lots} lotes</span>
              <span className="spacer" />
              <b className={fl >= 0 ? 'pos' : 'neg'}>{fmtMoney(fl, true)}</b>
            </div>
            <div className="row small muted wrap">
              <span>Entrada {fmtPrice(inst, p.entry)}</span>
              <span>SL {fmtPrice(inst, p.sl)}{p.beApplied ? ' (BE)' : ''}</span>
              <span>TP {fmtPrice(inst, p.tp)}</span>
              {risk ? <span>{(fl / risk).toFixed(2)}R</span> : null}
            </div>
            {edit === p.id ? (
              <div className="row">
                <input type="number" placeholder="SL" value={sl} step={inst.pip} onChange={(e) => setSl(e.target.value)} />
                <input type="number" placeholder="TP" value={tp} step={inst.pip} onChange={(e) => setTp(e.target.value)} />
                <button className="btn sm primary" onClick={() => {
                  st.modifyPosition(p.id, { sl: sl === '' ? null : Number(sl), tp: tp === '' ? null : Number(tp) });
                  setEdit(null);
                }}>OK</button>
              </div>
            ) : (
              <div className="row wrap">
                <button className="btn sm" onClick={() => { setEdit(p.id); setSl(p.sl?.toFixed(inst.digits) ?? ''); setTp(p.tp?.toFixed(inst.digits) ?? ''); }}>Editar SL/TP</button>
                <button className="btn sm" onClick={() => st.breakeven(p.id)}>BE</button>
                <button className="btn sm" disabled={p.lots / 2 < inst.minLot} onClick={() => st.closePosition(p.id, p.lots / 2)}>Cerrar 50%</button>
                <button className="btn sm danger" onClick={() => st.closePosition(p.id)}>Cerrar</button>
              </div>
            )}
          </div>
        );
      })}
      {engine.orders.length > 0 && (
        <>
          <div className="row"><h3 style={{ margin: 0 }}>Órdenes pendientes ({engine.orders.length})</h3><span className="spacer" />
            <button className="btn sm" onClick={() => st.cancelAll()} title="C">Cancelar todas</button></div>
          {engine.orders.map((o) => (
            <div key={o.id} className="pos-card">
              <div className="row">
                <span className="badge info">{o.side === 'buy' ? 'Compra' : 'Venta'} {o.type === 'limit' ? 'limitada' : 'stop'}</span>
                <b>{o.symbol}</b><span className="muted">{o.lots}</span><span className="spacer" />
                <span className="mono">{fmtPrice(meta.instruments[o.symbol], o.price)}</span>
                <button className="btn sm ghost" onClick={() => st.cancelOrder(o.id)} aria-label="Cancelar">✕</button>
              </div>
            </div>
          ))}
        </>
      )}
      <h3 style={{ margin: '6px 0 0' }}>Últimas operaciones</h3>
      {!recent.length && <div className="muted small">Todavía no hay operaciones cerradas.</div>}
      {recent.map((t) => (
        <div key={t.id} className="row small" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 4 }}>
          <span className={t.side === 'buy' ? 'pos' : 'neg'}>{t.side === 'buy' ? '▲' : '▼'}</span>
          <span>{t.symbol}</span>
          <span className="muted">{meta.battle ? '' : fmtTime(t.exitTime)}</span>
          <span className="spacer" />
          {t.r !== undefined && <span className="muted">{t.r.toFixed(2)}R</span>}
          <b className={t.pnl >= 0 ? 'pos' : 'neg'}>{fmtMoney(t.pnl, true)}</b>
        </div>
      ))}
    </div>
  );
}

export function AccountPanel({ meta }: { meta: SessionMeta }) {
  const engine = useReplay((s) => s.engine);
  const equity = useEquity();
  if (!engine) return null;
  const wins = engine.trades.filter((t) => t.pnl > 0).length;
  const net = engine.balance - meta.startBalance;
  const dd = engine.peakEquity > 0 ? (engine.peakEquity - equity) / engine.peakEquity : 0;
  const rules = meta.prop;
  const lv = rules?.enabled ? propLevels(engine, rules) : null;
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="kv"><span>Balance</span><b className="num">{fmtMoney(engine.balance)}</b></div>
      <div className="kv"><span>Equity</span><b className="num">{fmtMoney(equity)}</b></div>
      <div className="kv"><span>Flotante</span><b className={`num ${equity - engine.balance >= 0 ? 'pos' : 'neg'}`}>{fmtMoney(equity - engine.balance, true)}</b></div>
      <div className="kv"><span>Resultado neto</span><b className={`num ${net >= 0 ? 'pos' : 'neg'}`}>{fmtMoney(net, true)} ({fmtPct(net / meta.startBalance, 2, true)})</b></div>
      <div className="kv"><span>Drawdown actual</span><span className="num">{fmtPct(dd, 2)}</span></div>
      <div className="kv"><span>Drawdown máximo</span><span className="num neg">{fmtMoney(engine.maxDrawdown)} ({fmtPct(engine.maxDrawdownPct, 2)})</span></div>
      <div className="kv"><span>Operaciones</span><span className="num">{engine.trades.length} · acierto {engine.trades.length ? fmtPct(wins / engine.trades.length, 0) : '—'}</span></div>
      <div className="kv"><span>Comisiones pagadas</span><span className="num">{fmtMoney(engine.trades.reduce((a, t) => a + t.commission, 0))}</span></div>
      {rules?.enabled && engine.prop && lv && (
        <div className="card" style={{ padding: 10 }}>
          <h3>Desafío: {rules.name}</h3>
          <div className={`prop-status ${engine.prop.status}`}>
            {engine.prop.status === 'active' ? 'En curso' : engine.prop.status === 'passed' ? '✓ Superado' : '✕ Suspendido'}
          </div>
          {engine.prop.reason && <p className="small text2" style={{ marginTop: 6 }}>{engine.prop.reason}</p>}
          <PropBar label={`Objetivo +${rules.profitTargetPct}%`} cur={engine.balance - rules.accountSize} total={lv.target - rules.accountSize} good />
          <PropBar label={`Pérdida diaria (máx ${rules.maxDailyLossPct}%)`} cur={Math.max(0, engine.prop.dayStartBalance - Math.min(equity, engine.prop.dayStartBalance))} total={engine.prop.dayStartBalance - lv.dailyFloor} />
          <PropBar label={`Pérdida total (máx ${rules.maxTotalLossPct}%${rules.totalLossMode === 'trailing' ? ' dinámica' : ''})`} cur={lv.totalFloor + (rules.maxTotalLossPct / 100) * rules.accountSize - equity} total={(rules.maxTotalLossPct / 100) * rules.accountSize} />
          <div className="kv small"><span>Límite diario de equity</span><span className="mono">{fmtMoney(lv.dailyFloor)}</span></div>
          <div className="kv small"><span>Límite total de equity</span><span className="mono">{fmtMoney(lv.totalFloor)}</span></div>
          <div className="kv small"><span>Días operados</span><span>{engine.prop.tradingDays.length} / {rules.minTradingDays} mín.</span></div>
        </div>
      )}
    </div>
  );
}

function PropBar({ label, cur, total, good }: { label: string; cur: number; total: number; good?: boolean }) {
  const v = total > 0 ? cur / total : 0;
  const color = good ? 'var(--good)' : v > 0.8 ? 'var(--critical)' : v > 0.5 ? 'var(--warning)' : 'var(--accent)';
  return (
    <div className="col" style={{ gap: 3, marginTop: 8 }}>
      <div className="kv small"><span>{label}</span><span className="num">{fmtMoney(Math.max(0, cur))} / {fmtMoney(total)}</span></div>
      <Progress value={v} color={color} />
    </div>
  );
}
