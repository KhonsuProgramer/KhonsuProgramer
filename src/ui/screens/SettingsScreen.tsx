import { useState } from 'react';
import { useApp } from '../../store/app';
import { PLANS, type PlanId } from '../../core/plans';
import { APP_NAME, APP_VERSION } from '../../config';
import { NumField, Seg } from '../components/ui';
import { ShortcutsHelp } from './ReplayScreen';

const FEATURES: [string, string, string][] = [
  ['Multigráfico', 'Hasta 2 diseños', 'Hasta 8 gráficos'],
  ['Diario y analíticas', 'Historial de 6 meses', 'Historial indefinido'],
  ['Sesiones / operaciones', '10 sesiones · 500 op./sesión', 'Ilimitadas'],
  ['Mentor IA', 'Intermedio (análisis local)', 'Avanzado (+ chat con Claude)'],
  ['Datos de segundos (1s–30s)', '—', '✓'],
  ['Futuros CME / CBOT / NYMEX / COMEX', '—', '✓'],
  ['Replay, fondeo, scalper, RR, BE, Monte Carlo, scripts, batallas', '✓', '✓'],
];

export function SettingsScreen() {
  const settings = useApp((s) => s.settings);
  const set = useApp((s) => s.setSettings);
  const [showKey, setShowKey] = useState(false);
  const [help, setHelp] = useState(false);
  const [msg, setMsg] = useState('');

  const changePlan = (plan: PlanId) => {
    if (plan === 'intermediate' && !confirm('En Intermediate el diario conserva 6 meses: se borrarán las operaciones registradas hace más de 6 meses. ¿Continuar?')) return;
    set({ plan });
  };
  const exportBackup = () => {
    const s = useApp.getState();
    const data = { app: APP_NAME, version: APP_VERSION, exportedAt: new Date().toISOString(), sessions: s.sessions, journal: s.journal, scripts: s.scripts, battles: s.battles, battleResults: s.battleResults };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `khonsu-replay-copia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const importBackup = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.sessions) || !Array.isArray(data.journal)) throw new Error('Archivo no válido.');
      if (!confirm('Esto reemplazará tus sesiones, diario, scripts y batallas por los de la copia. ¿Continuar?')) return;
      useApp.getState().importBackup(data);
      setMsg('✓ Copia restaurada.');
    } catch (e) {
      setMsg(`Error: ${(e as Error).message}`);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1>Ajustes</h1>
      <div className="card">
        <h3>Plan</h3>
        <Seg value={settings.plan} onChange={changePlan} options={(Object.keys(PLANS) as PlanId[]).map((p) => ({ value: p, label: PLANS[p].label }))} />
        <p className="small muted" style={{ marginTop: 8 }}>Selector local para activar las funciones de cada plan. Para cobrar suscripciones reales hace falta un backend con pasarela de pago.</p>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="tbl">
            <thead><tr><th>Función</th><th>Intermediate</th><th>Pro</th></tr></thead>
            <tbody>{FEATURES.map(([f, a, b]) => <tr key={f}><td>{f}</td><td>{a}</td><td>{b}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3>Mentor IA avanzado</h3>
        <p className="small text2">El chat usa la API de Anthropic con tu propia clave. Consíguela en console.anthropic.com → API Keys. Se guarda sólo en este dispositivo y las peticiones van directamente de la app a la API.</p>
        <div className="row">
          <input type={showKey ? 'text' : 'password'} value={settings.apiKey} placeholder="sk-ant-…" onChange={(e) => set({ apiKey: e.target.value.trim() })} autoComplete="off" />
          <button className="btn" onClick={() => setShowKey(!showKey)}>{showKey ? 'Ocultar' : 'Mostrar'}</button>
          {settings.apiKey && <button className="btn danger" onClick={() => set({ apiKey: '' })}>Borrar</button>}
        </div>
      </div>
      <div className="card">
        <h3>Modo scalper</h3>
        <p className="small text2">Valores de las órdenes de un clic (botonera sobre el gráfico y teclas B / S cuando el modo scalper está activo).</p>
        <div className="grid3">
          <label className="field">Tamaño
            <select value={settings.scalper.riskMode} onChange={(e) => set({ scalper: { ...settings.scalper, riskMode: e.target.value as 'lots' | 'percent' } })}>
              <option value="lots">Lotes fijos</option><option value="percent">% de riesgo</option>
            </select>
          </label>
          <NumField label={settings.scalper.riskMode === 'lots' ? 'Lotes' : '% de riesgo'} value={settings.scalper.value} step={0.01} onChange={(v) => set({ scalper: { ...settings.scalper, value: v ?? 1 } })} />
          <NumField label="SL (pips, 0 = sin SL)" value={settings.scalper.slPips} onChange={(v) => set({ scalper: { ...settings.scalper, slPips: v ?? 0 } })} />
          <NumField label="TP (pips, 0 = sin TP)" value={settings.scalper.tpPips} onChange={(v) => set({ scalper: { ...settings.scalper, tpPips: v ?? 0 } })} />
          <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={settings.scalper.autoPauseOnFill} onChange={(e) => set({ scalper: { ...settings.scalper, autoPauseOnFill: e.target.checked } })} /> Pausar al ejecutarse una orden</label>
        </div>
        <button className="btn" style={{ marginTop: 10 }} onClick={() => setHelp(true)}>⌨ Ver atajos de teclado</button>
      </div>
      <div className="card">
        <h3>General</h3>
        <div className="grid2">
          <label className="field">Nombre de jugador (batallas)<input type="text" value={settings.playerName} onChange={(e) => set({ playerName: e.target.value })} /></label>
          <NumField label="Capital por defecto de nuevas sesiones" value={settings.defaultBalance} onChange={(v) => set({ defaultBalance: v ?? 100_000 })} />
        </div>
      </div>
      <div className="card">
        <h3>Copia de seguridad</h3>
        <p className="small text2">Todo se guarda en este dispositivo. Exporta una copia para moverla entre tu PC y tu Android (los CSV importados no se incluyen).</p>
        <div className="row wrap">
          <button className="btn" onClick={exportBackup}>Exportar copia (.json)</button>
          <label className="btn">Restaurar copia<input type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} /></label>
          {msg && <span className={`badge ${msg.startsWith('Error') ? 'critical' : 'good'}`}>{msg}</span>}
        </div>
      </div>
      <p className="small muted">{APP_NAME} v{APP_VERSION} · Gráficos: TradingView Lightweight Charts™ (Apache 2.0). Herramienta educativa: los resultados de backtesting no garantizan resultados futuros.</p>
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </div>
  );
}
