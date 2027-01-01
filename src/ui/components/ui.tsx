import { useEffect, type ReactNode } from 'react';
import { useReplay } from '../../store/replay';

export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [props]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${props.wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{props.title}</h2>
          <span className="spacer" />
          <button className="btn ghost icon" onClick={props.onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

export function Seg<T extends string | number>(props: { value: T; options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={String(o.value)}
          className={o.value === props.value ? 'on' : ''}
          disabled={o.disabled}
          title={o.title}
          role="radio"
          aria-checked={o.value === props.value}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tile(props: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'pos' | 'neg' }) {
  return (
    <div className="tile">
      <div className="label">{props.label}</div>
      <div className={`value ${props.tone ?? ''}`}>{props.value}</div>
      {props.sub !== undefined && <div className="sub">{props.sub}</div>}
    </div>
  );
}

export function NumField(props: {
  label: ReactNode; value: number | undefined; onChange: (v: number | undefined) => void; step?: number; min?: number; max?: number; placeholder?: string; suffix?: string;
}) {
  return (
    <label className="field">
      <span>{props.label}{props.suffix ? <span className="muted"> ({props.suffix})</span> : null}</span>
      <input
        type="number"
        inputMode="decimal"
        value={props.value === undefined || Number.isNaN(props.value) ? '' : props.value}
        step={props.step ?? 'any'}
        min={props.min}
        max={props.max}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value === '' ? undefined : Number(e.target.value))}
      />
    </label>
  );
}

export function ProLock({ feature }: { feature: string }) {
  return <span className="lock" title={`${feature}: disponible en el plan Pro`}>🔒 Pro</span>;
}

export function Toast() {
  const toast = useReplay((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => useReplay.setState({ toast: null }), toast.kind === 'error' ? 3800 : 2600);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return <div className={`toast ${toast.kind}`} role="status">{toast.text}</div>;
}

export function Progress({ value, color }: { value: number; color?: string }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </div>
  );
}
