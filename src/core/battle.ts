/**
 * Batallas: retos sobre un tramo de mercado oculto y reproducible (misma semilla → mismas velas).
 * Funcionan sin servidor: el reto y los resultados se comparten como códigos de texto.
 */
import { hashString } from './rng';

export interface BattleConfig {
  v: 1;
  seed: number;
  symbol: string;
  /** Pasos (velas de 1 minuto) disponibles para operar. */
  steps: number;
  balance: number;
  maxDDPct: number;
  /** Fecha de inicio (oculta durante la batalla). */
  start: number;
  title: string;
}

export interface BattleResult {
  battleId: string;
  player: string;
  returnPct: number;
  maxDDPct: number;
  trades: number;
  winRate: number;
  disqualified: boolean;
  finishedAt: number;
  sig: string;
}

export function battleId(c: BattleConfig): string {
  return (hashString(`${c.seed}|${c.symbol}|${c.steps}|${c.balance}|${c.maxDDPct}|${c.start}`) >>> 0).toString(36).toUpperCase();
}

const enc = (o: unknown) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const dec = <T>(s: string): T => JSON.parse(decodeURIComponent(escape(atob(s.trim()))));

export function encodeBattle(c: BattleConfig): string {
  return `KB1.${enc(c)}`;
}

export function decodeBattle(code: string): BattleConfig {
  const s = code.trim();
  if (!s.startsWith('KB1.')) throw new Error('Código de batalla no válido.');
  const c = dec<BattleConfig>(s.slice(4));
  if (c.v !== 1 || !c.symbol || !c.seed) throw new Error('Código de batalla incompleto.');
  return c;
}

/** Firma simple para detectar resultados editados a mano (no es seguridad criptográfica). */
function sign(r: Omit<BattleResult, 'sig'>): string {
  return (hashString(`${r.battleId}|${r.player}|${r.returnPct.toFixed(5)}|${r.maxDDPct.toFixed(5)}|${r.trades}|${r.disqualified}|kr`) >>> 0).toString(36);
}

export function makeResult(r: Omit<BattleResult, 'sig'>): BattleResult {
  return { ...r, sig: sign(r) };
}

export function encodeResult(r: BattleResult): string {
  return `KR1.${enc(r)}`;
}

export function decodeResult(code: string): BattleResult {
  const s = code.trim();
  if (!s.startsWith('KR1.')) throw new Error('Código de resultado no válido.');
  const r = dec<BattleResult>(s.slice(4));
  const { sig, ...rest } = r;
  if (sign(rest) !== sig) throw new Error('El resultado no supera la verificación (¿fue modificado?).');
  return r;
}

/** Puntuación: rentabilidad ajustada por drawdown. Descalificado si supera el DD máximo. */
export function score(r: Pick<BattleResult, 'returnPct' | 'maxDDPct' | 'disqualified'>): number {
  if (r.disqualified) return -Infinity;
  return r.returnPct * 100 - r.maxDDPct * 100 * 0.5;
}
