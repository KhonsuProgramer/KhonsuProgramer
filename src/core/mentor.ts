/**
 * Mentor local (sin conexión): análisis heurístico del diario y asistencia en el gráfico.
 * Es el nivel "intermedio" de la IA. El nivel avanzado (plan Pro) añade un chat con Claude.
 */
import type { Candle, Instrument, Trade } from './types';
import { computeStats, fmtMoney, fmtPct, groupBy } from './stats';
import { atr, ema, pivots } from './indicators';

export interface Insight {
  level: 'good' | 'warning' | 'critical' | 'info';
  title: string;
  detail: string;
}

export function analyzeTrades(trades: Trade[], startBalance: number): Insight[] {
  const out: Insight[] = [];
  if (trades.length < 5) {
    out.push({ level: 'info', title: 'Pocas operaciones', detail: 'Registra al menos 20–30 operaciones para que el análisis sea fiable.' });
    if (!trades.length) return out;
  }
  const st = computeStats(trades, startBalance);
  const sorted = [...trades].sort((a, b) => a.entryTime - b.entryTime);

  // Rentabilidad general
  if (st.profitFactor >= 1.5 && st.count >= 20)
    out.push({ level: 'good', title: 'Ventaja positiva', detail: `Factor de beneficio ${st.profitFactor.toFixed(2)} y esperanza de ${fmtMoney(st.expectancy)} por operación.` });
  else if (st.profitFactor < 1 && st.count >= 10)
    out.push({ level: 'critical', title: 'Esperanza negativa', detail: `Pierdes ${fmtMoney(-st.expectancy)} de media por operación (factor ${st.profitFactor.toFixed(2)}). Revisa tus criterios de entrada antes de aumentar el riesgo.` });

  // Gestión de stops
  const noSl = trades.filter((t) => t.initialSl === undefined);
  if (noSl.length / trades.length > 0.2)
    out.push({ level: 'critical', title: 'Operaciones sin stop loss', detail: `${noSl.length} de ${trades.length} operaciones (${fmtPct(noSl.length / trades.length, 0)}) no tenían SL al abrir. Sin SL no puedes medir el riesgo en R.` });

  // RR
  if (st.avgWin > 0 && st.avgLoss > 0) {
    const payoff = st.avgWin / st.avgLoss;
    const be = 1 / (1 + payoff);
    if (st.winRate < be)
      out.push({ level: 'warning', title: 'Relación ganancia/pérdida insuficiente', detail: `Con un payoff de ${payoff.toFixed(2)} necesitas acertar más del ${fmtPct(be, 0)} y aciertas el ${fmtPct(st.winRate, 0)}. Deja correr las ganadoras o ajusta el SL.` });
  }

  // Cortar ganancias / dejar correr pérdidas
  const winners = trades.filter((t) => t.pnl > 0);
  const losers = trades.filter((t) => t.pnl < 0);
  if (winners.length >= 3 && losers.length >= 3) {
    const hw = winners.reduce((a, t) => a + (t.exitTime - t.entryTime), 0) / winners.length;
    const hl = losers.reduce((a, t) => a + (t.exitTime - t.entryTime), 0) / losers.length;
    if (hl > hw * 1.5)
      out.push({ level: 'warning', title: 'Mantienes las perdedoras más tiempo', detail: `Las perdedoras duran de media ${(hl / hw).toFixed(1)}× más que las ganadoras. Es un patrón típico de esperar a que "vuelva".` });
    const leftOnTable = winners.filter((t) => t.tp === undefined && t.mfe > Math.abs(t.exit - t.entry) * 2).length;
    if (leftOnTable >= 3)
      out.push({ level: 'info', title: 'Ganancias recortadas', detail: `En ${leftOnTable} ganadoras el precio llegó a más del doble de tu salida. Prueba salidas parciales o trailing stop.` });
  }

  // Revenge trading: operación abierta poco después de una pérdida con mayor tamaño
  let revenge = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (prev.pnl < 0 && cur.entryTime - prev.exitTime < 15 * 60 && cur.lots > prev.lots * 1.2) revenge++;
  }
  if (revenge >= 2)
    out.push({ level: 'critical', title: 'Posible revenge trading', detail: `${revenge} veces abriste una operación más grande menos de 15 min después de una pérdida.` });

  // Sobreoperar
  const byDay = new Map<number, number>();
  for (const t of trades) byDay.set(Math.floor(t.entryTime / 86400), (byDay.get(Math.floor(t.entryTime / 86400)) ?? 0) + 1);
  const heavyDays = [...byDay.values()].filter((n) => n >= 8).length;
  if (heavyDays >= 2)
    out.push({ level: 'warning', title: 'Días con exceso de operaciones', detail: `${heavyDays} días con 8 o más operaciones. Define un máximo diario en tu plan.` });

  // Mejores y peores franjas
  const sessions = groupBy(trades, 'session').filter((b) => b.count >= 3);
  if (sessions.length >= 2) {
    const best = sessions.reduce((a, b) => (b.pnl > a.pnl ? b : a));
    const worst = sessions.reduce((a, b) => (b.pnl < a.pnl ? b : a));
    if (best.pnl > 0) out.push({ level: 'good', title: `Mejor sesión: ${best.label}`, detail: `${fmtMoney(best.pnl, true)} en ${best.count} operaciones (acierto ${fmtPct(best.winRate, 0)}).` });
    if (worst.pnl < 0) out.push({ level: 'warning', title: `Sesión a evitar: ${worst.label}`, detail: `${fmtMoney(worst.pnl, true)} en ${worst.count} operaciones. Considera no operar en esa franja.` });
  }
  const sides = groupBy(trades, 'side');
  if (sides.length === 2 && Math.sign(sides[0].pnl) !== Math.sign(sides[1].pnl)) {
    const bad = sides.find((s) => s.pnl < 0)!;
    out.push({ level: 'info', title: `Sesgo direccional`, detail: `Las ${bad.label.toLowerCase()} restan ${fmtMoney(-bad.pnl)}. ¿Estás operando contra la tendencia mayor?` });
  }
  const setups = groupBy(trades, 'setup').filter((b) => b.count >= 3 && b.key !== '—');
  if (setups.length) {
    const top = setups[0];
    out.push({ level: top.pnl > 0 ? 'good' : 'warning', title: `Setup más rentable: ${top.label}`, detail: `${fmtMoney(top.pnl, true)} en ${top.count} operaciones.` });
  }
  if (st.maxConsecLosses >= 5)
    out.push({ level: 'warning', title: 'Rachas perdedoras largas', detail: `Llegaste a ${st.maxConsecLosses} pérdidas seguidas. Ajusta el riesgo por operación para que una racha así no supere tu pérdida diaria máxima.` });
  if (st.maxDrawdownPct > 0.1)
    out.push({ level: 'warning', title: 'Drawdown elevado', detail: `Drawdown máximo de ${fmtPct(st.maxDrawdownPct)}. La mayoría de desafíos de fondeo limitan la pérdida total al 6–10%.` });
  return out;
}

export interface ChartAssist {
  trend: 'alcista' | 'bajista' | 'lateral';
  trendDetail: string;
  atr: number;
  supports: number[];
  resistances: number[];
  suggestion: string;
}

/** Asistencia en el gráfico: tendencia, volatilidad y niveles de soporte/resistencia. */
export function chartAssist(bars: Candle[], inst: Instrument): ChartAssist | null {
  if (bars.length < 60) return null;
  const close = bars.map((b) => b.close);
  const high = bars.map((b) => b.high);
  const low = bars.map((b) => b.low);
  const e50 = ema(close, 50);
  const e20 = ema(close, 20);
  const a = atr(high, low, close, 14);
  const last = bars.length - 1;
  const price = close[last];
  const slope = (e50[last] - e50[last - 10]) / (a[last] || 1);
  const trend: ChartAssist['trend'] = slope > 0.5 && price > e50[last] ? 'alcista' : slope < -0.5 && price < e50[last] ? 'bajista' : 'lateral';
  const pv = pivots(high, low, 5, 5);
  const levels = [...pv.highs.map((i) => high[i]), ...pv.lows.map((i) => low[i])].slice(-80);
  // Agrupar niveles cercanos (dentro de 0.5 ATR).
  const tol = (a[last] || price * 0.001) * 0.5;
  const clusters: { price: number; n: number }[] = [];
  for (const l of levels.sort((x, y) => x - y)) {
    const c = clusters.find((k) => Math.abs(k.price - l) <= tol);
    if (c) { c.price = (c.price * c.n + l) / (c.n + 1); c.n++; } else clusters.push({ price: l, n: 1 });
  }
  const strong = clusters.filter((c) => c.n >= 2).sort((x, y) => y.n - x.n);
  const supports = strong.filter((c) => c.price < price).sort((x, y) => y.price - x.price).slice(0, 3).map((c) => c.price);
  const resistances = strong.filter((c) => c.price > price).sort((x, y) => x.price - y.price).slice(0, 3).map((c) => c.price);
  const atrPips = a[last] / inst.pip;
  const fmt = (p: number) => p.toFixed(inst.digits);
  let suggestion: string;
  if (trend === 'alcista')
    suggestion = `Tendencia alcista: busca compras en retrocesos hacia la EMA 20 (${fmt(e20[last])})${supports[0] ? ` o el soporte ${fmt(supports[0])}` : ''}. Un SL de ~1.5 ATR serían ${(atrPips * 1.5).toFixed(1)} pips.`;
  else if (trend === 'bajista')
    suggestion = `Tendencia bajista: busca ventas en retrocesos hacia la EMA 20 (${fmt(e20[last])})${resistances[0] ? ` o la resistencia ${fmt(resistances[0])}` : ''}. Un SL de ~1.5 ATR serían ${(atrPips * 1.5).toFixed(1)} pips.`;
  else
    suggestion = `Mercado lateral: opera los extremos del rango${supports[0] && resistances[0] ? ` (${fmt(supports[0])} – ${fmt(resistances[0])})` : ''} o espera una ruptura con volumen.`;
  return {
    trend,
    trendDetail: `Precio ${price > e50[last] ? 'sobre' : 'bajo'} la EMA 50; pendiente ${slope.toFixed(2)} ATR en 10 velas.`,
    atr: a[last],
    supports,
    resistances,
    suggestion,
  };
}
