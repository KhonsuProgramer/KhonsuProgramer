import { useEffect, useState } from 'react';
import { useApp, usePlan, type PaneConfig, type SessionMeta } from '../../store/app';
import { SCALPER_SPEEDS, SPEEDS, useEquity, useReplay } from '../../store/replay';
import { LAYOUTS } from '../../core/plans';
import { fmtMoney, fmtPct, fmtTime } from '../../core/stats';
import { encodeResult } from '../../core/battle';
import { ChartPane } from '../components/ChartPane';
import { OrderTicket } from '../components/OrderTicket';
import { AccountPanel, PositionsPanel } from '../components/Positions';
import { Modal } from '../components/ui';
import { quickOrder } from '../actions';
import { saveShot } from '../../store/db';

const PANE_TFS = [300, 900, 3600, 14400, 60, 86400, 1800, 604800];

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['Espacio', 'Reproducir / pausar'],
    ['→ / D', 'Avanzar 1 vela (Mayús: 10)'],
    ['← / A', 'Retroceder 1 vela (Mayús: 10)'],
    ['↑ / ↓', 'Más / menos velocidad'],
    ['B / S', 'Comprar / vender a mercado (ajustes del ticket o del modo scalper)'],
    ['X', 'Cerrar todas las posiciones'],
    ['C', 'Cancelar órdenes pendientes'],
    ['E', 'Mover SL a breakeven en todas'],
    ['N', 'Saltar a la siguiente apertura (Londres 07:00 / NY 13:30 UTC)'],
    ['Z', 'Activar / desactivar modo scalper'],
    ['1 – 8', 'Seleccionar gráfico'],
    ['T', 'Cambiar temporalidad del gráfico activo'],
    ['?', 'Mostrar esta ayuda'],
  ];
  return (
    <Modal title="Atajos de teclado" onClose={onClose}>
      <table className="tbl"><tbody>
        {rows.map(([k, v]) => <tr key={k}><td><span className="kbd">{k}</span></td><td>{v}</td></tr>)}
      </tbody></table>
    </Modal>
  );
}

function useShortcuts(meta: SessionMeta | undefined, setHelp: (v: boolean) => void) {
  const updateSession = useApp((s) => s.updateSession);
  useEffect(() => {
    if (!meta) return;
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
      const st = useReplay.getState();
      const speeds = st.scalper ? SCALPER_SPEEDS : SPEEDS;
      const k = e.key;
      const n = e.shiftKey ? 10 : 1;
      let handled = true;
      if (k === ' ') st.toggle();
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') st.step(n);
      else if (k === 'ArrowLeft' || k === 'a' || k === 'A') st.back(n);
      else if (k === 'ArrowUp') st.setSpeed(speeds[Math.min(speeds.length - 1, speeds.indexOf(st.speed) + 1)] ?? speeds[0]);
      else if (k === 'ArrowDown') st.setSpeed(speeds[Math.max(0, speeds.indexOf(st.speed) - 1)] ?? speeds[0]);
      else if (k === 'b' || k === 'B') quickOrder('buy');
      else if (k === 's' || k === 'S') quickOrder('sell');
      else if (k === 'x' || k === 'X') st.closeAll();
      else if (k === 'c' || k === 'C') st.cancelAll();
      else if (k === 'e' || k === 'E') st.breakeven();
      else if (k === 'n' || k === 'N') st.nextSessionOpen();
      else if (k === 'z' || k === 'Z') st.setScalper(!st.scalper);
      else if (k === '?') setHelp(true);
      else if (/^[1-8]$/.test(k) && Number(k) <= meta.panes.length) st.setActivePane(Number(k) - 1);
      else if (k === 't' || k === 'T') {
        const panes = [...meta.panes];
        const cur = panes[st.activePane];
        const opts = PANE_TFS.filter((t) => t >= meta.baseTf).sort((a, b) => a - b);
        const next = opts[(opts.indexOf(cur.tf) + 1) % opts.length];
        panes[st.activePane] = { ...cur, tf: next };
        updateSession(meta.id, { panes });
      } else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [meta, setHelp, updateSession]);
}

export function ReplayScreen({ goto }: { goto: (s: string) => void }) {
  const activeId = useApp((s) => s.activeSessionId);
  const meta = useApp((s) => s.sessions.find((x) => x.id === activeId));
  const updateSession = useApp((s) => s.updateSession);
  const plan = usePlan();
  const st = useReplay();
  const equity = useEquity();
  const [tab, setTab] = useState<'order' | 'positions' | 'account'>('order');
  const [sideOpen, setSideOpen] = useState(true);
  const [help, setHelp] = useState(false);
  useShortcuts(meta, setHelp);

  useEffect(() => {
    if (activeId && meta && st.sessionId !== activeId && !st.loading) st.open(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);
  useEffect(() => () => useReplay.getState().save(), []);
  useEffect(() => {
    useReplay.setState({ ticketActive: sideOpen && tab === 'order' });
    return () => useReplay.setState({ ticketActive: false });
  }, [sideOpen, tab]);

  if (!meta) {
    return (
      <div className="page">
        <div className="empty card">
          <h2>No hay ninguna sesión abierta</h2>
          <p>Crea una sesión de backtesting o abre una existente para empezar el replay.</p>
          <button className="btn primary" onClick={() => goto('sessions')}>Ir a sesiones</button>
        </div>
      </div>
    );
  }
  if (st.loading || st.sessionId !== meta.id || !st.engine) {
    return <div className="page"><div className="empty">{st.error ? `Error: ${st.error}` : 'Cargando datos de la sesión…'}</div></div>;
  }

  const layout = LAYOUTS.find((l) => l.id === meta.layout) ?? LAYOUTS[0];
  const panes = meta.panes.slice(0, layout.count);
  const rows = Math.ceil(layout.count / layout.cols);
  const setLayout = (id: string) => {
    const L = LAYOUTS.find((l) => l.id === id)!;
    const next: PaneConfig[] = [...meta.panes];
    const tfs = PANE_TFS.filter((t) => t >= meta.baseTf);
    while (next.length < L.count) next.push({ ...next[0], tf: tfs[next.length % tfs.length], scripts: [] });
    updateSession(meta.id, { layout: id, panes: next });
    if (st.activePane >= L.count) st.setActivePane(0);
  };
  const setPane = (i: number, c: PaneConfig) => {
    const next = [...meta.panes];
    next[i] = c;
    updateSession(meta.id, { panes: next });
  };
  const speeds = st.scalper ? SCALPER_SPEEDS : SPEEDS;
  const hideDates = !!meta.battle;
  const progress = meta.battle ? st.steps / meta.battle.steps : undefined;

  const screenshot = async () => {
    const t = st.engine?.trades[st.engine.trades.length - 1];
    if (!t) return st.notify('No hay operaciones cerradas para adjuntar la captura.', 'info');
    const el = document.querySelector('.pane.active .chart-box') as HTMLElement | null;
    const cvs = el?.querySelectorAll('canvas');
    if (!cvs?.length) return;
    // Combinar las capas del gráfico en una imagen.
    const r = el!.getBoundingClientRect();
    const out = document.createElement('canvas');
    out.width = r.width;
    out.height = r.height;
    const g = out.getContext('2d')!;
    g.fillStyle = '#0d1016';
    g.fillRect(0, 0, out.width, out.height);
    cvs.forEach((c) => {
      const cr = c.getBoundingClientRect();
      g.drawImage(c, cr.left - r.left, cr.top - r.top, cr.width, cr.height);
    });
    await saveShot(t.id, out.toDataURL('image/jpeg', 0.8));
    useApp.getState().updateTrade(t.id, { hasShot: true });
    st.notify('Captura guardada en la última operación del diario.', 'good');
  };

  return (
    <div className={`replay ${sideOpen ? '' : 'collapsed'}`}>
      <div className="replay-tools">
        <b className="desktop-only" style={{ whiteSpace: 'nowrap' }}>{meta.name}</b>
        {meta.battle && <span className="badge warning">Batalla · fechas ocultas</span>}
        <select value={meta.layout} onChange={(e) => setLayout(e.target.value)} aria-label="Diseño" style={{ width: 'auto' }}>
          {LAYOUTS.map((l) => (
            <option key={l.id} value={l.id} disabled={l.count > plan.maxCharts}>
              {l.label}{l.count > plan.maxCharts ? ' (Pro)' : ''}
            </option>
          ))}
        </select>
        <button className={`btn sm ${st.scalper ? 'active' : ''}`} onClick={() => st.setScalper(!st.scalper)} title="Modo scalper (Z)">⚡ Scalper</button>
        <button className="btn sm" onClick={screenshot} title="Guardar captura del gráfico en la última operación">📷 Captura</button>
        <button className="btn sm" onClick={() => setHelp(true)} title="Atajos (?)">⌨ Atajos</button>
        <span className="spacer" />
        <button className="btn sm desktop-only" onClick={() => setSideOpen(!sideOpen)}>{sideOpen ? 'Ocultar panel ▸' : '◂ Panel'}</button>
      </div>
      <div className="charts" style={{ gridTemplateColumns: `repeat(${layout.cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
        {panes.map((p, i) => (
          <ChartPane key={`${i}-${p.symbol}`} index={i} config={p} meta={meta} onChange={(c) => setPane(i, c)} hideDates={hideDates} />
        ))}
      </div>
      {sideOpen && (
        <aside className="side">
          <div className="side-tabs">
            <button className={tab === 'order' ? 'on' : ''} onClick={() => setTab('order')}>Orden</button>
            <button className={tab === 'positions' ? 'on' : ''} onClick={() => setTab('positions')}>Posiciones{st.engine.positions.length ? ` (${st.engine.positions.length})` : ''}</button>
            <button className={tab === 'account' ? 'on' : ''} onClick={() => setTab('account')}>{meta.prop?.enabled ? 'Fondeo' : 'Cuenta'}</button>
          </div>
          <div className="side-body">
            {tab === 'order' && <OrderTicket meta={meta} />}
            {tab === 'positions' && <PositionsPanel meta={meta} />}
            {tab === 'account' && <AccountPanel meta={meta} />}
          </div>
        </aside>
      )}
      <div className="replay-bar">
        <button className="btn icon" onClick={() => st.back(10)} disabled={!st.canBack || !!meta.battle} title="Retroceder 10 (Mayús+←)">⏮</button>
        <button className="btn icon" onClick={() => st.back(1)} disabled={!st.canBack || !!meta.battle} title="Retroceder 1 (←)">◀</button>
        <button className="btn primary icon" onClick={st.toggle} title="Reproducir / pausar (Espacio)" aria-label={st.playing ? 'Pausar' : 'Reproducir'}>{st.playing ? '⏸' : '▶'}</button>
        <button className="btn icon" onClick={() => st.step(1)} disabled={st.ended} title="Avanzar 1 (→)">▶|</button>
        <button className="btn icon" onClick={() => st.step(10)} disabled={st.ended} title="Avanzar 10 (Mayús+→)">⏭</button>
        <select value={st.speed} onChange={(e) => st.setSpeed(Number(e.target.value))} style={{ width: 'auto' }} aria-label="Velocidad">
          {speeds.map((s) => <option key={s} value={s}>{s} velas/s</option>)}
        </select>
        <span className="clock">{hideDates ? `Paso ${st.steps} / ${meta.battle!.steps}` : fmtTime(st.clock, meta.baseTf < 60)}</span>
        {progress !== undefined && <div style={{ width: 80 }} className="progress"><div style={{ width: `${Math.min(1, progress) * 100}%` }} /></div>}
        {!hideDates && (
          <>
            <input
              type="datetime-local"
              aria-label="Ir a fecha"
              style={{ width: 'auto' }}
              onChange={(e) => {
                const t = Date.parse(`${e.target.value}Z`) / 1000;
                if (Number.isFinite(t)) st.jumpTo(t);
              }}
            />
            <button className="btn sm" onClick={st.nextSessionOpen} title="Siguiente apertura de Londres/NY (N)">Sig. sesión</button>
          </>
        )}
        {meta.battle && !st.battleResult && <button className="btn sm" onClick={st.finishBattle}>Terminar batalla</button>}
        <span className="spacer" />
        <span className="small text2 num">Equity {fmtMoney(equity)}</span>
        <button className="btn sm mobile-only" onClick={() => setSideOpen(!sideOpen)}>{sideOpen ? 'Ocultar panel' : 'Operar'}</button>
      </div>
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
      {st.battleResult && (
        <Modal title="Resultado de la batalla" onClose={() => st.dismissBattleResult()} footer={
          <>
            <button className="btn" onClick={() => { navigator.clipboard?.writeText(encodeResult(st.battleResult!)); st.notify('Código copiado.', 'good'); }}>Copiar código de resultado</button>
            <button className="btn primary" onClick={() => { st.dismissBattleResult(); goto('battles'); }}>Ver clasificación</button>
          </>
        }>
          <div className="tiles">
            <div className="tile"><div className="label">Rentabilidad</div><div className={`value ${st.battleResult.returnPct >= 0 ? 'pos' : 'neg'}`}>{fmtPct(st.battleResult.returnPct, 2, true)}</div></div>
            <div className="tile"><div className="label">Drawdown máx.</div><div className="value">{fmtPct(st.battleResult.maxDDPct, 2)}</div></div>
            <div className="tile"><div className="label">Operaciones</div><div className="value">{st.battleResult.trades}</div></div>
          </div>
          {st.battleResult.disqualified ? <p className="badge critical">Descalificado: superaste el drawdown máximo de {meta.battle?.maxDDPct}%.</p> : <p className="badge good">Resultado válido</p>}
          <p className="text2" style={{ marginTop: 10 }}>
            El mercado era <b>{meta.symbols[0]}</b> desde el {fmtTime(meta.startTime)}. Comparte el código de resultado para que tus amigos lo comparen en su clasificación.
          </p>
        </Modal>
      )}
    </div>
  );
}
