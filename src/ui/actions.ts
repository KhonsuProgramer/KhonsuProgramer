import { useApp } from '../store/app';
import { useReplay } from '../store/replay';
import { priceFromPips, positionSize } from '../core/risk';
import { spreadOf } from '../core/engine';
import type { Side } from '../core/types';

/** Orden a mercado de un clic con los ajustes del modo scalper (o los de la sesión). */
export function quickOrder(side: Side, symbol?: string): boolean {
  const st = useReplay.getState();
  const app = useApp.getState();
  const meta = app.sessions.find((s) => s.id === st.sessionId);
  if (!st.engine || !st.ctx || !meta) return false;
  const sym = symbol ?? meta.panes[st.activePane]?.symbol ?? meta.symbols[0];
  const inst = st.ctx.instruments[sym];
  const bid = st.engine.prices[sym];
  if (bid === undefined) return false;
  const ask = bid + spreadOf(st.ctx, sym);
  const entry = side === 'buy' ? ask : bid;
  const preset = st.scalper
    ? app.settings.scalper
    : { riskMode: meta.defaults.riskMode, value: meta.defaults.riskValue, slPips: meta.defaults.slPips, tpPips: meta.defaults.tpPips };
  const sl = preset.slPips > 0 ? priceFromPips(side, entry, preset.slPips, inst, 'sl') : undefined;
  const tp = preset.tpPips > 0 ? priceFromPips(side, entry, preset.tpPips, inst, 'tp') : undefined;
  let lots = preset.value;
  if (preset.riskMode !== 'lots' && sl !== undefined) {
    lots = positionSize({
      inst, balance: st.engine.balance, entry, sl, mode: preset.riskMode, value: preset.value,
      commissionPerLot: st.ctx.costs.commissionPerLot[sym] ?? inst.defaultCommission,
    }).lots;
  } else if (preset.riskMode !== 'lots') lots = inst.minLot;
  return st.placeOrder({
    symbol: sym, side, type: 'market', lots, sl, tp,
    breakeven: st.scalper ? undefined : meta.defaults.breakeven,
    trailPips: !st.scalper && meta.defaults.trailPips > 0 ? meta.defaults.trailPips : undefined,
  });
}
