import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { BreakevenRule, CostSettings, EngineState, Instrument, PropRules, Trade } from '../core/types';
import type { PlanId } from '../core/plans';
import { PLANS } from '../core/plans';
import type { UserScript } from '../core/script';
import type { BattleConfig, BattleResult } from '../core/battle';
import type { MentorConversation } from '../core/ai';
import { deleteCandles, deleteShot } from './db';

export interface PaneScript {
  id: string;
  inputs: Record<string, number | string | boolean>;
}

export interface PaneConfig {
  symbol: string;
  tf: number;
  scripts: PaneScript[];
  showVolume: boolean;
  showLevels: boolean;
}

export interface TicketDefaults {
  riskMode: 'percent' | 'money' | 'lots';
  riskValue: number;
  slPips: number;
  tpPips: number;
  breakeven: BreakevenRule;
  trailPips: number;
}

export interface SessionMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  symbols: string[];
  instruments: Record<string, Instrument>;
  baseTf: number;
  source:
    | { type: 'synthetic'; seed: number; start: number; end: number }
    | { type: 'dataset'; datasets: Record<string, string> };
  startTime: number;
  startBalance: number;
  costs: CostSettings;
  prop?: PropRules;
  defaults: TicketDefaults;
  layout: string;
  panes: PaneConfig[];
  battle?: BattleConfig;
  saved?: { engine: EngineState; clock: number; steps: number };
  finished?: boolean;
}

export interface DatasetMeta {
  id: string;
  symbol: string;
  name: string;
  tfSec: number;
  count: number;
  from: number;
  to: number;
  format: string;
  instrument: Instrument;
  createdAt: number;
}

export interface ScalperPreset {
  riskMode: 'lots' | 'percent';
  value: number;
  slPips: number;
  tpPips: number;
  autoPauseOnFill: boolean;
}

export interface Settings {
  plan: PlanId;
  apiKey: string;
  playerName: string;
  scalper: ScalperPreset;
  confirmClose: boolean;
  defaultBalance: number;
}

interface AppStore {
  settings: Settings;
  sessions: SessionMeta[];
  journal: Trade[];
  scripts: UserScript[];
  datasets: DatasetMeta[];
  battles: BattleConfig[];
  battleResults: BattleResult[];
  mentor: MentorConversation;
  activeSessionId: string | null;

  setSettings: (p: Partial<Settings>) => void;
  addSession: (s: SessionMeta) => void;
  updateSession: (id: string, p: Partial<SessionMeta>) => void;
  deleteSession: (id: string) => void;
  setActiveSession: (id: string | null) => void;
  syncSessionTrades: (sessionId: string, trades: Trade[]) => void;
  updateTrade: (id: string, p: Partial<Trade>) => void;
  deleteTrade: (id: string) => void;
  purgeRetention: () => number;
  saveScript: (s: UserScript) => void;
  deleteScript: (id: string) => void;
  addDataset: (d: DatasetMeta) => void;
  deleteDataset: (id: string) => void;
  addBattle: (b: BattleConfig) => void;
  deleteBattle: (seed: number) => void;
  addBattleResult: (r: BattleResult) => void;
  setMentor: (m: MentorConversation) => void;
  importBackup: (data: Partial<Pick<AppStore, 'sessions' | 'journal' | 'scripts' | 'battles' | 'battleResults'>>) => void;
}

const JOURNAL_FIELDS: (keyof Trade)[] = ['notes', 'tags', 'emotion', 'rating', 'hasShot', 'setup'];

export const useApp = create<AppStore>()(
  persist(
    (set, get) => ({
      settings: {
        plan: 'pro',
        apiKey: '',
        playerName: 'Trader',
        scalper: { riskMode: 'lots', value: 1, slPips: 5, tpPips: 10, autoPauseOnFill: false },
        confirmClose: false,
        defaultBalance: 100_000,
      },
      sessions: [],
      journal: [],
      scripts: [],
      datasets: [],
      battles: [],
      battleResults: [],
      mentor: { turns: [], api: [] },
      activeSessionId: null,

      setSettings: (p) => {
        set((s) => ({ settings: { ...s.settings, ...p } }));
        if (p.plan) get().purgeRetention();
      },
      addSession: (sess) => set((s) => ({ sessions: [sess, ...s.sessions] })),
      updateSession: (id, p) =>
        set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...p, updatedAt: Date.now() } : x)) })),
      deleteSession: (id) =>
        set((s) => ({
          sessions: s.sessions.filter((x) => x.id !== id),
          activeSessionId: s.activeSessionId === id ? null : s.activeSessionId,
        })),
      setActiveSession: (id) => set({ activeSessionId: id }),

      /** El diario refleja el estado de la sesión (si rebobinas, desaparecen las operaciones "deshechas"). */
      syncSessionTrades: (sessionId, trades) =>
        set((s) => {
          const prev = new Map(s.journal.filter((t) => t.sessionId === sessionId).map((t) => [t.id, t]));
          const merged = trades.map((t) => {
            const old = prev.get(t.id);
            if (!old) return t;
            const keep: Partial<Trade> = {};
            for (const f of JOURNAL_FIELDS) if (old[f] !== undefined) (keep as Record<string, unknown>)[f] = old[f];
            return { ...t, ...keep, recordedAt: old.recordedAt };
          });
          return { journal: [...s.journal.filter((t) => t.sessionId !== sessionId), ...merged] };
        }),
      updateTrade: (id, p) => set((s) => ({ journal: s.journal.map((t) => (t.id === id ? { ...t, ...p } : t)) })),
      deleteTrade: (id) => {
        deleteShot(id).catch(() => undefined);
        set((s) => ({ journal: s.journal.filter((t) => t.id !== id) }));
      },
      purgeRetention: () => {
        const days = PLANS[get().settings.plan].journalRetentionDays;
        if (!Number.isFinite(days)) return 0;
        const cutoff = Date.now() - days * 86400_000;
        const old = get().journal.filter((t) => t.recordedAt < cutoff);
        if (!old.length) return 0;
        old.forEach((t) => deleteShot(t.id).catch(() => undefined));
        set((s) => ({ journal: s.journal.filter((t) => t.recordedAt >= cutoff) }));
        return old.length;
      },
      saveScript: (sc) =>
        set((s) => ({ scripts: s.scripts.some((x) => x.id === sc.id) ? s.scripts.map((x) => (x.id === sc.id ? sc : x)) : [...s.scripts, sc] })),
      deleteScript: (id) => set((s) => ({ scripts: s.scripts.filter((x) => x.id !== id) })),
      addDataset: (d) => set((s) => ({ datasets: [d, ...s.datasets] })),
      deleteDataset: (id) => {
        deleteCandles(id).catch(() => undefined);
        set((s) => ({ datasets: s.datasets.filter((d) => d.id !== id) }));
      },
      addBattle: (b) => set((s) => ({ battles: s.battles.some((x) => x.seed === b.seed && x.symbol === b.symbol) ? s.battles : [b, ...s.battles] })),
      deleteBattle: (seed) => set((s) => ({ battles: s.battles.filter((b) => b.seed !== seed) })),
      addBattleResult: (r) =>
        set((s) => ({
          battleResults: [...s.battleResults.filter((x) => !(x.battleId === r.battleId && x.player === r.player && x.sig === r.sig)), r],
        })),
      setMentor: (m) => set({ mentor: m }),
      importBackup: (data) =>
        set((s) => ({
          sessions: data.sessions ?? s.sessions,
          journal: data.journal ?? s.journal,
          scripts: data.scripts ?? s.scripts,
          battles: data.battles ?? s.battles,
          battleResults: data.battleResults ?? s.battleResults,
        })),
    }),
    { name: 'khonsu-replay', version: 1 },
  ),
);

export const usePlan = () => PLANS[useApp((s) => s.settings.plan)];

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}
