export type Side = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop';

/** Vela OHLC. `time` = inicio de la vela en segundos Unix (UTC). Precios = BID. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type InstrumentKind = 'forex' | 'metal' | 'index' | 'crypto' | 'future';

export interface Instrument {
  symbol: string;
  name: string;
  kind: InstrumentKind;
  /** Decimales para mostrar el precio. */
  digits: number;
  /** Tamaño de un pip (o de un tick en futuros). */
  pip: number;
  /** Unidades por lote (forex 100000) o valor del punto en futuros. */
  contractSize: number;
  /** Divisa de cotización: determina cómo se convierte el P&L a USD. */
  quote: 'USD' | 'JPY' | 'GBP' | 'CHF' | 'CAD' | 'EUR' | 'AUD';
  minLot: number;
  lotStep: number;
  /** Spread por defecto en pips. */
  defaultSpreadPips: number;
  /** Comisión por lote, ida y vuelta, en USD. */
  defaultCommission: number;
  /** Precio inicial para los datos sintéticos. */
  basePrice: number;
  /** Volatilidad anualizada aproximada para los datos sintéticos. */
  annualVol: number;
  /** Mercado que opera 24/7 (no se generan huecos de fin de semana). */
  allWeek?: boolean;
  /** Sólo disponible en el plan Pro (futuros/CME). */
  proOnly?: boolean;
  exchange?: string;
}

export interface BreakevenRule {
  enabled: boolean;
  /** 'R' = múltiplos del riesgo inicial, 'pips' = distancia fija. */
  mode: 'R' | 'pips';
  trigger: number;
  /** Pips por encima de la entrada (para cubrir comisión). */
  offsetPips: number;
}

export interface Order {
  id: string;
  symbol: string;
  side: Side;
  type: Exclude<OrderType, 'market'>;
  price: number;
  lots: number;
  sl?: number;
  tp?: number;
  createdAt: number;
  breakeven?: BreakevenRule;
  trailPips?: number;
  setup?: string;
}

export interface Position {
  id: string;
  symbol: string;
  side: Side;
  lots: number;
  entry: number;
  entryTime: number;
  sl?: number;
  tp?: number;
  /** SL original: define 1R. */
  initialSl?: number;
  commission: number;
  /** Máxima excursión adversa / favorable (en precio, positiva). */
  mae: number;
  mfe: number;
  breakeven?: BreakevenRule;
  beApplied?: boolean;
  trailPips?: number;
  orderType: OrderType;
  setup?: string;
}

export type CloseReason = 'sl' | 'tp' | 'be' | 'trail' | 'manual' | 'prop' | 'end';

export interface Trade {
  id: string;
  sessionId: string;
  symbol: string;
  side: Side;
  lots: number;
  entry: number;
  exit: number;
  entryTime: number;
  exitTime: number;
  initialSl?: number;
  tp?: number;
  gross: number;
  commission: number;
  /** P&L neto (bruto - comisión) en USD. */
  pnl: number;
  /** Resultado en múltiplos de R (sólo si había SL inicial). */
  r?: number;
  /** Riesgo inicial en USD. */
  risk?: number;
  mae: number;
  mfe: number;
  reason: CloseReason;
  orderType: OrderType;
  balanceAfter: number;
  setup?: string;
  /** Campos del diario. */
  notes?: string;
  tags?: string[];
  emotion?: string;
  rating?: number;
  hasShot?: boolean;
  /** Fecha real (ms) en que se registró: se usa para la retención del diario. */
  recordedAt: number;
}

export interface PropRules {
  enabled: boolean;
  name: string;
  accountSize: number;
  profitTargetPct: number;
  maxDailyLossPct: number;
  maxTotalLossPct: number;
  totalLossMode: 'static' | 'trailing';
  minTradingDays: number;
  /** Hora UTC en que empieza el "día" de trading (17:00 NY ≈ 22 UTC). */
  dayResetHourUtc: number;
}

export type PropStatus = 'active' | 'passed' | 'failed';

export interface PropState {
  status: PropStatus;
  reason?: string;
  dayKey: number;
  dayStartBalance: number;
  dayMinEquity: number;
  highWater: number;
  tradingDays: number[];
  endedAt?: number;
}

export interface CostSettings {
  /** Spread por símbolo en pips. */
  spreadPips: Record<string, number>;
  /** Comisión por lote ida y vuelta (USD). */
  commissionPerLot: Record<string, number>;
  /** Deslizamiento en pips para órdenes a mercado y stops. */
  slippagePips: number;
  /** Si SL y TP caen en la misma vela: 'conservative' = SL primero; 'path' = infiere el recorrido. */
  intrabar: 'conservative' | 'path';
}

export interface EngineState {
  balance: number;
  positions: Position[];
  orders: Order[];
  trades: Trade[];
  /** Último BID conocido por símbolo. */
  prices: Record<string, number>;
  time: number;
  peakEquity: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  minEquity: number;
  nextId: number;
  prop?: PropState;
  /** Mensajes de eventos (fills, cierres) para notificaciones. */
  events: EngineEvent[];
}

export interface EngineEvent {
  id: number;
  time: number;
  kind: 'fill' | 'close' | 'be' | 'prop' | 'info';
  text: string;
}

export interface EngineContext {
  sessionId: string;
  instruments: Record<string, Instrument>;
  costs: CostSettings;
  prop?: PropRules;
}
