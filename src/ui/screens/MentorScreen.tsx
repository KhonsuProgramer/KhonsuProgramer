import { useMemo, useRef, useState } from 'react';
import { useApp, usePlan } from '../../store/app';
import { useReplay, visibleBars } from '../../store/replay';
import { analyzeTrades, chartAssist } from '../../core/mentor';
import { askMentor, describeAiError, AI_MODEL } from '../../core/ai';
import { computeStats, fmtMoney, fmtPct, fmtTime, groupBy } from '../../core/stats';
import { tfLabel } from '../../core/data';
import { useTradeFilter } from './AnalyticsScreen';

const ICON = { good: '✓', warning: '!', critical: '✕', info: 'i' } as const;

export function MentorScreen({ goto }: { goto: (s: string) => void }) {
  const plan = usePlan();
  const { trades, startBalance, selector } = useTradeFilter();
  const insights = useMemo(() => analyzeTrades(trades, startBalance), [trades, startBalance]);
  const activeId = useApp((s) => s.activeSessionId);
  const meta = useApp((s) => s.sessions.find((x) => x.id === activeId));
  const replayReady = useReplay((s) => s.sessionId === activeId && !!s.engine);
  const version = useReplay((s) => s.version);
  const activePane = useReplay((s) => s.activePane);
  const pane = meta?.panes[activePane];
  const assist = useMemo(() => {
    if (!meta || !pane || !replayReady) return null;
    return chartAssist(visibleBars(pane.symbol, pane.tf, 600), meta.instruments[pane.symbol]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta, pane, replayReady, version]);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Mentor IA</h1>
        <span className={`badge ${plan.ai === 'advanced' ? 'pro' : 'info'}`}>{plan.ai === 'advanced' ? 'Versión avanzada (Pro)' : 'Versión intermedia'}</span>
        <span className="spacer" />
        {selector}
      </div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="col">
          <div className="card">
            <h3>Análisis de tus operaciones</h3>
            <p className="small text2">Detección automática de patrones en tu diario (funciona sin conexión).</p>
            <div className="col">
              {insights.map((i, k) => (
                <div key={k} className="insight">
                  <span className={`badge ${i.level}`} aria-label={i.level}>{ICON[i.level]}</span>
                  <div><b>{i.title}</b><div className="small text2">{i.detail}</div></div>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <h3>Asistencia en el gráfico</h3>
            {!meta || !replayReady ? (
              <p className="text2">Abre una sesión en el replay para analizar el gráfico activo. <button className="btn sm" onClick={() => goto('sessions')}>Sesiones</button></p>
            ) : !assist ? (
              <p className="text2">Se necesitan al menos 60 velas en el gráfico activo.</p>
            ) : (
              <div className="col">
                <div className="kv"><span>Gráfico</span><span>{pane!.symbol} · {tfLabel(pane!.tf)}</span></div>
                <div className="kv"><span>Tendencia</span><b>{assist.trend}</b></div>
                <div className="small text2">{assist.trendDetail}</div>
                <div className="kv"><span>ATR (14)</span><span className="mono">{assist.atr.toFixed(meta.instruments[pane!.symbol].digits)}</span></div>
                <div className="kv"><span>Soportes</span><span className="mono">{assist.supports.map((s) => s.toFixed(meta.instruments[pane!.symbol].digits)).join(' · ') || '—'}</span></div>
                <div className="kv"><span>Resistencias</span><span className="mono">{assist.resistances.map((s) => s.toFixed(meta.instruments[pane!.symbol].digits)).join(' · ') || '—'}</span></div>
                <div className="insight"><span className="badge info">i</span><div className="small">{assist.suggestion}</div></div>
                <p className="small muted">Activa «Niveles IA» en el menú de indicadores del gráfico para dibujarlos.</p>
              </div>
            )}
          </div>
        </div>
        <MentorChat trades={trades} startBalance={startBalance} />
      </div>
    </div>
  );
}

function buildContext(trades: ReturnType<typeof useTradeFilter>['trades'], startBalance: number): string {
  const st = computeStats(trades, startBalance);
  const lines: string[] = [];
  lines.push(`Estadísticas (${st.count} operaciones, capital ${fmtMoney(startBalance)}): neto ${fmtMoney(st.netPnl, true)} (${fmtPct(st.returnPct, 2, true)}), acierto ${fmtPct(st.winRate)}, factor de beneficio ${st.profitFactor.toFixed(2)}, esperanza ${fmtMoney(st.expectancy)}, R medio ${st.avgR?.toFixed(2) ?? 'n/d'}, DD máx ${fmtPct(st.maxDrawdownPct, 2)}, racha perdedora máx ${st.maxConsecLosses}.`);
  for (const by of ['session', 'weekday', 'symbol', 'setup'] as const) {
    lines.push(`Por ${by}: ${groupBy(trades, by).map((g) => `${g.label} ${fmtMoney(g.pnl, true)} (${g.count} op, ${fmtPct(g.winRate, 0)})`).join('; ')}`);
  }
  const recent = [...trades].sort((a, b) => b.exitTime - a.exitTime).slice(0, 40);
  if (recent.length) {
    lines.push('Últimas operaciones (fecha cierre | mercado | lado | lotes | entrada→salida | SL ini | TP | R | P&L | motivo | setup | emoción | notas):');
    for (const t of recent) lines.push(`${fmtTime(t.exitTime)} | ${t.symbol} | ${t.side} | ${t.lots} | ${t.entry}→${t.exit} | ${t.initialSl ?? '-'} | ${t.tp ?? '-'} | ${t.r?.toFixed(2) ?? '-'} | ${t.pnl.toFixed(2)} | ${t.reason} | ${t.setup ?? '-'} | ${t.emotion ?? '-'} | ${(t.notes ?? '').slice(0, 120)}`);
  }
  const st2 = useReplay.getState();
  const meta = useApp.getState().sessions.find((s) => s.id === st2.sessionId);
  if (meta && st2.engine) {
    const pane = meta.panes[st2.activePane];
    const bars = visibleBars(pane.symbol, pane.tf, 120);
    const dg = meta.instruments[pane.symbol].digits;
    lines.push(`\nGráfico activo: ${pane.symbol} ${tfLabel(pane.tf)}${meta.battle ? ' (fechas ocultas: batalla)' : `, hora actual del replay ${fmtTime(st2.clock)} UTC`}. Últimas ${bars.length} velas (O,H,L,C):`);
    lines.push(bars.map((b) => `${b.open.toFixed(dg)},${b.high.toFixed(dg)},${b.low.toFixed(dg)},${b.close.toFixed(dg)}`).join(' '));
    if (st2.engine.positions.length)
      lines.push(`Posiciones abiertas: ${st2.engine.positions.map((p) => `${p.side} ${p.lots} ${p.symbol} @${p.entry} SL ${p.sl ?? '-'} TP ${p.tp ?? '-'}`).join('; ')}`);
    if (meta.prop?.enabled) lines.push(`Desafío de fondeo: objetivo ${meta.prop.profitTargetPct}%, pérdida diaria ${meta.prop.maxDailyLossPct}%, total ${meta.prop.maxTotalLossPct}% (${meta.prop.totalLossMode}). Estado: ${st2.engine.prop?.status}.`);
  }
  return lines.join('\n');
}

async function captureActiveChart(): Promise<string | undefined> {
  const el = document.querySelector('.pane.active .chart-box') as HTMLElement | null;
  const cvs = el?.querySelectorAll('canvas');
  if (!el || !cvs?.length) return undefined;
  const r = el.getBoundingClientRect();
  const out = document.createElement('canvas');
  out.width = r.width;
  out.height = r.height;
  const g = out.getContext('2d')!;
  g.fillStyle = '#0d1016';
  g.fillRect(0, 0, out.width, out.height);
  cvs.forEach((c) => { const cr = c.getBoundingClientRect(); g.drawImage(c, cr.left - r.left, cr.top - r.top, cr.width, cr.height); });
  return out.toDataURL('image/png').split(',')[1];
}

function MentorChat({ trades, startBalance }: { trades: ReturnType<typeof useTradeFilter>['trades']; startBalance: number }) {
  const plan = usePlan();
  const apiKey = useApp((s) => s.settings.apiKey);
  const conv = useApp((s) => s.mentor);
  const setConv = useApp((s) => s.setMentor);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [partial, setPartial] = useState('');
  const [err, setErr] = useState('');
  const [withChart, setWithChart] = useState(false);
  const abort = useRef<AbortController | null>(null);

  if (plan.ai !== 'advanced') {
    return (
      <div className="card">
        <h3>Chat con el Mentor IA <span className="badge pro">Pro</span></h3>
        <p className="text2">En el plan Pro puedes conversar con el mentor: revisa tus estadísticas, comenta el gráfico actual (incluso con captura) y diseña o depura estrategias.</p>
      </div>
    );
  }
  const send = async (question: string) => {
    if (!question.trim() || busy) return;
    if (!apiKey) { setErr('Añade tu clave de API de Anthropic en Ajustes para usar el chat.'); return; }
    setErr(''); setBusy(true); setPartial('');
    abort.current = new AbortController();
    try {
      const chartPng = withChart ? await captureActiveChart() : undefined;
      const next = await askMentor({
        apiKey, conversation: conv, question, context: buildContext(trades, startBalance), chartPng,
        onText: (d) => setPartial((p) => p + d), signal: abort.current.signal,
      });
      setConv(next);
      setQ('');
    } catch (e) {
      setErr(describeAiError(e));
    }
    setBusy(false); setPartial('');
  };
  const prompts = ['¿Cuáles son mis 3 mayores errores y cómo los corrijo?', 'Analiza el gráfico actual y propón un plan con SL y TP.', 'Diseña reglas para un plan de trading basado en mis mejores setups.', '¿Qué riesgo por operación me conviene para pasar un desafío 8% / 5% / 10%?'];
  return (
    <div className="card col">
      <div className="row">
        <h3 style={{ margin: 0 }}>Chat con el Mentor IA</h3>
        <span className="spacer" />
        {conv.turns.length > 0 && <button className="btn sm" onClick={() => setConv({ turns: [], api: [] })}>Nueva conversación</button>}
      </div>
      <p className="small muted">Modelo {AI_MODEL}. Se envían tus estadísticas, tus últimas operaciones y las velas del gráfico activo. Es una herramienta educativa, no asesoramiento financiero.</p>
      <div className="chat">
        {conv.turns.map((t, i) => <div key={i} className={`msg ${t.role}`}>{t.display}</div>)}
        {busy && <div className="msg assistant">{partial || 'Pensando…'}</div>}
      </div>
      {!conv.turns.length && !busy && (
        <div className="row wrap">{prompts.map((p) => <button key={p} className="btn sm" onClick={() => send(p)}>{p}</button>)}</div>
      )}
      {err && <div className="badge critical" style={{ whiteSpace: 'normal' }}>{err}</div>}
      <textarea value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pregunta al mentor…" rows={3}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(q); } }} />
      <div className="row">
        <label className="check small"><input type="checkbox" checked={withChart} onChange={(e) => setWithChart(e.target.checked)} /> Adjuntar captura del gráfico activo</label>
        <span className="spacer" />
        {busy ? <button className="btn" onClick={() => abort.current?.abort()}>Detener</button> : <button className="btn primary" onClick={() => send(q)} disabled={!q.trim()}>Enviar</button>}
      </div>
    </div>
  );
}
