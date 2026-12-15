import { useEffect, useMemo, useState } from 'react';
import { useApp, usePlan } from '../../store/app';
import { loadShot } from '../../store/db';
import { fmtDuration, fmtMoney, fmtTime } from '../../core/stats';
import { fmtPrice } from '../../core/instruments';
import type { Trade } from '../../core/types';
import { JOURNAL_NAME } from '../../config';
import { Modal } from '../components/ui';

const EMOTIONS = ['Tranquilo', 'Confiado', 'Ansioso', 'Impaciente', 'Miedo', 'Codicia', 'Frustrado', 'Venganza'];
const REASONS: Record<Trade['reason'], string> = { sl: 'SL', tp: 'TP', be: 'BE', trail: 'Trailing', manual: 'Manual', prop: 'Regla fondeo', end: 'Fin' };

export function JournalScreen() {
  const journal = useApp((s) => s.journal);
  const sessions = useApp((s) => s.sessions);
  const plan = usePlan();
  const [session, setSession] = useState('all');
  const [symbol, setSymbol] = useState('all');
  const [result, setResult] = useState<'all' | 'win' | 'loss'>('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Trade | null>(null);

  const symbols = [...new Set(journal.map((t) => t.symbol))];
  const rows = useMemo(
    () =>
      journal
        .filter((t) => session === 'all' || t.sessionId === session)
        .filter((t) => symbol === 'all' || t.symbol === symbol)
        .filter((t) => result === 'all' || (result === 'win' ? t.pnl > 0 : t.pnl < 0))
        .filter((t) => !q || `${t.notes ?? ''} ${t.setup ?? ''} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.exitTime - a.exitTime),
    [journal, session, symbol, result, q],
  );
  const sname = (id: string) => sessions.find((s) => s.id === id)?.name ?? '(sesión eliminada)';
  const hidden = (t: Trade) => !!sessions.find((s) => s.id === t.sessionId)?.battle;

  const exportCsv = () => {
    const head = ['sesion', 'simbolo', 'lado', 'lotes', 'entrada', 'salida', 'hora_entrada', 'hora_salida', 'pnl', 'comision', 'r', 'motivo', 'setup', 'emocion', 'notas'];
    const lines = rows.map((t) => [sname(t.sessionId), t.symbol, t.side, t.lots, t.entry, t.exit, fmtTime(t.entryTime), fmtTime(t.exitTime), t.pnl.toFixed(2), t.commission.toFixed(2), t.r?.toFixed(3) ?? '', t.reason, t.setup ?? '', t.emotion ?? '', (t.notes ?? '').replace(/[\n,]/g, ' ')].join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'diario-operaciones.csv';
    a.click();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>{JOURNAL_NAME}</h1>
        <span className="badge info">{Number.isFinite(plan.journalRetentionDays) ? 'Historial de 6 meses (Intermediate)' : 'Historial indefinido (Pro)'}</span>
        <span className="spacer" />
        <button className="btn" onClick={exportCsv} disabled={!rows.length}>Exportar CSV</button>
      </div>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <select value={session} onChange={(e) => setSession(e.target.value)} style={{ width: 'auto' }}>
          <option value="all">Todas las sesiones</option>
          {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)} style={{ width: 'auto' }}>
          <option value="all">Todos los mercados</option>
          {symbols.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select value={result} onChange={(e) => setResult(e.target.value as typeof result)} style={{ width: 'auto' }}>
          <option value="all">Ganadoras y perdedoras</option><option value="win">Ganadoras</option><option value="loss">Perdedoras</option>
        </select>
        <input type="text" placeholder="Buscar en notas, setup, etiquetas…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />
        <span className="muted small">{rows.length} operaciones</span>
      </div>
      {!rows.length ? <div className="card empty">Aún no hay operaciones. Se registran automáticamente al cerrar posiciones en el replay.</div> : (
        <div className="table-wrap" style={{ maxHeight: '70vh' }}>
          <table className="tbl">
            <thead><tr><th>Cierre</th><th>Mercado</th><th>Lado</th><th>Lotes</th><th>Entrada</th><th>Salida</th><th>Duración</th><th>Motivo</th><th>R</th><th>P&L</th><th>Setup</th><th>📝</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="click" onClick={() => setSel(t)}>
                  <td>{hidden(t) ? 'Batalla' : fmtTime(t.exitTime)}</td>
                  <td>{t.symbol}</td>
                  <td className={t.side === 'buy' ? 'pos' : 'neg'}>{t.side === 'buy' ? 'Compra' : 'Venta'}</td>
                  <td>{t.lots}</td>
                  <td className="mono">{t.entry.toFixed(5).replace(/0+$/, '')}</td>
                  <td className="mono">{t.exit.toFixed(5).replace(/0+$/, '')}</td>
                  <td>{fmtDuration(t.exitTime - t.entryTime)}</td>
                  <td>{REASONS[t.reason]}</td>
                  <td>{t.r !== undefined ? t.r.toFixed(2) : '—'}</td>
                  <td className={t.pnl >= 0 ? 'pos' : 'neg'}>{fmtMoney(t.pnl, true)}</td>
                  <td>{t.setup ?? ''}</td>
                  <td>{t.notes || t.hasShot ? '●' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sel && <TradeDetail trade={journal.find((t) => t.id === sel.id) ?? sel} sessionName={sname(sel.sessionId)} onClose={() => setSel(null)} />}
    </div>
  );
}

function TradeDetail({ trade: t, sessionName, onClose }: { trade: Trade; sessionName: string; onClose: () => void }) {
  const update = useApp((s) => s.updateTrade);
  const del = useApp((s) => s.deleteTrade);
  const inst = useApp((s) => s.sessions.find((x) => x.id === t.sessionId)?.instruments[t.symbol]);
  const [shot, setShot] = useState<string>();
  const [tags, setTags] = useState((t.tags ?? []).join(', '));
  useEffect(() => {
    if (t.hasShot) loadShot(t.id).then(setShot);
  }, [t.id, t.hasShot]);
  const pips = inst ? (Math.abs(t.exit - t.entry) / inst.pip) * Math.sign(t.side === 'buy' ? t.exit - t.entry : t.entry - t.exit) : undefined;
  return (
    <Modal title={`${t.side === 'buy' ? 'Compra' : 'Venta'} ${t.symbol} · ${fmtMoney(t.pnl, true)}`} onClose={onClose} wide footer={
      <><button className="btn danger" onClick={() => { if (confirm('¿Eliminar esta operación del diario?')) { del(t.id); onClose(); } }}>Eliminar</button>
        <span className="spacer" /><button className="btn primary" onClick={onClose}>Hecho</button></>
    }>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="col">
          <div className="kv"><span>Sesión</span><span>{sessionName}</span></div>
          <div className="kv"><span>Entrada</span><span className="mono">{fmtPrice(inst, t.entry)} · {fmtTime(t.entryTime, true)}</span></div>
          <div className="kv"><span>Salida</span><span className="mono">{fmtPrice(inst, t.exit)} · {fmtTime(t.exitTime, true)}</span></div>
          <div className="kv"><span>SL inicial / TP</span><span className="mono">{fmtPrice(inst, t.initialSl)} / {fmtPrice(inst, t.tp)}</span></div>
          <div className="kv"><span>Lotes</span><span>{t.lots}</span></div>
          <div className="kv"><span>Pips</span><span>{pips !== undefined ? pips.toFixed(1) : '—'}</span></div>
          <div className="kv"><span>Bruto / comisión</span><span>{fmtMoney(t.gross, true)} / {fmtMoney(-t.commission)}</span></div>
          <div className="kv"><span>Riesgo / R</span><span>{t.risk ? fmtMoney(t.risk) : '—'} / {t.r?.toFixed(2) ?? '—'}</span></div>
          <div className="kv"><span>MAE / MFE (pips)</span><span>{inst ? `${(t.mae / inst.pip).toFixed(1)} / ${(t.mfe / inst.pip).toFixed(1)}` : '—'}</span></div>
          <div className="kv"><span>Motivo de cierre</span><span>{REASONS[t.reason]}</span></div>
          {shot && <img className="shot" src={shot} alt="Captura del gráfico" />}
        </div>
        <div className="col">
          <label className="field">Setup<input type="text" value={t.setup ?? ''} onChange={(e) => update(t.id, { setup: e.target.value })} /></label>
          <label className="field">Emoción
            <select value={t.emotion ?? ''} onChange={(e) => update(t.id, { emotion: e.target.value || undefined })}>
              <option value="">—</option>{EMOTIONS.map((e) => <option key={e}>{e}</option>)}
            </select>
          </label>
          <div className="field"><span className="small text2">Calidad de la ejecución</span>
            <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={(t.rating ?? 0) >= n ? 'on' : ''} onClick={() => update(t.id, { rating: n })} aria-label={`${n} estrellas`}>★</button>)}</div>
          </div>
          <label className="field">Etiquetas (separadas por comas)
            <input type="text" value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => update(t.id, { tags: tags.split(',').map((x) => x.trim()).filter(Boolean) })} />
          </label>
          <label className="field">Notas<textarea value={t.notes ?? ''} rows={7} onChange={(e) => update(t.id, { notes: e.target.value })} placeholder="¿Por qué entraste? ¿Seguiste tu plan? ¿Qué harías distinto?" /></label>
        </div>
      </div>
    </Modal>
  );
}
