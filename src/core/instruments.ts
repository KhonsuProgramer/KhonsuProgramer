import type { Instrument } from './types';

const fx = (
  symbol: string,
  name: string,
  quote: Instrument['quote'],
  basePrice: number,
  annualVol = 0.08,
  spread = 0.8,
): Instrument => ({
  symbol,
  name,
  kind: 'forex',
  digits: quote === 'JPY' ? 3 : 5,
  pip: quote === 'JPY' ? 0.01 : 0.0001,
  contractSize: 100_000,
  quote,
  minLot: 0.01,
  lotStep: 0.01,
  defaultSpreadPips: spread,
  defaultCommission: 7,
  basePrice,
  annualVol,
});

export const INSTRUMENTS: Instrument[] = [
  fx('EURUSD', 'Euro / Dólar', 'USD', 1.085),
  fx('GBPUSD', 'Libra / Dólar', 'USD', 1.27, 0.09, 1.0),
  fx('USDJPY', 'Dólar / Yen', 'JPY', 148.5, 0.1, 1.0),
  fx('AUDUSD', 'Dólar australiano / Dólar', 'USD', 0.66, 0.1, 1.0),
  fx('USDCAD', 'Dólar / Dólar canadiense', 'CAD', 1.35, 0.07, 1.2),
  fx('USDCHF', 'Dólar / Franco suizo', 'CHF', 0.88, 0.08, 1.2),
  fx('EURGBP', 'Euro / Libra', 'GBP', 0.855, 0.06, 1.2),
  fx('GBPJPY', 'Libra / Yen', 'JPY', 188.0, 0.12, 2.0),
  {
    symbol: 'XAUUSD', name: 'Oro / Dólar', kind: 'metal', digits: 2, pip: 0.1, contractSize: 100, quote: 'USD',
    minLot: 0.01, lotStep: 0.01, defaultSpreadPips: 2.5, defaultCommission: 7, basePrice: 2350, annualVol: 0.16,
  },
  {
    symbol: 'US30', name: 'Índice Dow 30 (CFD)', kind: 'index', digits: 1, pip: 1, contractSize: 1, quote: 'USD',
    minLot: 0.1, lotStep: 0.1, defaultSpreadPips: 2, defaultCommission: 0, basePrice: 39000, annualVol: 0.15,
  },
  {
    symbol: 'NAS100', name: 'Índice Nasdaq 100 (CFD)', kind: 'index', digits: 1, pip: 1, contractSize: 1, quote: 'USD',
    minLot: 0.1, lotStep: 0.1, defaultSpreadPips: 1.5, defaultCommission: 0, basePrice: 18000, annualVol: 0.22,
  },
  {
    symbol: 'BTCUSD', name: 'Bitcoin / Dólar', kind: 'crypto', digits: 1, pip: 1, contractSize: 1, quote: 'USD',
    minLot: 0.01, lotStep: 0.01, defaultSpreadPips: 15, defaultCommission: 0, basePrice: 65000, annualVol: 0.6,
    allWeek: true,
  },
  // Futuros CME (plan Pro). contractSize = valor del punto en USD; lots = contratos.
  {
    symbol: 'ES', name: 'E-mini S&P 500', kind: 'future', exchange: 'CME', digits: 2, pip: 0.25, contractSize: 50,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 4.5, basePrice: 5300, annualVol: 0.17, proOnly: true,
  },
  {
    symbol: 'NQ', name: 'E-mini Nasdaq 100', kind: 'future', exchange: 'CME', digits: 2, pip: 0.25, contractSize: 20,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 4.5, basePrice: 18500, annualVol: 0.23, proOnly: true,
  },
  {
    symbol: 'MES', name: 'Micro E-mini S&P 500', kind: 'future', exchange: 'CME', digits: 2, pip: 0.25, contractSize: 5,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 1.2, basePrice: 5300, annualVol: 0.17, proOnly: true,
  },
  {
    symbol: 'YM', name: 'E-mini Dow', kind: 'future', exchange: 'CBOT', digits: 0, pip: 1, contractSize: 5,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 4.5, basePrice: 39200, annualVol: 0.15, proOnly: true,
  },
  {
    symbol: 'CL', name: 'Petróleo crudo WTI', kind: 'future', exchange: 'NYMEX', digits: 2, pip: 0.01, contractSize: 1000,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 4.5, basePrice: 78, annualVol: 0.32, proOnly: true,
  },
  {
    symbol: 'GC', name: 'Oro (COMEX)', kind: 'future', exchange: 'COMEX', digits: 1, pip: 0.1, contractSize: 100,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 4.5, basePrice: 2360, annualVol: 0.16, proOnly: true,
  },
  {
    symbol: '6E', name: 'Futuro Euro FX', kind: 'future', exchange: 'CME', digits: 5, pip: 0.00005, contractSize: 125000,
    quote: 'USD', minLot: 1, lotStep: 1, defaultSpreadPips: 1, defaultCommission: 4.5, basePrice: 1.088, annualVol: 0.08, proOnly: true,
  },
];

export const INSTRUMENT_MAP: Record<string, Instrument> = Object.fromEntries(INSTRUMENTS.map((i) => [i.symbol, i]));

/** Tipos aproximados para convertir divisas de cotización a USD cuando no hay precio del par. */
const FALLBACK_USD: Record<string, number> = { USD: 1, EUR: 1.085, GBP: 1.27, AUD: 0.66 };

/** Factor para convertir 1 unidad de la divisa de cotización a USD, dado el precio del propio instrumento. */
export function quoteToUsd(inst: Instrument, price: number): number {
  if (inst.quote === 'USD') return 1;
  if (inst.symbol.startsWith('USD')) return 1 / price; // USDJPY, USDCAD, USDCHF
  if (inst.quote === 'JPY') return 1 / 150;
  return FALLBACK_USD[inst.quote] ?? 1;
}

/** Valor en USD de mover 1 unidad de precio con 1 lote. */
export function valuePerPriceUnit(inst: Instrument, price: number): number {
  return inst.contractSize * quoteToUsd(inst, price);
}

export function pipValuePerLot(inst: Instrument, price: number): number {
  return inst.pip * valuePerPriceUnit(inst, price);
}

export function fmtPrice(inst: Instrument | undefined, p: number | undefined): string {
  if (p === undefined || !Number.isFinite(p)) return '—';
  return p.toFixed(inst?.digits ?? 5);
}

export function customInstrument(symbol: string, sample: number): Instrument {
  const digits = sample >= 1000 ? 2 : sample >= 50 ? 3 : 5;
  return {
    symbol,
    name: `${symbol} (personalizado)`,
    kind: 'forex',
    digits,
    pip: sample >= 1000 ? 1 : sample >= 50 ? 0.01 : 0.0001,
    contractSize: sample >= 1000 ? 1 : 100_000,
    quote: 'USD',
    minLot: 0.01,
    lotStep: 0.01,
    defaultSpreadPips: 1,
    defaultCommission: 0,
    basePrice: sample,
    annualVol: 0.1,
  };
}
