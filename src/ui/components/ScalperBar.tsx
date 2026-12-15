import { useApp } from '../../store/app';
import { useReplay } from '../../store/replay';
import { spreadOf } from '../../core/engine';
import { quickOrder } from '../actions';

/** Botonera de un clic sobre el gráfico activo (modo scalper). */
export function ScalperBar({ symbol }: { symbol: string }) {
  const bid = useReplay((s) => s.engine?.prices[symbol]);
  const ctx = useReplay((s) => s.ctx);
  const preset = useApp((s) => s.settings.scalper);
  const setSettings = useApp((s) => s.setSettings);
  if (bid === undefined || !ctx) return null;
  const inst = ctx.instruments[symbol];
  const ask = bid + spreadOf(ctx, symbol);
  return (
    <div className="scalp-bar" onPointerDown={(e) => e.stopPropagation()}>
      <button className="btn sell" onClick={() => quickOrder('sell', symbol)} title="Vender (S)">
        VENDER<b>{bid.toFixed(inst.digits)}</b>
      </button>
      <div className="col" style={{ gap: 2, width: 70 }}>
        <input
          type="number"
          aria-label={preset.riskMode === 'lots' ? 'Lotes' : '% de riesgo'}
          value={preset.value}
          step={preset.riskMode === 'lots' ? inst.lotStep : 0.1}
          onChange={(e) => setSettings({ scalper: { ...preset, value: Number(e.target.value) } })}
          style={{ minHeight: 24, padding: '2px 4px', textAlign: 'center' }}
        />
        <span className="muted small" style={{ textAlign: 'center' }}>{preset.riskMode === 'lots' ? 'lotes' : '% riesgo'}</span>
      </div>
      <button className="btn buy" onClick={() => quickOrder('buy', symbol)} title="Comprar (B)">
        COMPRAR<b>{ask.toFixed(inst.digits)}</b>
      </button>
      <div className="col" style={{ gap: 2 }}>
        <button className="btn sm" onClick={() => useReplay.getState().closeAll(symbol)} title="Cerrar todo (X)">Cerrar</button>
        <button className="btn sm" onClick={() => useReplay.getState().breakeven()} title="Breakeven (E)">BE</button>
      </div>
    </div>
  );
}
