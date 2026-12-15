import { useMemo, useState } from 'react';
import { newId, useApp, usePlan, type DatasetMeta, type SessionMeta } from '../../store/app';
import { useReplay } from '../../store/replay';
import { INSTRUMENTS, INSTRUMENT_MAP, customInstrument } from '../../core/instruments';
import { PROP_PRESETS } from '../../core/plans';
import { parseCsv, tfLabel } from '../../core/data';
import { randomSeed } from '../../core/rng';
import { saveCandles } from '../../store/db';
import { fmtMoney, fmtPct, fmtTime } from '../../core/stats';
import type { Instrument, PropRules } from '../../core/types';
import { Modal, NumField, ProLock, Seg } from '../components/ui';

const DAY = 86400;
const toInputDate = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

export function SessionsScreen({ goto }: { goto: (s: string) => void }) {
  const allSessions = useApp((s) => s.sessions);
  const sessions = useMemo(() => allSessions.filter((x) => !x.battle), [allSessions]);
  const journal = useApp((s) => s.journal);
  const del = useApp((s) => s.deleteSession);
  const setActive = useApp((s) => s.setActiveSession);
  const plan = usePlan();
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const datasets = useApp((s) => s.datasets);
  const deleteDataset = useApp((s) => s.deleteDataset);

  const open = (id: string) => {
    setActive(id);
    goto('replay');
  };
  const remove = (s: SessionMeta) => {
    if (!confirm(`¿Eliminar la sesión "${s.name}"? Sus operaciones seguirán en el diario.`)) return;
    if (useReplay.getState().sessionId === s.id) useReplay.getState().close();
    del(s.id);
  };
  const limitReached = sessions.length >= plan.maxSessions;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Sesiones de backtesting</h1>
        <span className="spacer" />
        <button className="btn" onClick={() => setImporting(true)}>⇪ Importar datos CSV</button>
        <button className="btn primary" onClick={() => setCreating(true)} disabled={limitReached} title={limitReached ? `El plan ${plan.label} permite ${plan.maxSessions} sesiones` : ''}>
          + Nueva sesión
        </button>
      </div>
      {limitReached && <p className="badge warning">Has alcanzado el límite de {plan.maxSessions} sesiones del plan {plan.label}. Elimina alguna o cambia a Pro (sesiones ilimitadas).</p>}
      {!sessions.length && (
        <div className="card empty">
          <h2>Empieza tu primera sesión</h2>
          <p>Elige mercado, fechas y capital; opcionalmente activa un desafío de fondeo. Luego avanza vela a vela y opera como en real.</p>
          <button className="btn primary" onClick={() => setCreating(true)}>+ Nueva sesión</button>
        </div>
      )}
      <div className="cards">
        {sessions.map((s) => {
          const trades = journal.filter((t) => t.sessionId === s.id);
          const bal = s.saved?.engine.balance ?? s.startBalance;
          const net = bal - s.startBalance;
          return (
            <div key={s.id} className="card col">
              <div className="row">
                <h3 style={{ margin: 0 }} className="grow">{s.name}</h3>
                {s.prop?.enabled && <span className={`badge ${s.saved?.engine.prop?.status === 'passed' ? 'good' : s.saved?.engine.prop?.status === 'failed' ? 'critical' : 'info'}`}>
                  {s.saved?.engine.prop?.status === 'passed' ? 'Superado' : s.saved?.engine.prop?.status === 'failed' ? 'Suspendido' : 'Desafío'}
                </span>}
              </div>
              <div className="small text2">{s.symbols.join(', ')} · base {tfLabel(s.baseTf)} · {s.source.type === 'synthetic' ? 'datos sintéticos' : 'datos importados'}</div>
              <div className="small muted">Replay en: {fmtTime(s.saved?.clock ?? s.startTime)}</div>
              <div className="row">
                <span>{fmtMoney(bal)}</span>
                <span className={net >= 0 ? 'pos' : 'neg'}>{fmtMoney(net, true)} ({fmtPct(net / s.startBalance, 2, true)})</span>
                <span className="spacer" />
                <span className="muted small">{trades.length} operaciones</span>
              </div>
              <div className="row">
                <button className="btn primary grow" onClick={() => open(s.id)}>Continuar</button>
                <button className="btn danger" onClick={() => remove(s)}>Eliminar</button>
              </div>
            </div>
          );
        })}
      </div>

      <h2 style={{ marginTop: 24 }}>Datos importados</h2>
      <p className="text2 small">Importa velas o ticks desde MetaTrader, TradingView, Dukascopy, NinjaTrader u otro CSV. Se guardan sólo en este dispositivo.</p>
      {!datasets.length ? <div className="muted small">Ningún archivo importado. Mientras tanto puedes usar datos sintéticos.</div> : (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Símbolo</th><th>Nombre</th><th>Temporalidad</th><th>Velas</th><th>Desde</th><th>Hasta</th><th /></tr></thead>
            <tbody>
              {datasets.map((d) => (
                <tr key={d.id}>
                  <td>{d.symbol}</td><td>{d.name}</td><td>{tfLabel(d.tfSec)}</td><td>{d.count.toLocaleString('es')}</td>
                  <td>{fmtTime(d.from)}</td><td>{fmtTime(d.to)}</td>
                  <td><button className="btn sm danger" onClick={() => confirm('¿Borrar estos datos?') && deleteDataset(d.id)}>Borrar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewSessionModal onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); open(id); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </div>
  );
}

function NewSessionModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const plan = usePlan();
  const settings = useApp((s) => s.settings);
  const datasets = useApp((s) => s.datasets);
  const addSession = useApp((s) => s.addSession);
  const [name, setName] = useState('Mi sesión');
  const [source, setSource] = useState<'synthetic' | 'dataset'>('synthetic');
  const [symbols, setSymbols] = useState<string[]>(['EURUSD']);
  const [dsIds, setDsIds] = useState<string[]>([]);
  const [baseTf, setBaseTf] = useState(60);
  const [from, setFrom] = useState('2024-03-04');
  const [days, setDays] = useState(30);
  const [warmDays, setWarmDays] = useState(5);
  const [balance, setBalance] = useState(settings.defaultBalance);
  const [propOn, setPropOn] = useState(false);
  const [preset, setPreset] = useState(PROP_PRESETS[0].id);
  const [prop, setProp] = useState<Omit<PropRules, 'enabled' | 'accountSize'>>(PROP_PRESETS[0]);
  const [spread, setSpread] = useState<Record<string, number>>({});
  const [commission, setCommission] = useState<Record<string, number>>({});
  const [slippage, setSlippage] = useState(0);
  const [intrabar, setIntrabar] = useState<'conservative' | 'path'>('conservative');
  const [error, setError] = useState('');

  const insts: Instrument[] = useMemo(() => {
    if (source === 'synthetic') return symbols.map((s) => INSTRUMENT_MAP[s]);
    return dsIds.map((id) => datasets.find((d) => d.id === id)!.instrument);
  }, [source, symbols, dsIds, datasets]);

  const maxDays = baseTf === 1 ? 3 : 120;
  const toggleSymbol = (s: string) =>
    setSymbols((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : cur.length >= 4 ? cur : [...cur, s]));

  const create = () => {
    setError('');
    if (!insts.length) return setError('Elige al menos un mercado.');
    const id = newId('s');
    const instruments = Object.fromEntries(insts.map((i) => [i.symbol, i]));
    let startTime: number;
    let src: SessionMeta['source'];
    let realBase = baseTf;
    if (source === 'synthetic') {
      const t0 = Date.parse(`${from}T00:00:00Z`) / 1000;
      if (!Number.isFinite(t0)) return setError('Fecha no válida.');
      const d = Math.min(days, maxDays);
      src = { type: 'synthetic', seed: randomSeed(), start: t0 - warmDays * DAY, end: t0 + d * DAY };
      startTime = t0;
    } else {
      const ds = dsIds.map((x) => datasets.find((d) => d.id === x)!) as DatasetMeta[];
      realBase = Math.max(...ds.map((d) => d.tfSec));
      src = { type: 'dataset', datasets: Object.fromEntries(ds.map((d) => [d.instrument.symbol, d.id])) };
      const start = Math.max(...ds.map((d) => d.from));
      const end = Math.min(...ds.map((d) => d.to));
      const t0 = Date.parse(`${from}T00:00:00Z`) / 1000;
      startTime = Number.isFinite(t0) && t0 > start && t0 < end ? t0 : start + Math.min((end - start) * 0.2, warmDays * DAY);
    }
    const tfs = [300, 900, 3600, 14400].filter((t) => t >= realBase);
    const meta: SessionMeta = {
      id,
      name: name.trim() || 'Sesión',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      symbols: insts.map((i) => i.symbol),
      instruments,
      baseTf: realBase,
      source: src,
      startTime,
      startBalance: balance,
      costs: {
        spreadPips: Object.fromEntries(insts.map((i) => [i.symbol, spread[i.symbol] ?? i.defaultSpreadPips])),
        commissionPerLot: Object.fromEntries(insts.map((i) => [i.symbol, commission[i.symbol] ?? i.defaultCommission])),
        slippagePips: slippage,
        intrabar,
      },
      prop: propOn ? { ...prop, enabled: true, accountSize: balance } : undefined,
      defaults: {
        riskMode: 'percent', riskValue: 1, slPips: insts[0].kind === 'forex' ? 15 : 20, tpPips: insts[0].kind === 'forex' ? 30 : 40,
        breakeven: { enabled: false, mode: 'R', trigger: 1, offsetPips: 0.5 }, trailPips: 0,
      },
      layout: '1',
      panes: [{ symbol: insts[0].symbol, tf: tfs[0] ?? realBase, scripts: [], showVolume: true, showLevels: false }],
    };
    addSession(meta);
    onCreated(id);
  };

  return (
    <Modal title="Nueva sesión" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={create}>Crear y abrir</button></>}>
      <div className="col" style={{ gap: 14 }}>
        <label className="field">Nombre<input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="col">
          <h4>Datos</h4>
          <Seg value={source} onChange={setSource} options={[{ value: 'synthetic', label: 'Sintéticos (generados)' }, { value: 'dataset', label: `Importados (${datasets.length})` }]} />
          {source === 'synthetic' ? (
            <>
              <p className="small text2">Velas simuladas con sesiones, tendencias, rangos y huecos de fin de semana. Útiles para practicar ejecución; para validar una estrategia usa datos reales importados.</p>
              <div className="row wrap">
                {INSTRUMENTS.map((i) => {
                  const locked = i.proOnly && !plan.futures;
                  return (
                    <button key={i.symbol} className={`btn sm ${symbols.includes(i.symbol) ? 'active' : ''}`} disabled={locked} onClick={() => toggleSymbol(i.symbol)} title={i.name}>
                      {i.symbol}{i.exchange ? ` · ${i.exchange}` : ''}{locked ? ' 🔒' : ''}
                    </button>
                  );
                })}
              </div>
              {!plan.futures && <span className="small muted">Los futuros CME/CBOT/NYMEX/COMEX requieren el plan Pro. <ProLock feature="Futuros" /></span>}
              <div className="grid3">
                <label className="field">Datos base
                  <select value={baseTf} onChange={(e) => setBaseTf(Number(e.target.value))}>
                    <option value={60}>1 minuto</option>
                    <option value={1} disabled={!plan.secondsData}>1 segundo{plan.secondsData ? '' : ' (Pro)'}</option>
                  </select>
                </label>
                <label className="field">Inicio del replay<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                <NumField label={`Días a reproducir (máx ${maxDays})`} value={days} min={1} max={maxDays} onChange={(v) => setDays(Math.min(maxDays, v ?? 1))} />
              </div>
              <NumField label="Días de historia previa visibles" value={warmDays} min={0} max={60} onChange={(v) => setWarmDays(v ?? 0)} />
            </>
          ) : (
            <>
              {!datasets.length && <p className="text2">No hay datos importados. Usa «Importar datos CSV» en la pantalla de sesiones.</p>}
              {datasets.map((d) => {
                const locked = (d.tfSec < 60 && !plan.secondsData) || (d.instrument.proOnly && !plan.futures);
                return (
                  <label key={d.id} className="check">
                    <input type="checkbox" disabled={locked} checked={dsIds.includes(d.id)} onChange={() => setDsIds((c) => (c.includes(d.id) ? c.filter((x) => x !== d.id) : [...c, d.id]))} />
                    <span>{d.symbol} · {d.name} · {tfLabel(d.tfSec)} · {fmtTime(d.from)} → {fmtTime(d.to)}</span>
                    {locked && <ProLock feature="Datos de segundos o futuros" />}
                  </label>
                );
              })}
              <label className="field">Inicio del replay (opcional)<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            </>
          )}
        </div>
        <div className="grid2">
          <NumField label="Capital inicial (USD)" value={balance} min={100} onChange={(v) => setBalance(v ?? 10_000)} />
          <label className="field">Si SL y TP caen en la misma vela
            <select value={intrabar} onChange={(e) => setIntrabar(e.target.value as 'conservative' | 'path')}>
              <option value="conservative">Conservador: se ejecuta el SL</option>
              <option value="path">Inferir recorrido de la vela (O→L→H→C / O→H→L→C)</option>
            </select>
          </label>
        </div>
        <div className="col">
          <h4>Spreads y comisiones</h4>
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Mercado</th><th>Spread (pips)</th><th>Comisión por lote ida/vuelta (USD)</th></tr></thead>
              <tbody>
                {insts.map((i) => (
                  <tr key={i.symbol}>
                    <td>{i.symbol}</td>
                    <td><input type="number" step={0.1} value={spread[i.symbol] ?? i.defaultSpreadPips} onChange={(e) => setSpread({ ...spread, [i.symbol]: Number(e.target.value) })} /></td>
                    <td><input type="number" step={0.5} value={commission[i.symbol] ?? i.defaultCommission} onChange={(e) => setCommission({ ...commission, [i.symbol]: Number(e.target.value) })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <NumField label="Deslizamiento en órdenes a mercado y stops (pips)" value={slippage} step={0.1} min={0} onChange={(v) => setSlippage(v ?? 0)} />
        </div>
        <div className="col">
          <label className="check"><input type="checkbox" checked={propOn} onChange={(e) => setPropOn(e.target.checked)} /> <b>Simulador de empresa de fondeo</b></label>
          {propOn && (
            <>
              <label className="field">Plantilla
                <select value={preset} onChange={(e) => { setPreset(e.target.value); setProp(PROP_PRESETS.find((p) => p.id === e.target.value)!); }}>
                  {PROP_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <div className="grid3">
                <NumField label="Objetivo de beneficio" suffix="%" value={prop.profitTargetPct} step={0.5} onChange={(v) => setProp({ ...prop, profitTargetPct: v ?? 0 })} />
                <NumField label="Pérdida diaria máx." suffix="%" value={prop.maxDailyLossPct} step={0.5} onChange={(v) => setProp({ ...prop, maxDailyLossPct: v ?? 0 })} />
                <NumField label="Pérdida total máx." suffix="%" value={prop.maxTotalLossPct} step={0.5} onChange={(v) => setProp({ ...prop, maxTotalLossPct: v ?? 0 })} />
                <label className="field">Tipo de pérdida total
                  <select value={prop.totalLossMode} onChange={(e) => setProp({ ...prop, totalLossMode: e.target.value as 'static' | 'trailing' })}>
                    <option value="static">Estática (sobre el capital inicial)</option>
                    <option value="trailing">Dinámica (sigue el máximo de equity)</option>
                  </select>
                </label>
                <NumField label="Días mínimos de trading" value={prop.minTradingDays} min={0} onChange={(v) => setProp({ ...prop, minTradingDays: v ?? 0 })} />
                <NumField label="Reinicio del día (hora UTC)" value={prop.dayResetHourUtc} min={0} max={23} onChange={(v) => setProp({ ...prop, dayResetHourUtc: v ?? 0 })} />
              </div>
              <p className="small text2">Las reglas se evalúan con la peor equity dentro de cada vela. Al incumplir una regla se cierran las posiciones y la cuenta queda bloqueada.</p>
            </>
          )}
        </div>
        {error && <div className="badge critical">{error}</div>}
      </div>
    </Modal>
  );
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const plan = usePlan();
  const addDataset = useApp((s) => s.addDataset);
  const [file, setFile] = useState<File | null>(null);
  const [symbol, setSymbol] = useState('EURUSD');
  const [customSym, setCustomSym] = useState('');
  const [tz, setTz] = useState(0);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!file) return setStatus('Elige un archivo.');
    setBusy(true);
    setStatus('Leyendo…');
    try {
      const text = await file.text();
      const r = parseCsv(text, tz * 60);
      if (r.tfSec < 60 && !plan.secondsData) throw new Error('Los datos por debajo del minuto (segundos/ticks) requieren el plan Pro.');
      const sym = symbol === '__custom' ? (customSym.trim().toUpperCase() || 'CUSTOM') : symbol;
      const inst = symbol === '__custom' ? customInstrument(sym, r.candles[0].close) : INSTRUMENT_MAP[symbol];
      if (inst.proOnly && !plan.futures) throw new Error('Los futuros requieren el plan Pro.');
      const id = newId('d');
      await saveCandles(id, r.candles);
      addDataset({
        id, symbol: sym, name: file.name, tfSec: r.tfSec, count: r.candles.length, from: r.candles[0].time,
        to: r.candles[r.candles.length - 1].time, format: r.format, instrument: inst, createdAt: Date.now(),
      });
      setStatus(`✓ ${r.candles.length.toLocaleString('es')} velas de ${tfLabel(r.tfSec)} (${r.format}). ${r.warnings.join(' ')}`);
      setFile(null);
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`);
    }
    setBusy(false);
  };

  return (
    <Modal title="Importar datos" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cerrar</button><button className="btn primary" disabled={busy || !file} onClick={run}>Importar</button></>}>
      <div className="col" style={{ gap: 12 }}>
        <p className="text2 small">
          Formatos admitidos: MetaTrader (fecha, hora, O, H, L, C, V), TradingView (time, open, high, low, close), Dukascopy (Gmt time…), NinjaTrader (yyyyMMdd HHmmss), ISO o Unix, y ticks con columnas bid/ask (se convierten a velas de 1 segundo). Separador , ; o tabulador.
        </p>
        <input type="file" accept=".csv,.txt,.tsv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="grid2">
          <label className="field">Mercado (define pip, contrato y costes)
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
              {INSTRUMENTS.map((i) => <option key={i.symbol} value={i.symbol} disabled={i.proOnly && !plan.futures}>{i.symbol} — {i.name}{i.proOnly && !plan.futures ? ' (Pro)' : ''}</option>)}
              <option value="__custom">Otro (personalizado)</option>
            </select>
          </label>
          {symbol === '__custom' && <label className="field">Símbolo<input type="text" value={customSym} onChange={(e) => setCustomSym(e.target.value)} placeholder="p. ej. GER40" /></label>}
          <NumField label="Zona horaria del archivo (horas respecto a UTC)" value={tz} step={0.5} onChange={(v) => setTz(v ?? 0)} />
        </div>
        {status && <div className={`badge ${status.startsWith('Error') ? 'critical' : status.startsWith('✓') ? 'good' : 'info'}`} style={{ whiteSpace: 'normal' }}>{status}</div>}
      </div>
    </Modal>
  );
}

export { toInputDate };
