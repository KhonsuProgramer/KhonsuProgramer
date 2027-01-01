/**
 * Motor de ejecución del simulador. Funciones puras: cada operación devuelve un estado nuevo
 * (sin mutar el anterior), lo que permite rebobinar guardando referencias a estados previos.
 *
 * Convenciones: las velas son precios BID. ASK = BID + spread. Las compras abren al ASK y
 * cierran al BID; las ventas abren al BID y cierran al ASK.
 */
import type {
  BreakevenRule, Candle, CloseReason, EngineContext, EngineEvent, EngineState, Order, Position, PropRules, Side, Trade,
} from './types';
import { valuePerPriceUnit } from './instruments';

export function createEngine(balance: number, time: number, prop?: PropRules): EngineState {
  return {
    balance,
    positions: [],
    orders: [],
    trades: [],
    prices: {},
    time,
    peakEquity: balance,
    maxDrawdown: 0,
    maxDrawdownPct: 0,
    minEquity: balance,
    nextId: 1,
    events: [],
    prop: prop?.enabled
      ? {
          status: 'active',
          dayKey: dayKey(time, prop.dayResetHourUtc),
          dayStartBalance: balance,
          dayMinEquity: balance,
          highWater: balance,
          tradingDays: [],
        }
      : undefined,
  };
}

export const dayKey = (t: number, resetHourUtc: number) => Math.floor((t - resetHourUtc * 3600) / 86400);

export function spreadOf(ctx: EngineContext, symbol: string): number {
  const inst = ctx.instruments[symbol];
  return (ctx.costs.spreadPips[symbol] ?? inst.defaultSpreadPips) * inst.pip;
}

function slipOf(ctx: EngineContext, symbol: string): number {
  return ctx.costs.slippagePips * ctx.instruments[symbol].pip;
}

export function commissionFor(ctx: EngineContext, symbol: string, lots: number): number {
  const inst = ctx.instruments[symbol];
  return (ctx.costs.commissionPerLot[symbol] ?? inst.defaultCommission) * lots;
}

export function bidAsk(state: EngineState, ctx: EngineContext, symbol: string) {
  const bid = state.prices[symbol];
  return { bid, ask: bid + spreadOf(ctx, symbol) };
}

/** P&L bruto (USD) de cerrar `lots` de la posición al precio `exit`. */
export function grossPnl(pos: Pick<Position, 'side' | 'entry' | 'symbol'>, ctx: EngineContext, exit: number, lots: number): number {
  const inst = ctx.instruments[pos.symbol];
  const diff = pos.side === 'buy' ? exit - pos.entry : pos.entry - exit;
  return diff * valuePerPriceUnit(inst, exit) * lots;
}

export function exitPriceNow(state: EngineState, ctx: EngineContext, pos: Position): number {
  const { bid, ask } = bidAsk(state, ctx, pos.symbol);
  return pos.side === 'buy' ? bid : ask;
}

export function floating(state: EngineState, ctx: EngineContext, pos: Position): number {
  if (state.prices[pos.symbol] === undefined) return 0;
  return grossPnl(pos, ctx, exitPriceNow(state, ctx, pos), pos.lots) - pos.commission;
}

export function equityOf(state: EngineState, ctx: EngineContext): number {
  let eq = state.balance;
  for (const p of state.positions) eq += floating(state, ctx, p);
  return eq;
}

export function riskUsd(pos: Pick<Position, 'symbol' | 'entry' | 'initialSl' | 'lots'>, ctx: EngineContext): number | undefined {
  if (pos.initialSl === undefined) return undefined;
  const inst = ctx.instruments[pos.symbol];
  return Math.abs(pos.entry - pos.initialSl) * valuePerPriceUnit(inst, pos.entry) * pos.lots;
}

function pushEvent(state: EngineState, kind: EngineEvent['kind'], text: string): EngineEvent[] {
  const ev: EngineEvent = { id: state.nextId, time: state.time, kind, text };
  const events = state.events.length > 60 ? state.events.slice(-40) : state.events.slice();
  events.push(ev);
  return events;
}

const sideLabel = (s: Side) => (s === 'buy' ? 'Compra' : 'Venta');

// ---------------------------------------------------------------------------
// Validación y apertura
// ---------------------------------------------------------------------------

export interface OrderRequest {
  symbol: string;
  side: Side;
  type: 'market' | 'limit' | 'stop';
  lots: number;
  price?: number;
  sl?: number;
  tp?: number;
  breakeven?: BreakevenRule;
  trailPips?: number;
  setup?: string;
}

export function validateStops(side: Side, entry: number, sl?: number, tp?: number): string | null {
  if (sl !== undefined && (side === 'buy' ? sl >= entry : sl <= entry))
    return side === 'buy' ? 'El SL de una compra debe estar por debajo de la entrada.' : 'El SL de una venta debe estar por encima de la entrada.';
  if (tp !== undefined && (side === 'buy' ? tp <= entry : tp >= entry))
    return side === 'buy' ? 'El TP de una compra debe estar por encima de la entrada.' : 'El TP de una venta debe estar por debajo de la entrada.';
  return null;
}

export function canTrade(state: EngineState): string | null {
  if (state.prop && state.prop.status !== 'active')
    return state.prop.status === 'failed' ? 'Desafío suspendido: no se permiten nuevas operaciones.' : 'Desafío superado: inicia una nueva fase para seguir operando.';
  return null;
}

export function placeOrder(state: EngineState, ctx: EngineContext, req: OrderRequest): { state: EngineState; error?: string } {
  const block = canTrade(state);
  if (block) return { state, error: block };
  const inst = ctx.instruments[req.symbol];
  if (!inst) return { state, error: 'Símbolo desconocido.' };
  if (state.prices[req.symbol] === undefined) return { state, error: 'Aún no hay precio para este símbolo.' };
  if (!(req.lots >= inst.minLot)) return { state, error: `El tamaño mínimo es ${inst.minLot}.` };
  const lots = Math.round(req.lots / inst.lotStep) * inst.lotStep;
  const { bid, ask } = bidAsk(state, ctx, req.symbol);

  if (req.type === 'market') {
    const fill = req.side === 'buy' ? ask + slipOf(ctx, req.symbol) : bid - slipOf(ctx, req.symbol);
    const err = validateStops(req.side, fill, req.sl, req.tp);
    if (err) return { state, error: err };
    return { state: openPosition(state, ctx, { ...req, lots }, fill, state.time, 'market') };
  }
  if (req.price === undefined || !Number.isFinite(req.price)) return { state, error: 'Indica el precio de la orden pendiente.' };
  const ref = req.side === 'buy' ? ask : bid;
  if (req.type === 'limit' && (req.side === 'buy' ? req.price >= ref : req.price <= ref))
    return { state, error: req.side === 'buy' ? 'Una compra limitada debe estar por debajo del precio actual.' : 'Una venta limitada debe estar por encima del precio actual.' };
  if (req.type === 'stop' && (req.side === 'buy' ? req.price <= ref : req.price >= ref))
    return { state, error: req.side === 'buy' ? 'Una compra stop debe estar por encima del precio actual.' : 'Una venta stop debe estar por debajo del precio actual.' };
  const err = validateStops(req.side, req.price, req.sl, req.tp);
  if (err) return { state, error: err };
  const order: Order = {
    id: `O${state.nextId}`,
    symbol: req.symbol,
    side: req.side,
    type: req.type,
    price: req.price,
    lots,
    sl: req.sl,
    tp: req.tp,
    createdAt: state.time,
    breakeven: req.breakeven,
    trailPips: req.trailPips,
    setup: req.setup,
  };
  const next = { ...state, orders: [...state.orders, order], nextId: state.nextId + 1 };
  next.events = pushEvent(next, 'info', `Orden ${req.type === 'limit' ? 'limitada' : 'stop'} de ${sideLabel(req.side).toLowerCase()} colocada en ${req.symbol}`);
  return { state: next };
}

function openPosition(
  state: EngineState, ctx: EngineContext, req: Omit<OrderRequest, 'type' | 'price'>, fill: number, time: number, orderType: Position['orderType'],
): EngineState {
  const pos: Position = {
    id: `P${state.nextId}`,
    symbol: req.symbol,
    side: req.side,
    lots: req.lots,
    entry: fill,
    entryTime: time,
    sl: req.sl,
    tp: req.tp,
    initialSl: req.sl,
    commission: commissionFor(ctx, req.symbol, req.lots),
    mae: 0,
    mfe: 0,
    breakeven: req.breakeven,
    trailPips: req.trailPips,
    orderType,
    setup: req.setup,
  };
  let prop = state.prop;
  if (prop && ctx.prop) {
    const dk = dayKey(time, ctx.prop.dayResetHourUtc);
    if (!prop.tradingDays.includes(dk)) prop = { ...prop, tradingDays: [...prop.tradingDays, dk] };
  }
  const next: EngineState = { ...state, positions: [...state.positions, pos], nextId: state.nextId + 1, prop };
  next.events = pushEvent(next, 'fill', `${sideLabel(req.side)} ${req.lots} ${req.symbol} @ ${fill.toFixed(ctx.instruments[req.symbol].digits)}`);
  return next;
}

// ---------------------------------------------------------------------------
// Cierre y modificación
// ---------------------------------------------------------------------------

function makeTrade(state: EngineState, ctx: EngineContext, pos: Position, exit: number, time: number, lots: number, reason: CloseReason, balanceAfter: number): Trade {
  const gross = grossPnl(pos, ctx, exit, lots);
  const commission = pos.commission * (lots / pos.lots);
  const pnl = gross - commission;
  const risk = riskUsd({ ...pos, lots }, ctx);
  return {
    id: `${ctx.sessionId}-${time}-${state.nextId}`,
    sessionId: ctx.sessionId,
    symbol: pos.symbol,
    side: pos.side,
    lots,
    entry: pos.entry,
    exit,
    entryTime: pos.entryTime,
    exitTime: time,
    initialSl: pos.initialSl,
    tp: pos.tp,
    gross,
    commission,
    pnl,
    risk,
    r: risk && risk > 0 ? pnl / risk : undefined,
    mae: pos.mae,
    mfe: pos.mfe,
    reason,
    orderType: pos.orderType,
    balanceAfter,
    setup: pos.setup,
    recordedAt: Date.now(),
  };
}

const reasonLabel: Record<CloseReason, string> = {
  sl: 'Stop loss', tp: 'Take profit', be: 'Breakeven', trail: 'Trailing stop', manual: 'Cierre manual', prop: 'Regla del desafío', end: 'Fin de datos',
};

export function closePositionAt(
  state: EngineState, ctx: EngineContext, id: string, exit: number, time: number, reason: CloseReason, lots?: number,
): EngineState {
  const pos = state.positions.find((p) => p.id === id);
  if (!pos) return state;
  const inst = ctx.instruments[pos.symbol];
  const closeLots = lots !== undefined ? Math.min(pos.lots, Math.round(lots / inst.lotStep) * inst.lotStep) : pos.lots;
  if (closeLots <= 0) return state;
  const gross = grossPnl(pos, ctx, exit, closeLots);
  const commission = pos.commission * (closeLots / pos.lots);
  const balance = state.balance + gross - commission;
  const trade = makeTrade(state, ctx, pos, exit, time, closeLots, reason, balance);
  const remaining = +(pos.lots - closeLots).toFixed(6);
  const positions =
    remaining >= inst.minLot - 1e-9
      ? state.positions.map((p) => (p.id === id ? { ...p, lots: remaining, commission: p.commission - commission } : p))
      : state.positions.filter((p) => p.id !== id);
  const next: EngineState = { ...state, balance, positions, trades: [...state.trades, trade], nextId: state.nextId + 1 };
  next.events = pushEvent(next, 'close', `${reasonLabel[reason]}: ${pos.symbol} ${trade.pnl >= 0 ? '+' : ''}${trade.pnl.toFixed(2)} USD`);
  return next;
}

export function closePosition(state: EngineState, ctx: EngineContext, id: string, lots?: number, reason: CloseReason = 'manual'): EngineState {
  const pos = state.positions.find((p) => p.id === id);
  if (!pos) return state;
  const exit = exitPriceNow(state, ctx, pos);
  const slip = slipOf(ctx, pos.symbol);
  return closePositionAt(state, ctx, id, pos.side === 'buy' ? exit - slip : exit + slip, state.time, reason, lots);
}

export function closeAll(state: EngineState, ctx: EngineContext, reason: CloseReason = 'manual', symbol?: string): EngineState {
  let s = state;
  for (const p of state.positions) if (!symbol || p.symbol === symbol) s = closePosition(s, ctx, p.id, undefined, reason);
  return s;
}

export function cancelOrder(state: EngineState, id: string): EngineState {
  return { ...state, orders: state.orders.filter((o) => o.id !== id) };
}

export function cancelAllOrders(state: EngineState): EngineState {
  return { ...state, orders: [] };
}

export function modifyPosition(state: EngineState, ctx: EngineContext, id: string, patch: { sl?: number | null; tp?: number | null }): { state: EngineState; error?: string } {
  const pos = state.positions.find((p) => p.id === id);
  if (!pos) return { state };
  const sl = patch.sl === null ? undefined : patch.sl ?? pos.sl;
  const tp = patch.tp === null ? undefined : patch.tp ?? pos.tp;
  const cur = exitPriceNow(state, ctx, pos);
  // Un SL ya puede estar en beneficio (por encima de la entrada en compras), pero no al otro lado del precio actual.
  if (sl !== undefined && (pos.side === 'buy' ? sl >= cur : sl <= cur)) return { state, error: 'El SL quedaría al otro lado del precio actual.' };
  if (tp !== undefined && (pos.side === 'buy' ? tp <= cur : tp >= cur)) return { state, error: 'El TP quedaría al otro lado del precio actual.' };
  const positions = state.positions.map((p) =>
    p.id === id ? { ...p, sl, tp, initialSl: p.initialSl ?? sl } : p,
  );
  return { state: { ...state, positions } };
}

export function modifyOrder(state: EngineState, id: string, patch: Partial<Pick<Order, 'price' | 'sl' | 'tp'>>): { state: EngineState; error?: string } {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return { state };
  const next = { ...o, ...patch };
  const err = validateStops(next.side, next.price, next.sl, next.tp);
  if (err) return { state, error: err };
  return { state: { ...state, orders: state.orders.map((x) => (x.id === id ? next : x)) } };
}

/** Mueve el SL al precio de entrada (+ offset) si el precio lo permite. */
export function breakevenNow(state: EngineState, ctx: EngineContext, id: string, offsetPips = 0): { state: EngineState; error?: string } {
  const pos = state.positions.find((p) => p.id === id);
  if (!pos) return { state };
  const pip = ctx.instruments[pos.symbol].pip;
  const target = pos.side === 'buy' ? pos.entry + offsetPips * pip : pos.entry - offsetPips * pip;
  const r = modifyPosition(state, ctx, id, { sl: target });
  if (r.error) return { state, error: 'El precio aún no permite mover el SL a breakeven.' };
  return { state: { ...r.state, positions: r.state.positions.map((p) => (p.id === id ? { ...p, beApplied: true } : p)) } };
}

// ---------------------------------------------------------------------------
// Procesamiento de cada vela
// ---------------------------------------------------------------------------

function checkExit(
  pos: Position, bar: Candle, spread: number, slip: number, refOpenBid: number, intrabar: 'conservative' | 'path',
): { price: number; reason: CloseReason } | null {
  const isBuy = pos.side === 'buy';
  // Para compras se mira el BID, para ventas el ASK.
  const hi = isBuy ? bar.high : bar.high + spread;
  const lo = isBuy ? bar.low : bar.low + spread;
  const open = isBuy ? refOpenBid : refOpenBid + spread;
  const slHit = pos.sl !== undefined && (isBuy ? lo <= pos.sl : hi >= pos.sl);
  const tpHit = pos.tp !== undefined && (isBuy ? hi >= pos.tp : lo <= pos.tp);
  if (!slHit && !tpHit) return null;
  let useSl = slHit;
  if (slHit && tpHit) {
    if (intrabar === 'conservative') useSl = true;
    else {
      const bullish = bar.close >= bar.open; // alcista: O→L→H→C ; bajista: O→H→L→C
      useSl = isBuy ? bullish : !bullish;
    }
  }
  if (useSl) {
    const sl = pos.sl!;
    const gap = isBuy ? open < sl : open > sl;
    const price = isBuy ? (gap ? open : sl) - slip : (gap ? open : sl) + slip;
    const isBe = pos.beApplied && Math.abs(sl - pos.entry) < Math.abs((pos.initialSl ?? sl) - pos.entry) * 0.5;
    const trailed = pos.trailPips && pos.initialSl !== undefined && sl !== pos.initialSl;
    return { price, reason: isBe ? 'be' : trailed ? 'trail' : 'sl' };
  }
  const tp = pos.tp!;
  const gap = isBuy ? open > tp : open < tp;
  return { price: gap ? open : tp, reason: 'tp' };
}

/** Procesa una vela nueva (BID) de un símbolo: órdenes pendientes, SL/TP, breakeven y trailing. */
export function processBar(state: EngineState, ctx: EngineContext, symbol: string, bar: Candle): EngineState {
  const spread = spreadOf(ctx, symbol);
  const slip = slipOf(ctx, symbol);
  const pip = ctx.instruments[symbol].pip;
  let s: EngineState = { ...state, time: Math.max(state.time, bar.time), prices: { ...state.prices, [symbol]: bar.close } };
  const filledNow = new Map<string, number>();

  // 1) Órdenes pendientes
  if (s.orders.some((o) => o.symbol === symbol) && canTrade(s) === null) {
    for (const o of s.orders) {
      if (o.symbol !== symbol) continue;
      let fill: number | null = null;
      if (o.side === 'buy') {
        if (o.type === 'limit' && bar.low + spread <= o.price) fill = Math.min(o.price, bar.open + spread);
        if (o.type === 'stop' && bar.high + spread >= o.price) fill = Math.max(o.price, bar.open + spread) + slip;
      } else {
        if (o.type === 'limit' && bar.high >= o.price) fill = Math.max(o.price, bar.open);
        if (o.type === 'stop' && bar.low <= o.price) fill = Math.min(o.price, bar.open) - slip;
      }
      if (fill !== null) {
        s = { ...s, orders: s.orders.filter((x) => x.id !== o.id) };
        const before = s.nextId;
        s = openPosition(s, ctx, o, fill, bar.time, o.type);
        // Guardamos el BID equivalente al momento del fill (punto de partida dentro de la vela).
        filledNow.set(`P${before}`, o.side === 'buy' ? fill - spread : fill);
      }
    }
  }

  // 2) Posiciones abiertas
  for (const pos0 of s.positions) {
    if (pos0.symbol !== symbol) continue;
    const refOpenBid = filledNow.get(pos0.id) ?? bar.open;
    const exit = checkExit(pos0, bar, spread, slip, refOpenBid, ctx.costs.intrabar);
    if (exit) {
      s = closePositionAt(s, ctx, pos0.id, exit.price, bar.time, exit.reason);
      continue;
    }
    const isBuy = pos0.side === 'buy';
    const pos: Position = { ...pos0 };
    const favorable = isBuy ? bar.high - pos.entry : pos.entry - (bar.low + spread);
    const adverse = isBuy ? pos.entry - bar.low : bar.high + spread - pos.entry;
    pos.mfe = Math.max(pos.mfe, favorable);
    pos.mae = Math.max(pos.mae, adverse);
    let note: string | null = null;
    // Breakeven automático
    if (pos.breakeven?.enabled && !pos.beApplied) {
      const dist = pos.breakeven.mode === 'R'
        ? pos.initialSl !== undefined ? pos.breakeven.trigger * Math.abs(pos.entry - pos.initialSl) : Infinity
        : pos.breakeven.trigger * pip;
      if (pos.mfe >= dist) {
        const target = isBuy ? pos.entry + pos.breakeven.offsetPips * pip : pos.entry - pos.breakeven.offsetPips * pip;
        const cur = isBuy ? bar.close : bar.close + spread;
        if ((isBuy ? target < cur : target > cur) && (pos.sl === undefined || (isBuy ? target > pos.sl : target < pos.sl))) {
          pos.sl = target;
          pos.beApplied = true;
          note = `SL movido a breakeven en ${pos.symbol}`;
        }
      }
    }
    // Trailing stop
    if (pos.trailPips && pos.trailPips > 0) {
      const cand = isBuy ? bar.high - pos.trailPips * pip : bar.low + spread + pos.trailPips * pip;
      const cur = isBuy ? bar.close : bar.close + spread;
      if ((isBuy ? cand < cur : cand > cur) && (pos.sl === undefined || (isBuy ? cand > pos.sl : cand < pos.sl))) pos.sl = cand;
    }
    s = { ...s, positions: s.positions.map((p) => (p.id === pos.id ? pos : p)) };
    if (note) s = { ...s, events: pushEvent(s, 'be', note) };
  }
  return s;
}

/**
 * Cierra el paso de tiempo: actualiza drawdown y evalúa las reglas del desafío de fondeo
 * usando la peor equity posible dentro de las velas del paso.
 */
export function finalizeStep(state: EngineState, ctx: EngineContext, time: number, bars: Record<string, Candle>): EngineState {
  let s = state;
  const equity = equityOf(s, ctx);
  // Peor equity intravela (compras en el mínimo, ventas en el máximo + spread).
  let worst = s.balance;
  for (const p of s.positions) {
    const b = bars[p.symbol];
    if (!b) { worst += floating(s, ctx, p); continue; }
    const px = p.side === 'buy' ? b.low : b.high + spreadOf(ctx, p.symbol);
    worst += grossPnl(p, ctx, px, p.lots) - p.commission;
  }
  worst = Math.min(worst, equity);
  const peak = Math.max(s.peakEquity, equity);
  const dd = peak - worst;
  s = {
    ...s,
    time: Math.max(s.time, time),
    peakEquity: peak,
    maxDrawdown: Math.max(s.maxDrawdown, dd),
    maxDrawdownPct: Math.max(s.maxDrawdownPct, peak > 0 ? dd / peak : 0),
    minEquity: Math.min(s.minEquity, worst),
  };

  const rules = ctx.prop;
  if (!rules?.enabled || !s.prop || s.prop.status !== 'active') return s;
  let prop = { ...s.prop };
  const dk = dayKey(time, rules.dayResetHourUtc);
  if (dk !== prop.dayKey) {
    prop.dayKey = dk;
    prop.dayStartBalance = s.balance;
    prop.dayMinEquity = equity;
  }
  prop.dayMinEquity = Math.min(prop.dayMinEquity, worst);
  prop.highWater = Math.max(prop.highWater, equity);
  const dailyFloor = prop.dayStartBalance - (rules.maxDailyLossPct / 100) * rules.accountSize;
  const totalFloor =
    rules.totalLossMode === 'static'
      ? rules.accountSize * (1 - rules.maxTotalLossPct / 100)
      : Math.min(prop.highWater - (rules.maxTotalLossPct / 100) * rules.accountSize, rules.accountSize);
  let fail: string | null = null;
  if (worst <= dailyFloor) fail = `Se superó la pérdida diaria máxima (${rules.maxDailyLossPct}%).`;
  else if (worst <= totalFloor) fail = `Se superó la pérdida máxima total (${rules.maxTotalLossPct}%${rules.totalLossMode === 'trailing' ? ', dinámica' : ''}).`;
  if (fail) {
    s = { ...s, prop };
    // Liquidación al nivel límite (aproximación: precio de cierre de la vela).
    s = closeAll(s, ctx, 'prop');
    s = { ...s, orders: [] };
    prop = { ...s.prop!, status: 'failed', reason: fail, endedAt: time };
    s = { ...s, prop, events: pushEvent(s, 'prop', `Desafío suspendido: ${fail}`) };
    return s;
  }
  const target = rules.accountSize * (1 + rules.profitTargetPct / 100);
  if (s.balance >= target && s.positions.length === 0 && prop.tradingDays.length >= rules.minTradingDays) {
    prop = { ...prop, status: 'passed', reason: '¡Objetivo de beneficio alcanzado cumpliendo todas las reglas!', endedAt: time };
    s = { ...s, prop, events: pushEvent({ ...s, prop }, 'prop', '¡Desafío superado!') };
    return s;
  }
  return { ...s, prop };
}

export function propLevels(state: EngineState, rules: PropRules) {
  const p = state.prop;
  if (!p) return null;
  const dailyFloor = p.dayStartBalance - (rules.maxDailyLossPct / 100) * rules.accountSize;
  const totalFloor =
    rules.totalLossMode === 'static'
      ? rules.accountSize * (1 - rules.maxTotalLossPct / 100)
      : Math.min(p.highWater - (rules.maxTotalLossPct / 100) * rules.accountSize, rules.accountSize);
  const target = rules.accountSize * (1 + rules.profitTargetPct / 100);
  return { dailyFloor, totalFloor, target };
}
