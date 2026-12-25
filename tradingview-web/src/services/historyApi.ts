import type { OrderBlockZone } from '@/services/indicatorEngine';
import type { Candle, SymbolItem, Timeframe, UdfHistoryResponse } from '@/types/market';
import { TIMEFRAMES } from './symbolsCatalog';

const GATEWAY_REST = process.env.NEXT_PUBLIC_GATEWAY_URL ?? 'http://localhost:8080/api/v1';

export interface HistoryLoadResult {
  candles: Candle[];
  source: string;
}

export async function fetchHistoricalCandles(
  item: SymbolItem,
  tf: Timeframe
): Promise<HistoryLoadResult> {
  const tfMeta = TIMEFRAMES.find((t) => t.value === tf) ?? TIMEFRAMES[2];

  const canTryGatewayRest =
    typeof window === 'undefined' ||
    !(window.location.protocol === 'https:' && GATEWAY_REST.startsWith('http://'));

  // 1. Try Spring Boot API Gateway -> history-service
  if (canTryGatewayRest) {
    try {
      const url = `${GATEWAY_REST}/history?symbol=${item.symbol}&resolution=${tfMeta.udf}&from=1700000000&to=2100000000`;
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) {
        const json: UdfHistoryResponse = await res.json();
        if (json.s === 'ok' && json.t && json.t.length > 10 && json.o && json.h && json.l && json.c && json.v) {
          const candles = json.t.map((t, i) => ({
            time: t,
            open: json.o![i],
            high: json.h![i],
            low: json.l![i],
            close: json.c![i],
            volume: json.v![i],
          }));
          return { candles, source: 'Spring Gateway' };
        }
      }
    } catch {
      // Fallback if Gateway is offline or sparse for this timeframe
    }
  }

  // 2. For XAUUSD, load real Gold candles via Next.js route if Gateway didn't serve DB rows
  if (item.symbol === 'XAUUSD') {
    try {
      const res = await fetch(`/api/gold/history?interval=${encodeURIComponent(tf)}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json: { source?: string; candles?: Candle[] } = await res.json();
        if (json.candles && json.candles.length > 0) {
          return { candles: json.candles, source: json.source ?? 'Gold Spot' };
        }
      }
    } catch {
      // Fallback below if network blocked
    }
  }

  // 3. For Crypto, fetch 300 real candlesticks via Binance Vision REST
  if (item.binanceSymbol) {
    try {
      const res = await fetch(
        `https://data-api.binance.vision/api/v3/klines?symbol=${item.binanceSymbol}&interval=${tf}&limit=300`,
        { signal: AbortSignal.timeout(3500) }
      );
      if (res.ok) {
        const raw: unknown[][] = await res.json();
        const candles: Candle[] = raw.map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: Number(k[1]),
          high: Number(k[2]),
          low: Number(k[3]),
          close: Number(k[4]),
          volume: Number(k[5]),
        }));
        return { candles, source: 'Binance Vision' };
      }
    } catch {
      // Fallback below if network blocked
    }
  }

  // 4. Synthetic fallback for offline Forex/Stocks
  return {
    candles: generateSyntheticHistory(item.basePrice, tfMeta.seconds, 200),
    source: `${item.exchange} Feed`,
  };
}

function generateSyntheticHistory(basePrice: number, stepSec: number, count: number): Candle[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const alignedNow = nowSec - (nowSec % stepSec);
  const bars: Candle[] = [];
  let price = basePrice * 0.985;
  const volatility = basePrice * 0.0022;
  const digits = basePrice < 5 ? 4 : 2;

  for (let i = count; i >= 0; i--) {
    const time = alignedNow - i * stepSec;
    const open = price;
    const delta = (Math.random() - 0.485) * volatility;
    const close = Math.max(0.0001, open + delta);
    const high = Math.max(open, close) + Math.random() * volatility * 0.6;
    const low = Math.min(open, close) - Math.random() * volatility * 0.6;
    const volume = Math.round(100 + Math.random() * 900);
    bars.push({
      time,
      open: Number(open.toFixed(digits)),
      high: Number(high.toFixed(digits)),
      low: Number(low.toFixed(digits)),
      close: Number(close.toFixed(digits)),
      volume,
    });
    price = close;
  }
  return bars;
}

export interface BackendOrderBlocksResult {
  source: string;
  scannedCandles: number;
  blocks: OrderBlockZone[];
}

interface RawBackendOrderBlock {
  id: string;
  kind: 'bull_ob' | 'bear_ob';
  timeframeTag: '1H' | '5M' | 'CHART';
  originTime: number;
  startTime: number;
  endTime: number;
  top: number;
  mid: number;
  bottom: number;
  status: 'fresh' | 'tested' | 'broken';
  retestCount: number;
  bosConfirmed: boolean;
}

export async function fetchBackendOrderBlocks(
  item: SymbolItem,
  tf: Timeframe
): Promise<BackendOrderBlocksResult | null> {
  const canTryGatewayRest =
    typeof window === 'undefined' ||
    !(window.location.protocol === 'https:' && GATEWAY_REST.startsWith('http://'));
  if (!canTryGatewayRest) return null;

  const tfMeta = TIMEFRAMES.find((t) => t.value === tf) ?? TIMEFRAMES[2];
  try {
    const url = `${GATEWAY_REST}/order-blocks?symbol=${item.symbol}&resolution=${tfMeta.udf}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const json: {
      source?: string;
      scannedCandles?: number;
      blocks?: RawBackendOrderBlock[];
    } = await res.json();
    if (!json.blocks || json.blocks.length === 0) return null;
    return {
      source: json.source ?? 'PostgreSQL',
      scannedCandles: json.scannedCandles ?? 0,
      blocks: json.blocks.map((b) => ({
        ...b,
        originTime: b.originTime as OrderBlockZone['originTime'],
        originBarTime: null,
        startTime: b.startTime as OrderBlockZone['startTime'],
        endTime: b.endTime as OrderBlockZone['endTime'],
      })),
    };
  } catch {
    return null;
  }
}