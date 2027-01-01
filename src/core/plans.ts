import type { PropRules } from './types';

export type PlanId = 'intermediate' | 'pro';

export interface PlanFeatures {
  id: PlanId;
  label: string;
  /** Gráficos simultáneos en el multigráfico. */
  maxCharts: number;
  /** Retención del diario en días (Infinity = indefinida). */
  journalRetentionDays: number;
  maxSessions: number;
  maxTradesPerSession: number;
  secondsData: boolean;
  futures: boolean;
  ai: 'intermediate' | 'advanced';
}

export const PLANS: Record<PlanId, PlanFeatures> = {
  intermediate: {
    id: 'intermediate',
    label: 'Intermediate',
    maxCharts: 2,
    journalRetentionDays: 183,
    maxSessions: 10,
    maxTradesPerSession: 500,
    secondsData: false,
    futures: false,
    ai: 'intermediate',
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    maxCharts: 8,
    journalRetentionDays: Infinity,
    maxSessions: Infinity,
    maxTradesPerSession: Infinity,
    secondsData: true,
    futures: true,
    ai: 'advanced',
  },
};

export const LAYOUTS: { id: string; label: string; count: number; cols: number }[] = [
  { id: '1', label: '1 gráfico', count: 1, cols: 1 },
  { id: '2', label: '2 lado a lado', count: 2, cols: 2 },
  { id: '2v', label: '2 apilados', count: 2, cols: 1 },
  { id: '3', label: '3 gráficos', count: 3, cols: 3 },
  { id: '4', label: '4 (2×2)', count: 4, cols: 2 },
  { id: '6', label: '6 (3×2)', count: 6, cols: 3 },
  { id: '8', label: '8 (4×2)', count: 8, cols: 4 },
];

/** Plantillas genéricas de desafíos de fondeo (no corresponden a ninguna empresa concreta). */
export const PROP_PRESETS: (Omit<PropRules, 'enabled' | 'accountSize'> & { id: string })[] = [
  {
    id: 'two-step-1', name: 'Dos fases · Fase 1', profitTargetPct: 8, maxDailyLossPct: 5, maxTotalLossPct: 10,
    totalLossMode: 'static', minTradingDays: 4, dayResetHourUtc: 22,
  },
  {
    id: 'two-step-2', name: 'Dos fases · Fase 2', profitTargetPct: 5, maxDailyLossPct: 5, maxTotalLossPct: 10,
    totalLossMode: 'static', minTradingDays: 4, dayResetHourUtc: 22,
  },
  {
    id: 'one-step', name: 'Una fase (trailing)', profitTargetPct: 10, maxDailyLossPct: 4, maxTotalLossPct: 6,
    totalLossMode: 'trailing', minTradingDays: 3, dayResetHourUtc: 22,
  },
  {
    id: 'futures-eval', name: 'Evaluación de futuros', profitTargetPct: 6, maxDailyLossPct: 2, maxTotalLossPct: 4,
    totalLossMode: 'trailing', minTradingDays: 5, dayResetHourUtc: 22,
  },
  {
    id: 'instant', name: 'Cuenta financiada (sin objetivo)', profitTargetPct: 1000, maxDailyLossPct: 3, maxTotalLossPct: 6,
    totalLossMode: 'static', minTradingDays: 0, dayResetHourUtc: 22,
  },
];
