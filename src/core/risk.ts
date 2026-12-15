import type { Instrument } from './types';
import { valuePerPriceUnit } from './instruments';

export interface SizingInput {
  inst: Instrument;
  balance: number;
  entry: number;
  sl: number;
  tp?: number;
  /** 'percent' = % del balance; 'money' = importe fijo en USD; 'lots' = lotaje fijo. */
  mode: 'percent' | 'money' | 'lots';
  value: number;
  commissionPerLot: number;
}

export interface SizingResult {
  lots: number;
  riskUsd: number;
  rewardUsd?: number;
  rr?: number;
  slPips: number;
  tpPips?: number;
  pipValue: number;
  /** El lotaje se redondeó por debajo del mínimo: el riesgo real supera al pedido. */
  belowMin: boolean;
}

/**
 * Calcula el lotaje para arriesgar una cantidad concreta (incluida la comisión),
 * y el ratio riesgo/beneficio de la operación.
 */
export function positionSize(i: SizingInput): SizingResult {
  const { inst } = i;
  const dist = Math.abs(i.entry - i.sl);
  const vpu = valuePerPriceUnit(inst, i.entry);
  const lossPerLot = dist * vpu + i.commissionPerLot;
  let lots: number;
  let belowMin = false;
  if (i.mode === 'lots') lots = i.value;
  else {
    const budget = i.mode === 'percent' ? (i.balance * i.value) / 100 : i.value;
    lots = lossPerLot > 0 ? budget / lossPerLot : 0;
    lots = Math.floor(lots / inst.lotStep + 1e-9) * inst.lotStep;
    if (lots < inst.minLot) {
      belowMin = true;
      lots = inst.minLot;
    }
  }
  lots = Number(lots.toFixed(4));
  const riskUsd = dist * vpu * lots + i.commissionPerLot * lots;
  let rewardUsd: number | undefined;
  let rr: number | undefined;
  let tpPips: number | undefined;
  if (i.tp !== undefined && Number.isFinite(i.tp)) {
    const tdist = Math.abs(i.tp - i.entry);
    rewardUsd = tdist * vpu * lots - i.commissionPerLot * lots;
    rr = dist > 0 ? tdist / dist : undefined;
    tpPips = tdist / inst.pip;
  }
  return { lots, riskUsd, rewardUsd, rr, slPips: dist / inst.pip, tpPips, pipValue: inst.pip * vpu, belowMin };
}

/** Precio de SL/TP a partir de una distancia en pips. */
export function priceFromPips(side: 'buy' | 'sell', entry: number, pips: number, inst: Instrument, kind: 'sl' | 'tp'): number {
  const d = pips * inst.pip;
  const up = (side === 'buy') === (kind === 'tp');
  return Number((up ? entry + d : entry - d).toFixed(inst.digits));
}
