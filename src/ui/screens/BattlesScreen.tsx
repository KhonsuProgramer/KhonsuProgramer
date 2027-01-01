import { useState } from 'react';
import { newId, useApp, type SessionMeta } from '../../store/app';
import { battleId, decodeBattle, decodeResult, encodeBattle, encodeResult, score, type BattleConfig } from '../../core/battle';
import { INSTRUMENTS } from '../../core/instruments';
import { randomSeed } from '../../core/rng';
import { fmtPct } from '../../core/stats';
import { BATTLES_NAME } from '../../config';
import { Modal, NumField } from '../components/ui';
import { useReplay } from '../../store/replay';

const SYMBOLS = INSTRUMENTS.filter((i) => !i.proOnly).map((i) => i.symbol);

function startBattleSession(cfg: BattleConfig): string {
  const app = useApp.getState();
  const existing = app.sessions.find((s) => s.battle && battleId(s.battle) === battleId(cfg) && !s.finished);
  if (existing) return existing.id;
  const inst = INSTRUMENTS.find((i) => i.symbol === cfg.symbol)!;
  const id = newId('b');
  const meta: SessionMeta = {
    id, name: `Batalla: ${cfg.title}`, createdAt: Date.now(), updatedAt: Date.now(),
    symbols: [cfg.symbol], instruments: { [cfg.symbol]: inst }, baseTf: 60,
    source: { type: 'synthetic', seed: cfg.seed, start: cfg.start - 4 * 86400, end: cfg.start + Math.ceil((cfg.steps * 60) / 86400 + 4) * 86400 },
    startTime: cfg.start, startBalance: cfg.balance,
    costs: { spreadPips: { [cfg.symbol]: inst.defaultSpreadPips }, commissionPerLot: { [cfg.symbol]: inst.defaultCommission }, slippagePips: 0, intrabar: 'conservative' },
    defaults: { riskMode: 'percent', riskValue: 1, slPips: inst.kind === 'forex' ? 10 : 20, tpPips: inst.kind === 'forex' ? 20 : 40, breakeven: { enabled: false, mode: 'R', trigger: 1, offsetPips: 0 }, trailPips: 0 },
    layout: '1', panes: [{ symbol: cfg.symbol, tf: 300, scripts: [], showVolume: true, showLevels: false }],
    battle: cfg,
  };
  app.addSession(meta);
  return id;
}

export function BattlesScreen({ goto }: { goto: (s: string) => void }) {
  const battles = useApp((s) => s.battles);
  const results = useApp((s) => s.battleResults);
  const addBattle = useApp((s) => s.addBattle);
  const addResult = useApp((s) => s.addBattleResult);
  const deleteBattle = useApp((s) => s.deleteBattle);
  const player = useApp((s) => s.settings.playerName);
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');

  const play = (cfg: BattleConfig) => {
    const id = startBattleSession(cfg);
    useApp.getState().setActiveSession(id);
    goto('replay');
  };
  const importCode = () => {
    setMsg('');
    try {
      if (code.trim().startsWith('KB1.')) {
        const b = decodeBattle(code);
        addBattle(b);
        setMsg(`Batalla «${b.title}» añadida.`);
      } else {
        const r = decodeResult(code);
        addResult(r);
        setMsg(`Resultado de ${r.player} añadido a la clasificación.`);
      }
      setCode('');
    } catch (e) {
      setMsg(`Error: ${(e as Error).message}`);
    }
  };
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text);
    useReplay.getState().notify('Código copiado al portapapeles.', 'good');
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>{BATTLES_NAME}</h1>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setCreating(true)}>+ Crear batalla</button>
      </div>
      <p className="text2">
        Retos sobre un tramo de mercado oculto (no ves el símbolo real ni las fechas hasta terminar). Todos los jugadores reciben exactamente las mismas velas.
        Comparte el código de la batalla con tus amigos y luego intercambiad los códigos de resultado para compararlos. Sin rebobinar; descalificación si superas el drawdown máximo.
      </p>
      <div className="card row wrap">
        <input type="text" placeholder="Pega un código de batalla (KB1.…) o de resultado (KR1.…)" value={code} onChange={(e) => setCode(e.target.value)} className="grow" style={{ minWidth: 240 }} />
        <button className="btn" onClick={importCode} disabled={!code.trim()}>Importar</button>
        {msg && <span className={`badge ${msg.startsWith('Error') ? 'critical' : 'good'}`}>{msg}</span>}
      </div>
      {!battles.length && <div className="card empty" style={{ marginTop: 12 }}>Crea tu primera batalla o importa la de un amigo.</div>}
      <div className="cards" style={{ marginTop: 12 }}>
        {battles.map((b) => {
          const id = battleId(b);
          const board = results.filter((r) => r.battleId === id).sort((a, c) => score(c) - score(a));
          return (
            <div key={id} className="card col">
              <div className="row"><h3 className="grow" style={{ margin: 0 }}>{b.title}</h3><span className="badge">#{id}</span></div>
              <div className="small text2">{b.steps} velas de 1 min · capital ${b.balance.toLocaleString('es')} · DD máx {b.maxDDPct}%</div>
              <table className="tbl">
                <thead><tr><th>#</th><th>Jugador</th><th>Rentab.</th><th>DD</th><th>Op.</th></tr></thead>
                <tbody>
                  {!board.length && <tr><td colSpan={5} className="muted">Sin resultados todavía.</td></tr>}
                  {board.map((r, k) => (
                    <tr key={r.sig + k}>
                      <td>{r.disqualified ? '—' : k + 1}</td>
                      <td>{r.player}{r.player === player ? ' (tú)' : ''}</td>
                      <td className={r.returnPct >= 0 ? 'pos' : 'neg'}>{fmtPct(r.returnPct, 2, true)}</td>
                      <td>{fmtPct(r.maxDDPct, 1)}{r.disqualified ? ' ✕' : ''}</td>
                      <td>{r.trades}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="row wrap">
                <button className="btn primary" onClick={() => play(b)}>Jugar</button>
                <button className="btn" onClick={() => copy(encodeBattle(b))}>Compartir reto</button>
                {board.find((r) => r.player === player) && <button className="btn" onClick={() => copy(encodeResult(board.find((r) => r.player === player)!))}>Compartir mi resultado</button>}
                <span className="spacer" />
                <button className="btn sm ghost danger" onClick={() => confirm('¿Eliminar esta batalla?') && deleteBattle(b.seed)}>Eliminar</button>
              </div>
            </div>
          );
        })}
      </div>
      {creating && <CreateBattle onClose={() => setCreating(false)} onCreate={(b) => { addBattle(b); setCreating(false); }} />}
    </div>
  );
}

function CreateBattle({ onClose, onCreate }: { onClose: () => void; onCreate: (b: BattleConfig) => void }) {
  const [title, setTitle] = useState('Batalla del viernes');
  const [symbol, setSymbol] = useState('random');
  const [steps, setSteps] = useState(720);
  const [balance, setBalance] = useState(10_000);
  const [dd, setDd] = useState(8);
  const create = () => {
    const seed = randomSeed();
    const sym = symbol === 'random' ? SYMBOLS[seed % SYMBOLS.length] : symbol;
    // Fecha de inicio aleatoria entre 2019 y 2024, en día laborable a las 07:00 UTC.
    const day = Math.floor(Date.UTC(2019, 0, 7) / 86400000) + (seed % (5 * 52)) * 7 + (seed % 4);
    onCreate({ v: 1, seed, symbol: sym, steps, balance, maxDDPct: dd, start: day * 86400 + 7 * 3600, title: title.trim() || 'Batalla' });
  };
  return (
    <Modal title="Crear batalla" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={create}>Crear</button></>}>
      <div className="col">
        <label className="field">Título<input type="text" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field">Mercado
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            <option value="random">Aleatorio (oculto)</option>
            {SYMBOLS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <div className="grid3">
          <NumField label="Duración (velas de 1 min)" value={steps} min={60} max={5000} onChange={(v) => setSteps(v ?? 720)} />
          <NumField label="Capital" value={balance} onChange={(v) => setBalance(v ?? 10_000)} />
          <NumField label="Drawdown máx." suffix="%" value={dd} onChange={(v) => setDd(v ?? 8)} />
        </div>
        <p className="small text2">Puntuación = rentabilidad % − 0,5 × drawdown máximo %.</p>
      </div>
    </Modal>
  );
}
