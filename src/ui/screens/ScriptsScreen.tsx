import { useMemo, useState } from 'react';
import { newId, useApp } from '../../store/app';
import { useReplay } from '../../store/replay';
import { BUILTIN_SCRIPTS, SCRIPT_TEMPLATE, checkSyntax, runScript, type UserScript } from '../../core/script';
import { generateSynthetic } from '../../core/data';
import { INSTRUMENT_MAP } from '../../core/instruments';
import { SCRIPT_NAME } from '../../config';

const SAMPLE = generateSynthetic({ inst: INSTRUMENT_MAP.EURUSD, seed: 42, start: Date.UTC(2024, 0, 8) / 1000, end: Date.UTC(2024, 0, 12) / 1000, tfSec: 900 });

export function ScriptsScreen({ goto }: { goto: (s: string) => void }) {
  const scripts = useApp((s) => s.scripts);
  const save = useApp((s) => s.saveScript);
  const del = useApp((s) => s.deleteScript);
  const activeId = useApp((s) => s.activeSessionId);
  const meta = useApp((s) => s.sessions.find((x) => x.id === activeId));
  const updateSession = useApp((s) => s.updateSession);
  const [selId, setSelId] = useState<string | null>(scripts[0]?.id ?? null);
  const sel = scripts.find((s) => s.id === selId) ?? BUILTIN_SCRIPTS.find((s) => s.id === selId) ?? null;
  const [draft, setDraft] = useState<UserScript | null>(sel && !sel.builtIn ? sel : null);

  const select = (s: UserScript) => {
    setSelId(s.id);
    setDraft(s.builtIn ? null : { ...s });
  };
  const create = (from?: UserScript) => {
    const s: UserScript = { id: newId('sc'), name: from ? `${from.name} (copia)` : 'Nuevo indicador', code: from?.code ?? SCRIPT_TEMPLATE, updatedAt: Date.now() };
    save(s);
    setSelId(s.id);
    setDraft(s);
  };
  const current = draft ?? sel;
  const test = useMemo(() => {
    if (!current) return null;
    const syn = checkSyntax(current.code);
    if (syn) return { error: `Sintaxis: ${syn}` };
    return runScript(current.code, SAMPLE, {}, current.name);
  }, [current]);

  const addToChart = () => {
    if (!current || !meta) return;
    const st = useReplay.getState();
    const panes = [...meta.panes];
    const p = panes[st.activePane] ?? panes[0];
    if (!p.scripts.some((x) => x.id === current.id)) panes[st.activePane] = { ...p, scripts: [...p.scripts, { id: current.id, inputs: {} }] };
    updateSession(meta.id, { panes });
    goto('replay');
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>{SCRIPT_NAME} e indicadores</h1>
        <span className="spacer" />
        <button className="btn primary" onClick={() => create()}>+ Nuevo script</button>
      </div>
      <div className="grid2" style={{ gridTemplateColumns: 'minmax(200px, 260px) 1fr', alignItems: 'start' }}>
        <div className="card col" style={{ gap: 4 }}>
          <h4>Mis scripts</h4>
          {!scripts.length && <span className="muted small">Aún no has creado ninguno.</span>}
          {scripts.map((s) => <button key={s.id} className={`btn ghost ${s.id === selId ? 'active' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => select(s)}>{s.name}</button>)}
          <h4 style={{ marginTop: 10 }}>Incluidos</h4>
          {BUILTIN_SCRIPTS.map((s) => <button key={s.id} className={`btn ghost ${s.id === selId ? 'active' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => select(s)}>{s.name}</button>)}
        </div>
        <div className="col">
          {!current ? (
            <div className="card">
              <h2>Escribe tus propios indicadores</h2>
              <p className="text2">{SCRIPT_NAME} usa JavaScript con una API pensada para trading: series (<code>open, high, low, close, volume, time</code>), funciones <code>ta.*</code> (sma, ema, rsi, atr, bb, macd, vwap, stoch, pivots, crossover…) y salidas <code>plot()</code>, <code>hline()</code> y <code>signal()</code>.</p>
              <button className="btn primary" onClick={() => create()}>Crear desde plantilla</button>
            </div>
          ) : (
            <div className="card col">
              <div className="row">
                {draft ? <input type="text" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={{ maxWidth: 320 }} /> : <h3 style={{ margin: 0 }}>{current.name} <span className="badge">incluido</span></h3>}
                <span className="spacer" />
                {current.builtIn && <button className="btn" onClick={() => create(current)}>Duplicar para editar</button>}
                {draft && <button className="btn danger" onClick={() => { if (confirm('¿Eliminar este script?')) { del(draft.id); setDraft(null); setSelId(null); } }}>Eliminar</button>}
                {draft && <button className="btn" onClick={() => { save({ ...draft, updatedAt: Date.now() }); useReplay.getState().notify('Script guardado.', 'good'); }}>Guardar</button>}
                <button className="btn primary" onClick={() => { if (draft) save({ ...draft, updatedAt: Date.now() }); addToChart(); }} disabled={!meta} title={meta ? '' : 'Abre una sesión primero'}>Añadir al gráfico</button>
              </div>
              <textarea
                className="code"
                spellCheck={false}
                value={current.code}
                readOnly={!draft}
                onChange={(e) => draft && setDraft({ ...draft, code: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && draft) {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const { selectionStart: a, selectionEnd: b } = el;
                    const code = `${draft.code.slice(0, a)}  ${draft.code.slice(b)}`;
                    setDraft({ ...draft, code });
                    requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
                  }
                }}
              />
              {test && 'error' in test && test.error ? (
                <div className="badge critical" style={{ whiteSpace: 'normal' }}>Error: {test.error}</div>
              ) : test && 'plots' in test ? (
                <div className="small text2">
                  ✓ Prueba sobre {SAMPLE.length} velas: {test.plots.length} series ({test.plots.map((p) => p.title).join(', ') || '—'}), {test.markers.length} señales,
                  {' '}{test.overlay ? 'sobre el precio' : 'en panel aparte'}.
                  {test.inputs.length > 0 && <> Parámetros: {test.inputs.map((i) => `${i.name} = ${String(i.default)}`).join(', ')}.</>}
                </div>
              ) : null}
              <p className="small muted">Los scripts se ejecutan en tu dispositivo. No pegues código de origen desconocido.</p>
            </div>
          )}
          <details className="card">
            <summary style={{ cursor: 'pointer' }}><b>Referencia de la API</b></summary>
            <pre className="mono small" style={{ whiteSpace: 'pre-wrap' }}>{`indicator(nombre, { overlay: true|false })
input(nombre, valorPorDefecto)          → número, texto o booleano
Series: open high low close volume time hl2 hlc3   ·   barCount
ta.sma(s, n)  ta.ema(s, n)  ta.rma(s, n)  ta.wma(s, n)  ta.stdev(s, n)
ta.bb(s, n, mult) → {upper, middle, lower}
ta.rsi(s, n)  ta.macd(s, rápida, lenta, señal) → {macd, signal, hist}
ta.atr(n)  ta.tr()  ta.vwap()  ta.stoch(n, k, d) → {k, d}
ta.highest(s, n)  ta.lowest(s, n)  ta.change(s, n)
ta.crossover(a, b, i)  ta.crossunder(a, b, i)
ta.pivots(izq, der) → {highs: índices, lows: índices}
plot(serie, { title, color, style: 'line'|'histogram', lineWidth })
hline(precio, { title, color })
signal(índice, 'buy'|'sell'|'info', texto)`}</pre>
          </details>
        </div>
      </div>
    </div>
  );
}
