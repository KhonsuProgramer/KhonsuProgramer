/** Almacenamiento local grande (IndexedDB): datos importados y capturas del diario. */
import { createStore, del, get, set } from 'idb-keyval';
import type { Candle } from '../core/types';

const store = typeof indexedDB !== 'undefined' ? createStore('khonsu-replay', 'blobs') : undefined;

interface Packed {
  time: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
}

function pack(c: Candle[]): Packed {
  const n = c.length;
  const p: Packed = {
    time: new Float64Array(n), open: new Float64Array(n), high: new Float64Array(n),
    low: new Float64Array(n), close: new Float64Array(n), volume: new Float64Array(n),
  };
  for (let i = 0; i < n; i++) {
    p.time[i] = c[i].time; p.open[i] = c[i].open; p.high[i] = c[i].high;
    p.low[i] = c[i].low; p.close[i] = c[i].close; p.volume[i] = c[i].volume;
  }
  return p;
}

function unpack(p: Packed): Candle[] {
  const out: Candle[] = new Array(p.time.length);
  for (let i = 0; i < p.time.length; i++)
    out[i] = { time: p.time[i], open: p.open[i], high: p.high[i], low: p.low[i], close: p.close[i], volume: p.volume[i] };
  return out;
}

export async function saveCandles(id: string, candles: Candle[]): Promise<void> {
  if (!store) throw new Error('IndexedDB no disponible');
  await set(`ds:${id}`, pack(candles), store);
}

export async function loadCandles(id: string): Promise<Candle[]> {
  if (!store) throw new Error('IndexedDB no disponible');
  const p = await get<Packed>(`ds:${id}`, store);
  if (!p) throw new Error('No se encontraron los datos importados (¿se borraron?).');
  return unpack(p);
}

export async function deleteCandles(id: string): Promise<void> {
  if (store) await del(`ds:${id}`, store);
}

export async function saveShot(tradeId: string, dataUrl: string): Promise<void> {
  if (store) await set(`shot:${tradeId}`, dataUrl, store);
}

export async function loadShot(tradeId: string): Promise<string | undefined> {
  return store ? get<string>(`shot:${tradeId}`, store) : undefined;
}

export async function deleteShot(tradeId: string): Promise<void> {
  if (store) await del(`shot:${tradeId}`, store);
}
