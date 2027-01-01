import { describe, expect, it } from 'vitest';
import * as E from '../src/core/engine';
import { INSTRUMENT_MAP } from '../src/core/instruments';
import type { Candle, EngineContext, PropRules } from '../src/core/types';
import { positionSize } from '../src/core/risk';
import { aggregate, generateSynthetic, parseCsv, parseDateTime } from '../src/core/data';
import { runMonteCarlo } from '../src/core/montecarlo';
import { computeStats } from '../src/core/stats';
import { runScript, BUILTIN_SCRIPTS } from '../src/core/script';
import { decodeBattle, decodeResult, encodeBattle, encodeResult, makeResult } from '../src/core/battle';

const eur = INSTRUMENT_MAP.EURUSD;
const ctx = (over: Partial<EngineContext['costs']> = {}, prop?: PropRules): EngineContext => ({
  sessionId: 's1',
  instruments: { EURUSD: eur },
  costs: { spreadPips: { EURUSD: 1 }, commissionPerLot: { EURUSD: 7 }, slippagePips: 0, intrabar: 'conservative', ...over },
  prop,
});
const bar = (time: number, o: number, h: number, l: number, c: number): Candle => ({ time, open: o, high: h, low: l, close: c, volume: 1 });

function start(c: EngineContext, price = 1.1) {
  let s = E.createEngine(10_000, 0, c.prop);
  s = E.processBar(s, c, 'EURUSD', bar(0, price, price, price, price));
  return s;
}

describe('motor de ejecución', () => {
  it('compra a mercado al ASK y cobra spread + comisión', () => {
    const c = ctx();
    let s = start(c);
    const r = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1 });
    expect(r.error).toBeUndefined();
    s = r.state;
    expect(s.positions[0].entry).toBeCloseTo(1.1001, 6);
    // Cerrar inmediatamente: pierde el spread (10 USD) + comisión (7 USD).
    s = E.closePosition(s, c, s.positions[0].id);
    expect(s.trades[0].pnl).toBeCloseTo(-17, 4);
    expect(s.balance).toBeCloseTo(9983, 4);
  });

  it('cierra por TP y por SL con el lado correcto del precio', () => {
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } });
    let s = start(c);
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1, sl: 1.099, tp: 1.102 }).state;
    s = E.processBar(s, c, 'EURUSD', bar(60, 1.1, 1.1025, 1.0995, 1.102));
    expect(s.positions.length).toBe(0);
    expect(s.trades[0].reason).toBe('tp');
    expect(s.trades[0].pnl).toBeCloseTo(200, 4);
    expect(s.trades[0].r).toBeCloseTo(2, 4);

    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'sell', type: 'market', lots: 0.5, sl: 1.103 }).state;
    s = E.processBar(s, c, 'EURUSD', bar(120, 1.102, 1.1035, 1.1015, 1.103));
    expect(s.trades[1].reason).toBe('sl');
    expect(s.trades[1].pnl).toBeCloseTo(-50, 4);
  });

  it('en modo conservador, si SL y TP caen en la misma vela gana el SL', () => {
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } });
    let s = start(c);
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1, sl: 1.099, tp: 1.101 }).state;
    s = E.processBar(s, c, 'EURUSD', bar(60, 1.1, 1.102, 1.098, 1.1));
    expect(s.trades[0].reason).toBe('sl');
  });

  it('ejecuta órdenes limitadas y stop, con hueco a favor en limitadas', () => {
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } });
    let s = start(c);
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'limit', lots: 1, price: 1.099 }).state;
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'stop', lots: 1, price: 1.105 }).state;
    expect(s.orders.length).toBe(2);
    s = E.processBar(s, c, 'EURUSD', bar(60, 1.098, 1.0985, 1.0975, 1.098)); // abre por debajo del límite
    expect(s.positions.length).toBe(1);
    expect(s.positions[0].entry).toBeCloseTo(1.098, 6);
    s = E.processBar(s, c, 'EURUSD', bar(120, 1.104, 1.106, 1.104, 1.1055));
    expect(s.positions.length).toBe(2);
    expect(s.positions[1].entry).toBeCloseTo(1.105, 6);
  });

  it('mueve el SL a breakeven al alcanzar 1R', () => {
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } });
    let s = start(c);
    s = E.placeOrder(s, c, {
      symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1, sl: 1.099,
      breakeven: { enabled: true, mode: 'R', trigger: 1, offsetPips: 1 },
    }).state;
    s = E.processBar(s, c, 'EURUSD', bar(60, 1.1, 1.1012, 1.0998, 1.1008));
    expect(s.positions[0].sl).toBeCloseTo(1.1001, 6);
    s = E.processBar(s, c, 'EURUSD', bar(120, 1.1008, 1.1009, 1.0995, 1.0996));
    expect(s.trades[0].reason).toBe('be');
    expect(s.trades[0].pnl).toBeCloseTo(10, 4);
  });

  it('suspende el desafío al superar la pérdida diaria', () => {
    const prop: PropRules = {
      enabled: true, name: 't', accountSize: 10_000, profitTargetPct: 8, maxDailyLossPct: 5, maxTotalLossPct: 10,
      totalLossMode: 'static', minTradingDays: 0, dayResetHourUtc: 0,
    };
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } }, prop);
    let s = start(c);
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1 }).state;
    const b = bar(60, 1.1, 1.1, 1.094, 1.095);
    s = E.processBar(s, c, 'EURUSD', b);
    s = E.finalizeStep(s, c, 60, { EURUSD: b });
    expect(s.prop?.status).toBe('failed');
    expect(s.positions.length).toBe(0);
    expect(E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1 }).error).toBeTruthy();
  });

  it('aprueba el desafío al alcanzar el objetivo', () => {
    const prop: PropRules = {
      enabled: true, name: 't', accountSize: 10_000, profitTargetPct: 1, maxDailyLossPct: 5, maxTotalLossPct: 10,
      totalLossMode: 'static', minTradingDays: 1, dayResetHourUtc: 0,
    };
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } }, prop);
    let s = start(c);
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1, tp: 1.1011 }).state;
    const b = bar(60, 1.1, 1.1012, 1.1, 1.1011);
    s = E.processBar(s, c, 'EURUSD', b);
    s = E.finalizeStep(s, c, 60, { EURUSD: b });
    expect(s.prop?.status).toBe('passed');
  });

  it('cierre parcial', () => {
    const c = ctx({ spreadPips: { EURUSD: 0 }, commissionPerLot: { EURUSD: 0 } });
    let s = start(c);
    s = E.placeOrder(s, c, { symbol: 'EURUSD', side: 'buy', type: 'market', lots: 1 }).state;
    s = E.closePosition(s, c, s.positions[0].id, 0.4);
    expect(s.positions[0].lots).toBeCloseTo(0.6, 6);
    expect(s.trades[0].lots).toBeCloseTo(0.4, 6);
  });
});

describe('riesgo y tamaño de posición', () => {
  it('calcula el lotaje para arriesgar el 1% con 20 pips', () => {
    const r = positionSize({ inst: eur, balance: 10_000, entry: 1.1, sl: 1.098, tp: 1.104, mode: 'percent', value: 1, commissionPerLot: 0 });
    expect(r.lots).toBeCloseTo(0.5, 6);
    expect(r.riskUsd).toBeCloseTo(100, 4);
    expect(r.rr).toBeCloseTo(2, 6);
    expect(r.slPips).toBeCloseTo(20, 6);
  });
  it('incluye la comisión en el riesgo', () => {
    const r = positionSize({ inst: eur, balance: 10_000, entry: 1.1, sl: 1.098, mode: 'money', value: 100, commissionPerLot: 7 });
    expect(r.riskUsd).toBeLessThanOrEqual(100);
    expect(r.lots).toBeCloseTo(0.48, 6); // 100 / (200 + 7) = 0.483 → 0.48
  });
});

describe('datos', () => {
  it('genera datos sintéticos deterministas y sin fines de semana', () => {
    const o = { inst: eur, seed: 7, start: Date.UTC(2024, 0, 1) / 1000, end: Date.UTC(2024, 0, 15) / 1000, tfSec: 60 };
    const a = generateSynthetic(o);
    const b = generateSynthetic(o);
    expect(a.length).toBeGreaterThan(10_000);
    expect(a[500]).toEqual(b[500]);
    expect(a.every((c) => new Date(c.time * 1000).getUTCDay() !== 6)).toBe(true);
    expect(a.every((c) => c.high >= c.low && c.high >= c.open && c.low <= c.close)).toBe(true);
  });
  it('agrega a temporalidades mayores', () => {
    const base = Array.from({ length: 120 }, (_, i) => bar(i * 60, 1 + i, 2 + i, i, 1.5 + i));
    const agg = aggregate(base, 3600, 60);
    expect(agg.bars.length).toBe(2);
    expect(agg.bars[0].open).toBe(1);
    expect(agg.bars[0].high).toBe(61);
    expect(agg.bars[0].close).toBe(60.5);
    expect(agg.startIdx[1]).toBe(60);
  });
  it('lee formatos de fecha comunes', () => {
    const t = Date.UTC(2024, 2, 5, 14, 30) / 1000;
    expect(parseDateTime('2024.03.05', '14:30')).toBe(t);
    expect(parseDateTime('2024-03-05 14:30:00')).toBe(t);
    expect(parseDateTime('05.03.2024 14:30:00.000')).toBe(t);
    expect(parseDateTime(String(t))).toBe(t);
    expect(parseDateTime(String(t * 1000))).toBe(t);
    expect(parseDateTime('20240305 143000')).toBe(t);
  });
  it('importa CSV de MetaTrader sin cabecera y de TradingView con cabecera', () => {
    const mt = '2024.03.05,14:30,1.1,1.2,1.0,1.15,10\n2024.03.05,14:31,1.15,1.25,1.1,1.2,12\n';
    const r1 = parseCsv(mt);
    expect(r1.candles.length).toBe(2);
    expect(r1.tfSec).toBe(60);
    const tv = 'time,open,high,low,close,Volume\n1709649000,1,2,0.5,1.5,3\n1709649300,1.5,2,1,1.8,4\n';
    const r2 = parseCsv(tv);
    expect(r2.candles[1].close).toBe(1.8);
    expect(r2.tfSec).toBe(300);
  });
  it('convierte ticks bid/ask a velas de 1 segundo', () => {
    const ticks = 'time,bid,ask\n2024-03-05 14:30:00.100,1.1,1.1001\n2024-03-05 14:30:00.500,1.1003,1.1004\n2024-03-05 14:30:01.200,1.1001,1.1002\n';
    const r = parseCsv(ticks);
    expect(r.tfSec).toBe(1);
    expect(r.candles.length).toBe(2);
    expect(r.candles[0].high).toBe(1.1003);
  });
});

describe('analítica', () => {
  it('Monte Carlo es reproducible y calcula probabilidades', () => {
    const inp = { samples: [2, -1, -1, 2, -1], mode: 'R' as const, riskPct: 1, startBalance: 10_000, trades: 100, simulations: 500, compounding: false, ruinPct: 0.5, prop: { targetPct: 8, maxLossPct: 10 }, seed: 3 };
    const a = runMonteCarlo(inp);
    const b = runMonteCarlo(inp);
    expect(a.medianFinal).toBe(b.medianFinal);
    expect(a.probProfit).toBeGreaterThan(0.5);
    expect(a.propPass! + a.propFail!).toBeLessThanOrEqual(1);
    expect(a.bands[0].p50).toBe(10_000);
  });
  it('estadísticas básicas', () => {
    const t = (pnl: number, i: number) => ({
      id: String(i), sessionId: 's', symbol: 'EURUSD', side: 'buy' as const, lots: 1, entry: 1, exit: 1, entryTime: i * 100, exitTime: i * 100 + 50,
      gross: pnl, commission: 0, pnl, mae: 0, mfe: 0, reason: 'manual' as const, orderType: 'market' as const, balanceAfter: 0, recordedAt: 0,
    });
    const st = computeStats([t(100, 1), t(-50, 2), t(-50, 3), t(200, 4)], 1000);
    expect(st.winRate).toBe(0.5);
    expect(st.profitFactor).toBe(3);
    expect(st.maxDrawdown).toBe(100);
    expect(st.maxConsecLosses).toBe(2);
  });
});

describe('Khonsu Script y batallas', () => {
  const bars = generateSynthetic({ inst: eur, seed: 1, start: Date.UTC(2024, 0, 2) / 1000, end: Date.UTC(2024, 0, 3) / 1000, tfSec: 300 });
  it('ejecuta todos los indicadores incluidos sin errores', () => {
    for (const s of BUILTIN_SCRIPTS) {
      const out = runScript(s.code, bars);
      expect(out.error, s.name).toBeUndefined();
    }
  });
  it('informa errores del script', () => {
    expect(runScript('plot(noExiste)', bars).error).toBeTruthy();
  });
  it('codifica y verifica batallas y resultados', () => {
    const cfg = { v: 1 as const, seed: 99, symbol: 'EURUSD', steps: 600, balance: 10_000, maxDDPct: 10, start: 1, title: 'Prueba' };
    expect(decodeBattle(encodeBattle(cfg))).toEqual(cfg);
    const r = makeResult({ battleId: 'X', player: 'Ana', returnPct: 0.05, maxDDPct: 0.02, trades: 4, winRate: 0.5, disqualified: false, finishedAt: 1 });
    expect(decodeResult(encodeResult(r))).toEqual(r);
    const tampered = encodeResult({ ...r, returnPct: 0.5 });
    expect(() => decodeResult(tampered)).toThrow();
  });
});
