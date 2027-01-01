import { useEffect, useState } from 'react';
import { useApp, type SessionMeta } from '../../store/app';
import { useReplay } from '../../store/replay';
import { spreadOf } from '../../core/engine';
import { positionSize, priceFromPips } from '../../core/risk';
import { fmtMoney } from '../../core/stats';
import type { BreakevenRule, Side } from '../../core/types';
import { NumField, Seg } from './ui';

export function OrderTicket({ meta }: { meta: SessionMeta }) {
  const activePane = useReplay((s) => s.activePane);
  const symbol = meta.panes[activePane]?.symbol ?? meta.symbols[0];
  const ticket = useReplay((s) => s.ticket);
  const setTicket = useReplay((s) => s.setTicket);
  const bid = useReplay((s) => s.engine?.prices[symbol]);
  const balance = useReplay((s) => s.engine?.balance ?? 0);
  const ctx = useReplay((s) => s.ctx);
  const propBlocked = useReplay((s) => !!s.engine?.prop && s.engine.prop.status !== 'active');
  const updateSession = useApp((s) => s.updateSession);
  const journal = useApp((s) => s.journal);
  const d = meta.defaults;
  const [riskMode, setRiskMode] = useState(d.riskMode);
  const [riskValue, setRiskValue] = useState(d.riskValue);
  const [be, setBe] = useState<BreakevenRule>(d.breakeven);
  const [trail, setTrail] = useState(d.trailPips);
  const [setup, setSetup] = useState('');

  const inst = meta.instruments[symbol];
  const spread = ctx ? spreadOf(ctx, symbol) : 0;
  const ask = bid !== undefined ? bid + spread : undefined;
  const side: Side = ticket?.side ?? 'buy';
  const type = ticket?.type ?? 'market';
  const ref = type === 'market' ? (side === 'buy' ? ask : bid) : ticket?.entry;

  const dir = side === 'buy' ? 1 : -1;
  const round = (p: number) => Number(p.toFixed(inst.digits));
  // A mercado, SL/TP se guardan como distancia a la entrada para que no se
  // desplacen cuando el precio avanza; en pendientes son precios absolutos.
  const defaultsFor = (sd: Side, tp: typeof type, entry?: number) => {
    const slDist = d.slPips > 0 ? d.slPips * inst.pip : undefined;
    const tpDist = d.tpPips > 0 ? d.tpPips * inst.pip : undefined;
    if (tp === 'market') return { slDist, tpDist, sl: undefined, tp: undefined };
    if (entry === undefined) return { slDist: undefined, tpDist: undefined, sl: undefined, tp: undefined };
    return {
      slDist: undefined, tpDist: undefined,
      sl: slDist !== undefined ? priceFromPips(sd, entry, d.slPips, inst, 'sl') : undefined,
      tp: tpDist !== undefined ? priceFromPips(sd, entry, d.tpPips, inst, 'tp') : undefined,
    };
  };

  // Inicializa o reajusta el ticket al cambiar de símbolo.
  useEffect(() => {
    if (bid === undefined) return;
    if (!ticket || ticket.symbol !== symbol) setTicket({ symbol, side: 'buy', type: 'market', entry: undefined, pick: null, visible: true, ...defaultsFor('buy', 'market') });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, bid === undefined]);

  if (bid === undefined || !ticket || !ctx) return <div className="muted">Cargando precios…</div>;

  const slPrice = type === 'market' ? (ref !== undefined && ticket.slDist !== undefined ? round(ref - dir * ticket.slDist) : undefined) : ticket.sl;
  const tpPrice = type === 'market' ? (ref !== undefined && ticket.tpDist !== undefined ? round(ref + dir * ticket.tpDist) : undefined) : ticket.tp;
  const priceOf = (f: 'sl' | 'tp') => (f === 'sl' ? slPrice : tpPrice);
  const setPrice = useReplay.getState().setTicketPrice;

  const pendingEntry = (sd: Side, tp: typeof type) => {
    const base = sd === 'buy' ? ask! : bid;
    const off = 10 * inst.pip * (tp === 'limit' ? -1 : 1) * (sd === 'buy' ? 1 : -1);
    return round(base + off);
  };
  const switchSide = (sd: Side) => {
    if (type === 'market') return setTicket({ side: sd });
    const entry = pendingEntry(sd, type);
    setTicket({ side: sd, entry, ...defaultsFor(sd, type, entry) });
  };
  const switchType = (tp: typeof type) => {
    if (tp === type) return;
    if (tp === 'market') {
      // Conserva las distancias actuales respecto a la entrada.
      const e = ticket.entry;
      setTicket({
        type: tp, entry: undefined, sl: undefined, tp: undefined,
        slDist: e !== undefined && ticket.sl !== undefined ? dir * (e - ticket.sl) : defaultsFor(side, 'market').slDist,
        tpDist: e !== undefined && ticket.tp !== undefined ? dir * (ticket.tp - e) : defaultsFor(side, 'market').tpDist,
      });
      return;
    }
    const entry = pendingEntry(side, tp);
    if (type === 'market') {
      setTicket({
        type: tp, entry, slDist: undefined, tpDist: undefined,
        sl: ticket.slDist !== undefined ? round(entry - dir * ticket.slDist) : undefined,
        tp: ticket.tpDist !== undefined ? round(entry + dir * ticket.tpDist) : undefined,
      });
    } else setTicket({ type: tp, entry, ...defaultsFor(side, tp, entry) });
  };

  const pipsOf = (p?: number) => (p === undefined || ref === undefined ? undefined : Number((Math.abs(p - ref) / inst.pip).toFixed(1)));
  const setPips = (field: 'sl' | 'tp', pips?: number) => {
    const dist = pips === undefined || pips <= 0 ? undefined : pips * inst.pip;
    if (type === 'market') return setTicket({ [field === 'sl' ? 'slDist' : 'tpDist']: dist });
    if (ref === undefined) return;
    setTicket({ [field]: dist === undefined ? undefined : priceFromPips(side, ref, pips!, inst, field) });
  };
  const setRR = (r: number) => {
    if (type === 'market') {
      if (ticket.slDist !== undefined) setTicket({ tpDist: Math.abs(ticket.slDist) * r });
    } else if (ref !== undefined && ticket.sl !== undefined) setTicket({ tp: round(ref + (ref - ticket.sl) * r) });
  };
  const commission = ctx.costs.commissionPerLot[symbol] ?? inst.defaultCommission;
  const sizing =
    ref !== undefined && slPrice !== undefined
      ? positionSize({ inst, balance, entry: ref, sl: slPrice, tp: tpPrice, mode: riskMode, value: riskValue, commissionPerLot: commission })
      : null;
  const lots = riskMode === 'lots' ? riskValue : sizing?.lots;
  const setups = [...new Set(journal.map((t) => t.setup).filter(Boolean))] as string[];

  const submit = () => {
    if (!lots) {
      useReplay.getState().notify(riskMode === 'lots' ? 'Indica el lotaje.' : 'Para calcular el lotaje por riesgo necesitas un SL.', 'error');
      return;
    }
    useReplay.getState().placeOrder({
      symbol, side, type, lots, price: ticket.entry, sl: slPrice, tp: tpPrice,
      breakeven: be.enabled ? be : undefined, trailPips: trail > 0 ? trail : undefined, setup: setup || undefined,
    });
  };
  const saveDefaults = () => {
    updateSession(meta.id, {
      defaults: { ...d, riskMode, riskValue, breakeven: be, trailPips: trail, slPips: pipsOf(slPrice) ?? d.slPips, tpPips: pipsOf(tpPrice) ?? d.tpPips },
    });
    useReplay.getState().notify('Valores guardados como predeterminados de la sesión.', 'good');
  };

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="side-btns">
        <button className={`btn sell ${side === 'sell' ? '' : 'off'}`} onClick={() => switchSide('sell')}>Venta<b>{bid.toFixed(inst.digits)}</b></button>
        <button className={`btn buy ${side === 'buy' ? '' : 'off'}`} onClick={() => switchSide('buy')}>Compra<b>{ask!.toFixed(inst.digits)}</b></button>
      </div>
      <div className="row small muted" style={{ justifyContent: 'space-between' }}>
        <span>{meta.battle ? 'Mercado oculto' : symbol}</span>
        <span>Spread {(spread / inst.pip).toFixed(1)} pips · Comisión ${commission}/lote</span>
      </div>
      <Seg value={type} onChange={switchType} options={[{ value: 'market', label: 'Mercado' }, { value: 'limit', label: 'Limitada' }, { value: 'stop', label: 'Stop' }]} />
      {type !== 'market' && (
        <div className="row">
          <div className="grow"><NumField label="Precio de entrada" value={ticket.entry} step={inst.pip} onChange={(v) => setTicket({ entry: v })} /></div>
          <button className={`btn sm ${ticket.pick === 'entry' ? 'active' : ''}`} style={{ alignSelf: 'flex-end' }} onClick={() => setTicket({ pick: ticket.pick === 'entry' ? null : 'entry' })} title="Elegir en el gráfico">⌖</button>
        </div>
      )}
      {(['sl', 'tp'] as const).map((f) => (
        <div key={f} className="row" style={{ alignItems: 'flex-end' }}>
          <div className="grow"><NumField label={f === 'sl' ? 'Stop loss' : 'Take profit'} value={priceOf(f)} step={inst.pip} onChange={(v) => setPrice(f, v)} /></div>
          <div style={{ width: 82 }}><NumField label="pips" value={pipsOf(priceOf(f))} step={0.1} onChange={(v) => setPips(f, v)} /></div>
          <button className={`btn sm ${ticket.pick === f ? 'active' : ''}`} onClick={() => setTicket({ pick: ticket.pick === f ? null : f })} title="Elegir en el gráfico">⌖</button>
          <button className="btn sm ghost" onClick={() => setPrice(f, undefined)} title="Quitar">✕</button>
        </div>
      ))}
      <div className="row wrap small">
        <span className="muted">TP rápido:</span>
        {[1, 1.5, 2, 3, 5].map((r) => (
          <button key={r} className="btn sm" disabled={slPrice === undefined} onClick={() => setRR(r)}>
            1:{r}
          </button>
        ))}
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <Seg value={riskMode} onChange={setRiskMode} options={[{ value: 'percent', label: '%' }, { value: 'money', label: '$' }, { value: 'lots', label: 'Lotes' }]} />
        <div className="grow"><NumField label={riskMode === 'percent' ? 'Riesgo (% del balance)' : riskMode === 'money' ? 'Riesgo (USD)' : 'Lotes'} value={riskValue} step={riskMode === 'lots' ? inst.lotStep : 0.1} onChange={(v) => setRiskValue(v ?? 0)} /></div>
      </div>
      <div className="rr-box">
        <div><span className="muted">Lotes</span><b>{lots !== undefined ? lots : '—'}</b></div>
        <div><span className="muted">Riesgo</span><b className="neg">{sizing ? fmtMoney(sizing.riskUsd) : '—'}</b></div>
        <div><span className="muted">R:R</span><b>{sizing?.rr ? `1:${sizing.rr.toFixed(2)}` : '—'}</b></div>
        <div><span className="muted">Beneficio</span><b className="pos">{sizing?.rewardUsd !== undefined ? fmtMoney(sizing.rewardUsd) : '—'}</b></div>
        <div><span className="muted">Valor pip</span><b>{sizing ? `$${(sizing.pipValue * (lots ?? 0)).toFixed(2)}` : '—'}</b></div>
        <div><span className="muted">% balance</span><b>{sizing ? `${((sizing.riskUsd / balance) * 100).toFixed(2)}%` : '—'}</b></div>
      </div>
      {sizing?.belowMin && riskMode !== 'lots' && <div className="badge warning">El lote mínimo ({inst.minLot}) supera el riesgo indicado.</div>}

      <details>
        <summary className="text2" style={{ cursor: 'pointer' }}>Breakeven automático y trailing {be.enabled ? '· activo' : ''}</summary>
        <div className="col" style={{ marginTop: 8 }}>
          <label className="check"><input type="checkbox" checked={be.enabled} onChange={(e) => setBe({ ...be, enabled: e.target.checked })} /> Mover SL a breakeven automáticamente</label>
          <div className="grid3">
            <label className="field">Disparo
              <select value={be.mode} onChange={(e) => setBe({ ...be, mode: e.target.value as 'R' | 'pips' })}>
                <option value="R">en R</option>
                <option value="pips">en pips</option>
              </select>
            </label>
            <NumField label={be.mode === 'R' ? 'A los (R)' : 'A los (pips)'} value={be.trigger} step={0.1} onChange={(v) => setBe({ ...be, trigger: v ?? 1 })} />
            <NumField label="+ pips" value={be.offsetPips} step={0.1} onChange={(v) => setBe({ ...be, offsetPips: v ?? 0 })} />
          </div>
          <NumField label="Trailing stop (pips, 0 = desactivado)" value={trail} step={0.5} onChange={(v) => setTrail(v ?? 0)} />
        </div>
      </details>
      <label className="field">Setup / estrategia
        <input type="text" list="setups" value={setup} placeholder="p. ej. Ruptura de rango" onChange={(e) => setSetup(e.target.value)} />
        <datalist id="setups">{setups.map((s) => <option key={s} value={s} />)}</datalist>
      </label>
      <button className={`btn ${side === 'buy' ? 'buy' : 'sell'}`} style={{ minHeight: 44 }} onClick={submit} disabled={propBlocked}>
        {side === 'buy' ? 'Comprar' : 'Vender'} {lots ?? ''} {meta.battle ? '' : symbol} {type === 'market' ? 'a mercado' : type === 'limit' ? 'limitada' : 'stop'}
      </button>
      <div className="row">
        <label className="check small" title="Muestra la entrada, el SL y el TP de la orden nueva mientras esta pestaña está abierta"><input type="checkbox" checked={ticket.visible} onChange={(e) => setTicket({ visible: e.target.checked })} /> Previsualizar</label>
        <span className="spacer" />
        <button className="btn sm ghost" onClick={saveDefaults}>Guardar como predeterminado</button>
      </div>
    </div>
  );
}
