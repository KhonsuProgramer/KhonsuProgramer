/**
 * Estado de la sesión de replay activa: datos, reloj, motor y controles de reproducción.
 */
import { create } from 'zustand';
import type { Candle, EngineContext, EngineState, Side } from '../core/types';
import {
  aggregate, generateSynthetic, lastIndexAtOrBefore, lastIndexLE, partialBar, type Aggregated,
} from '../core/data';
import * as E from '../core/engine';
import { loadCandles } from './db';
import { useApp, type SessionMeta } from './app';
import { PLANS } from '../core/plans';
import { makeResult, battleId, type BattleResult } from '../core/battle';
import { computeStats } from '../core/stats';

export interface Ticket {
  symbol: string;
  side: Side;
  type: 'market' | 'limit' | 'stop';
  entry?: number;
  /** Órdenes pendientes: SL/TP en precio absoluto. */
  sl?: number;
  tp?: number;
  /** Órdenes a mercado: SL/TP como distancia (precio) al precio actual, para que sigan al mercado. */
  slDist?: number;
  tpDist?: number;
  /** Selección de precio haciendo clic en el gráfico. */
  pick: null | 'entry' | 'sl' | 'tp';
  visible: boolean;
}

interface Snapshot {
  engine: EngineState;
  clock: number;
  ptr: Record<string, number>;
  steps: number;
}

export const SPEEDS = [1, 2, 4, 8, 15, 30, 60];
export const SCALPER_SPEEDS = [1, 2, 4, 8, 15, 30, 60, 120, 240];
const MAX_HISTORY = 50_000;

interface ReplayStore {
  sessionId: string | null;
  loading: boolean;
  error: string | null;
  data: Record<string, Candle[]>;
  ctx: EngineContext | null;
  engine: EngineState | null;
  clock: number;
  ptr: Record<string, number>;
  steps: number;
  canBack: boolean;
  ended: boolean;
  playing: boolean;
  speed: number;
  scalper: boolean;
  activePane: number;
  ticket: Ticket | null;
  /** El ticket de órdenes está a la vista (sus niveles se dibujan en el gráfico). */
  ticketActive: boolean;
  toast: { id: number; text: string; kind: 'error' | 'info' | 'good' } | null;
  battleResult: BattleResult | null;
  version: number;

  open: (id: string) => Promise<void>;
  close: () => void;
  step: (n?: number) => void;
  back: (n?: number) => void;
  jumpTo: (time: number) => void;
  nextSessionOpen: () => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  setSpeed: (s: number) => void;
  setScalper: (on: boolean) => void;
  setActivePane: (i: number) => void;
  setTicket: (t: Partial<Ticket> | null) => void;
  /** Fija entrada/SL/TP del ticket a partir de un precio (clic o arrastre en el gráfico, o campo de precio). */
  setTicketPrice: (field: 'entry' | 'sl' | 'tp', price: number | undefined) => void;
  notify: (text: string, kind?: 'error' | 'info' | 'good') => void;

  placeOrder: (req: E.OrderRequest) => boolean;
  closePosition: (id: string, lots?: number) => void;
  closeAll: (symbol?: string) => void;
  cancelOrder: (id: string) => void;
  cancelAll: () => void;
  modifyPosition: (id: string, patch: { sl?: number | null; tp?: number | null }) => void;
  modifyOrder: (id: string, patch: { price?: number; sl?: number; tp?: number }) => void;
  breakeven: (id?: string) => void;
  save: () => void;
  finishBattle: () => void;
  dismissBattleResult: () => void;
}

let timer: ReturnType<typeof setInterval> | null = null;
let history: Snapshot[] = [];
let aggCache = new Map<string, Aggregated>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastId = 0;

function meta(): SessionMeta | undefined {
  const id = useReplay.getState().sessionId;
  return useApp.getState().sessions.find((s) => s.id === id);
}

async function loadData(m: SessionMeta): Promise<Record<string, Candle[]>> {
  const out: Record<string, Candle[]> = {};
  for (const sym of m.symbols) {
    if (m.source.type === 'synthetic') {
      out[sym] = generateSynthetic({ inst: m.instruments[sym], seed: m.source.seed, start: m.source.start, end: m.source.end, tfSec: m.baseTf });
    } else {
      out[sym] = await loadCandles(m.source.datasets[sym]);
    }
  }
  return out;
}

function ptrsAt(data: Record<string, Candle[]>, clock: number): Record<string, number> {
  const p: Record<string, number> = {};
  for (const [sym, arr] of Object.entries(data)) p[sym] = lastIndexAtOrBefore(arr, clock);
  return p;
}

function initialPrices(engine: EngineState, data: Record<string, Candle[]>, ptr: Record<string, number>): EngineState {
  const prices = { ...engine.prices };
  for (const [sym, i] of Object.entries(ptr)) if (i >= 0) prices[sym] = data[sym][i].close;
  return { ...engine, prices };
}

/** Velas visibles de un símbolo en una temporalidad, incluida la vela en formación. */
export function visibleBars(symbol: string, tfSec: number, limit = 4000): Candle[] {
  const st = useReplay.getState();
  const base = st.data[symbol];
  const i = st.ptr[symbol];
  const m = meta();
  if (!base || i === undefined || i < 0 || !m) return [];
  const key = `${symbol}|${tfSec}`;
  let agg = aggCache.get(key);
  if (!agg) {
    agg = aggregate(base, tfSec, m.baseTf);
    aggCache.set(key, agg);
  }
  const k = lastIndexLE(agg.startIdx, i);
  if (k < 0) return [];
  const from = Math.max(0, k - limit);
  const bars = agg.bars.slice(from, k);
  const last = tfSec <= m.baseTf ? agg.bars[k] : partialBar(base, agg.startIdx[k], i, agg.bars[k].time);
  bars.push(last);
  return bars;
}

function applyEngine(next: EngineState, extra: Partial<ReplayStore> = {}) {
  const st = useReplay.getState();
  const prev = st.engine;
  useReplay.setState({ engine: next, version: st.version + 1, ...extra });
  if (st.sessionId && prev && prev.trades !== next.trades) useApp.getState().syncSessionTrades(st.sessionId, next.trades);
  scheduleSave();
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    useReplay.getState().save();
  }, 2500);
}

function stepOnce(): boolean {
  const st = useReplay.getState();
  if (!st.engine || !st.ctx) return false;
  let nextT = Infinity;
  for (const [sym, arr] of Object.entries(st.data)) {
    const j = st.ptr[sym] + 1;
    if (j < arr.length && arr[j].time < nextT) nextT = arr[j].time;
  }
  if (!Number.isFinite(nextT)) return false;
  history.push({ engine: st.engine, clock: st.clock, ptr: st.ptr, steps: st.steps });
  if (history.length > MAX_HISTORY) history = history.slice(-Math.floor(MAX_HISTORY * 0.8));
  let engine = st.engine;
  const ptr = { ...st.ptr };
  const bars: Record<string, Candle> = {};
  for (const [sym, arr] of Object.entries(st.data)) {
    const j = ptr[sym] + 1;
    if (j < arr.length && arr[j].time === nextT) {
      ptr[sym] = j;
      bars[sym] = arr[j];
      engine = E.processBar(engine, st.ctx, sym, arr[j]);
    }
  }
  engine = E.finalizeStep(engine, st.ctx, nextT, bars);
  useReplay.setState({ clock: nextT, ptr, steps: st.steps + 1 });
  return applyEngineQuiet(engine);
}

/** Aplica el estado sin forzar el re-render inmediato (se agrupa en `step`). */
function applyEngineQuiet(engine: EngineState): boolean {
  const st = useReplay.getState();
  const prev = st.engine!;
  useReplay.setState({ engine });
  if (prev.trades !== engine.trades && st.sessionId) useApp.getState().syncSessionTrades(st.sessionId, engine.trades);
  // Pausa automática al ejecutarse una orden (modo scalper) o al terminar el desafío.
  const filled = engine.events.length && engine.events[engine.events.length - 1] !== prev.events[prev.events.length - 1];
  if (filled) {
    const last = engine.events[engine.events.length - 1];
    if (last.kind === 'prop') return false;
    if (st.scalper && useApp.getState().settings.scalper.autoPauseOnFill && last.kind === 'fill') return false;
  }
  return true;
}

export const useReplay = create<ReplayStore>()((set, get) => ({
  sessionId: null,
  loading: false,
  error: null,
  data: {},
  ctx: null,
  engine: null,
  clock: 0,
  ptr: {},
  steps: 0,
  canBack: false,
  ended: false,
  playing: false,
  speed: 4,
  scalper: false,
  activePane: 0,
  ticket: null,
  ticketActive: false,
  toast: null,
  battleResult: null,
  version: 0,

  open: async (id) => {
    get().pause();
    if (get().sessionId && get().sessionId !== id) get().save();
    const m = useApp.getState().sessions.find((s) => s.id === id);
    if (!m) return;
    set({ loading: true, error: null, sessionId: id });
    try {
      const data = await loadData(m);
      history = [];
      aggCache = new Map();
      const ctx: EngineContext = { sessionId: m.id, instruments: m.instruments, costs: m.costs, prop: m.prop };
      const clock = m.saved?.clock ?? m.startTime;
      const ptr = ptrsAt(data, clock);
      let engine = m.saved?.engine ?? E.createEngine(m.startBalance, clock, m.prop);
      engine = initialPrices(engine, data, ptr);
      set({
        loading: false, data, ctx, engine, clock, ptr, steps: m.saved?.steps ?? 0, canBack: false, ended: false,
        activePane: 0, ticket: null, battleResult: null, version: get().version + 1,
      });
      useApp.getState().setActiveSession(id);
    } catch (e) {
      set({ loading: false, error: (e as Error).message, sessionId: null });
    }
  },

  close: () => {
    get().pause();
    get().save();
    history = [];
    aggCache = new Map();
    set({ sessionId: null, data: {}, ctx: null, engine: null, ptr: {}, ticket: null, version: get().version + 1 });
  },

  step: (n = 1) => {
    const m = meta();
    let ok = true;
    let k = 0;
    for (; k < n; k++) {
      if (m?.battle && get().steps >= m.battle.steps) { ok = false; break; }
      const before = get().steps;
      const cont = stepOnce();
      if (get().steps === before) { ok = false; break; } // no hay más datos
      if (!cont) { k++; get().pause(); break; }
    }
    const ended = !ok;
    set({ version: get().version + 1, canBack: history.length > 0, ended });
    if (ended) {
      get().pause();
      if (m?.battle && !get().battleResult) get().finishBattle();
      else if (!m?.battle) get().notify('Fin de los datos de la sesión.', 'info');
    }
    scheduleSave();
  },

  back: (n = 1) => {
    if (!history.length) return;
    const m = meta();
    if (m?.battle) {
      get().notify('En las batallas no se puede rebobinar.', 'error');
      return;
    }
    let snap: Snapshot | undefined;
    for (let k = 0; k < n && history.length; k++) snap = history.pop();
    if (!snap) return;
    set({ clock: snap.clock, ptr: snap.ptr, steps: snap.steps, ended: false, canBack: history.length > 0 });
    applyEngine(snap.engine);
  },

  jumpTo: (time) => {
    const st = get();
    if (time > st.clock) {
      // Avanza procesando cada vela (las órdenes se ejecutan por el camino).
      let guard = 0;
      while (get().clock < time && guard++ < 500_000) {
        const before = get().steps;
        const cont = stepOnce();
        if (get().steps === before || !cont) break;
        const m = meta();
        if (m?.battle && get().steps >= m.battle.steps) break;
      }
      set({ version: get().version + 1, canBack: history.length > 0 });
      scheduleSave();
    } else if (time < st.clock) {
      if (meta()?.battle) return get().notify('En las batallas no se puede rebobinar.', 'error');
      let snap: Snapshot | undefined;
      while (history.length && history[history.length - 1].clock >= time) snap = history.pop();
      if (!snap) return get().notify('Sólo puedes rebobinar dentro de lo reproducido en esta sesión.', 'info');
      set({ clock: snap.clock, ptr: snap.ptr, steps: snap.steps, ended: false, canBack: history.length > 0 });
      applyEngine(snap.engine);
    }
  },

  nextSessionOpen: () => {
    // Siguiente apertura de Londres (07:00 UTC) o Nueva York (13:30 UTC).
    const t = get().clock;
    const day = Math.floor(t / 86400) * 86400;
    const cands = [0, 1, 2, 3].flatMap((d) => [day + d * 86400 + 7 * 3600, day + d * 86400 + 13.5 * 3600]).filter((x) => x > t);
    get().jumpTo(Math.min(...cands));
  },

  play: () => {
    if (get().playing || !get().engine) return;
    set({ playing: true });
    const tick = () => {
      const sp = get().speed;
      const interval = Math.max(33, 1000 / sp);
      const n = Math.max(1, Math.round((sp * interval) / 1000));
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (!get().playing) return;
        get().step(n);
      }, interval);
    };
    tick();
  },
  pause: () => {
    if (timer) clearInterval(timer);
    timer = null;
    if (get().playing) set({ playing: false });
  },
  toggle: () => (get().playing ? get().pause() : get().play()),
  setSpeed: (s) => {
    set({ speed: s });
    if (get().playing) {
      get().pause();
      get().play();
    }
  },
  setScalper: (on) => {
    set({ scalper: on });
    if (!on && get().speed > 60) get().setSpeed(60);
  },
  setActivePane: (i) => set({ activePane: i }),
  setTicket: (t) => set({ ticket: t === null ? null : ({ ...(get().ticket ?? { side: 'buy', type: 'market', pick: null, visible: true, symbol: '' }), ...t } as Ticket) }),
  setTicketPrice: (field, price) => {
    const st = get();
    const t = st.ticket;
    if (!t || !st.engine || !st.ctx) return;
    if (field === 'entry' || t.type !== 'market') return st.setTicket({ [field]: price, pick: null });
    const lv = resolveTicket(t, st.engine, st.ctx);
    const dir = t.side === 'buy' ? 1 : -1;
    const dist = price === undefined ? undefined : field === 'sl' ? dir * (lv.entry! - price) : dir * (price - lv.entry!);
    st.setTicket({ [field === 'sl' ? 'slDist' : 'tpDist']: dist, pick: null });
  },
  notify: (text, kind = 'info') => set({ toast: { id: ++toastId, text, kind } }),

  placeOrder: (req) => {
    const st = get();
    if (!st.engine || !st.ctx) return false;
    const plan = PLANS[useApp.getState().settings.plan];
    if (st.engine.trades.length >= plan.maxTradesPerSession) {
      get().notify(`El plan ${plan.label} permite ${plan.maxTradesPerSession} operaciones por sesión.`, 'error');
      return false;
    }
    const r = E.placeOrder(st.engine, st.ctx, req);
    if (r.error) {
      get().notify(r.error, 'error');
      return false;
    }
    applyEngine(r.state);
    return true;
  },
  closePosition: (id, lots) => {
    const st = get();
    if (st.engine && st.ctx) applyEngine(E.closePosition(st.engine, st.ctx, id, lots));
  },
  closeAll: (symbol) => {
    const st = get();
    if (st.engine && st.ctx) applyEngine(E.closeAll(st.engine, st.ctx, 'manual', symbol));
  },
  cancelOrder: (id) => {
    const st = get();
    if (st.engine) applyEngine(E.cancelOrder(st.engine, id));
  },
  cancelAll: () => {
    const st = get();
    if (st.engine) applyEngine(E.cancelAllOrders(st.engine));
  },
  modifyPosition: (id, patch) => {
    const st = get();
    if (!st.engine || !st.ctx) return;
    const r = E.modifyPosition(st.engine, st.ctx, id, patch);
    if (r.error) get().notify(r.error, 'error');
    applyEngine(r.state);
  },
  modifyOrder: (id, patch) => {
    const st = get();
    if (!st.engine) return;
    const r = E.modifyOrder(st.engine, id, patch);
    if (r.error) get().notify(r.error, 'error');
    applyEngine(r.state);
  },
  breakeven: (id) => {
    const st = get();
    if (!st.engine || !st.ctx) return;
    let s = st.engine;
    let err: string | undefined;
    for (const p of st.engine.positions) {
      if (id && p.id !== id) continue;
      const off = p.breakeven?.offsetPips ?? 0;
      const r = E.breakevenNow(s, st.ctx, p.id, off);
      if (r.error) err = r.error;
      s = r.state;
    }
    if (err) get().notify(err, 'error');
    applyEngine(s);
  },
  save: () => {
    const st = get();
    if (!st.sessionId || !st.engine) return;
    useApp.getState().updateSession(st.sessionId, { saved: { engine: st.engine, clock: st.clock, steps: st.steps }, finished: st.ended });
  },
  finishBattle: () => {
    const st = get();
    const m = meta();
    if (!m?.battle || !st.engine || !st.ctx) return;
    let engine = E.closeAll(st.engine, st.ctx, 'end');
    engine = { ...engine, orders: [] };
    applyEngine(engine);
    const stats = computeStats(engine.trades, m.battle.balance);
    const ddPct = engine.maxDrawdownPct;
    const res = makeResult({
      battleId: battleId(m.battle),
      player: useApp.getState().settings.playerName || 'Trader',
      returnPct: (engine.balance - m.battle.balance) / m.battle.balance,
      maxDDPct: ddPct,
      trades: engine.trades.length,
      winRate: stats.winRate,
      disqualified: ddPct * 100 > m.battle.maxDDPct,
      finishedAt: Date.now(),
    });
    useApp.getState().addBattleResult(res);
    set({ battleResult: res, ended: true });
    get().pause();
    get().save();
  },
  dismissBattleResult: () => set({ battleResult: null }),
}));

/** Estado derivado útil para la interfaz. */
export function useEquity(): number {
  const engine = useReplay((s) => s.engine);
  const ctx = useReplay((s) => s.ctx);
  return engine && ctx ? E.equityOf(engine, ctx) : 0;
}

/** Precios absolutos (entrada, SL, TP) del ticket según el precio actual. */
export function resolveTicket(t: Ticket, engine: EngineState, ctx: EngineContext): { entry?: number; sl?: number; tp?: number } {
  const bid = engine.prices[t.symbol];
  if (bid === undefined) return {};
  const ask = bid + E.spreadOf(ctx, t.symbol);
  if (t.type !== 'market') return { entry: t.entry, sl: t.sl, tp: t.tp };
  const entry = t.side === 'buy' ? ask : bid;
  const dir = t.side === 'buy' ? 1 : -1;
  const dg = ctx.instruments[t.symbol].digits;
  const r = (v: number) => Number(v.toFixed(dg));
  return {
    entry,
    sl: t.slDist !== undefined ? r(entry - dir * t.slDist) : undefined,
    tp: t.tpDist !== undefined ? r(entry + dir * t.tpDist) : undefined,
  };
}
