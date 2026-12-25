import { NextRequest, NextResponse } from 'next/server';
import type { Candle } from '@/types/market';

const YAHOO_RANGE_MAP: Record<string, { interval: string; range: string }> = {
  '1m': { interval: '1m', range: '5d' },
  '5m': { interval: '5m', range: '5d' },
  '15m': { interval: '15m', range: '1mo' },
  '30m': { interval: '30m', range: '1mo' },
  '1h': { interval: '60m', range: '3mo' },
  '1d': { interval: '1d', range: '2y' },
  '1w': { interval: '1wk', range: '5y' },
  '1M': { interval: '1mo', range: '10y' },
};

const round2 = (n: number) => Math.round(n * 100) / 100;

async function fetchYahooGold(tf: string): Promise<Candle[]> {
  const cfg = YAHOO_RANGE_MAP[tf];
  if (!cfg) return [];

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${cfg.interval}&range=${cfg.range}`;
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return [];

  const data = await res.json();
  const result = data?.chart?.result?.[0];
  const timestamps: number[] = result?.timestamp ?? [];
  const quote = result?.indicators?.quote?.[0];
  if (!timestamps.length || !quote) return [];

  const candles: Candle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    if (t == null || o == null || h == null || l == null || c == null) continue;
    candles.push({
      time: t,
      open: round2(Number(o)),
      high: round2(Number(h)),
      low: round2(Number(l)),
      close: round2(Number(c)),
      volume: Number(quote.volume?.[i] ?? 0),
    });
  }
  return candles;
}

async function fetchPaxgFallback(tf: string): Promise<Candle[]> {
  const res = await fetch(
    `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(tf)}&limit=300`,
    { cache: 'no-store', signal: AbortSignal.timeout(4000) }
  );
  if (!res.ok) return [];
  const raw: unknown[][] = await res.json();
  return raw.map((k) => ({
    time: Math.floor(Number(k[0]) / 1000),
    open: round2(Number(k[1])),
    high: round2(Number(k[2])),
    low: round2(Number(k[3])),
    close: round2(Number(k[4])),
    volume: Number(k[5]),
  }));
}

export async function GET(request: NextRequest) {
  const tf = request.nextUrl.searchParams.get('interval') ?? '1m';

  try {
    const yahooBars = await fetchYahooGold(tf);
    if (yahooBars.length >= 20) {
      return NextResponse.json(
        { source: 'Gold Spot (GC=F)', candles: yahooBars },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const paxgBars = await fetchPaxgFallback(tf);
    if (paxgBars.length > 0) {
      return NextResponse.json(
        { source: 'Binance PAXGUSDT', candles: paxgBars },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
  } catch {
    // Fall through to error status
  }

  return NextResponse.json({ source: 'Unavailable', candles: [] }, { status: 502 });
}
