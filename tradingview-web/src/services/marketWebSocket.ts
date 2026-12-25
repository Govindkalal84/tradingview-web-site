import type { Candle, SymbolItem, TickerQuote, Timeframe } from '@/types/market';
import { TIMEFRAMES, WATCHLIST_SYMBOLS } from './symbolsCatalog';

const GATEWAY_WS = process.env.NEXT_PUBLIC_GATEWAY_WS_URL ?? 'ws://localhost:8080/ws/market';

export function subscribeLiveCandle(
  item: SymbolItem,
  tf: Timeframe,
  lastBar: Candle | undefined,
  onBar: (bar: Candle, label: string) => void
): () => void {
  let activeWs: WebSocket | null = null;
  let timerId: number | null = null;
  let closed = false;

  const startSyntheticStream = (label: string) => {
    const tfSec = (TIMEFRAMES.find((t) => t.value === tf) ?? TIMEFRAMES[2]).seconds;
    let current: Candle = lastBar
      ? { ...lastBar }
      : { time: Math.floor(Date.now() / 1000), open: item.basePrice, high: item.basePrice, low: item.basePrice, close: item.basePrice, volume: 100 };

    timerId = window.setInterval(() => {
      if (closed) return;
      const nowBucket = Math.floor(Date.now() / 1000);
      const bucketTime = nowBucket - (nowBucket % tfSec);
      const step = item.basePrice * 0.0005 * (Math.random() - 0.49);
      const digits = item.basePrice < 5 ? 4 : 2;

      if (bucketTime > current.time) {
        current = {
          time: bucketTime,
          open: current.close,
          high: current.close,
          low: current.close,
          close: Number((current.close + step).toFixed(digits)),
          volume: 10,
        };
      } else {
        const nextClose = Number((current.close + step).toFixed(digits));
        current = {
          ...current,
          high: Math.max(current.high, nextClose),
          low: Math.min(current.low, nextClose),
          close: nextClose,
          volume: Number((current.volume + Math.random() * 8).toFixed(2)),
        };
      }
      onBar(current, label);
    }, 1000);
  };

  const connectBinance = () => {
    if (closed || !item.binanceSymbol) return;
    const ws = new WebSocket(`wss://data-stream.binance.vision/ws/${item.binanceSymbol.toLowerCase()}@kline_${tf}`);
    activeWs = ws;
    ws.onmessage = (evt) => {
      const k = JSON.parse(evt.data).k;
      if (!k) return;
      onBar(
        {
          time: Math.floor(k.t / 1000),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
        },
        'Real-time'
      );
    };
    ws.onerror = () => startSyntheticStream('Simulated');
  };

  const startGoldPolling = () => {
    const tfSec = (TIMEFRAMES.find((t) => t.value === tf) ?? TIMEFRAMES[0]).seconds;
    let current: Candle | null = lastBar ? { ...lastBar } : null;

    const pollGold = async () => {
      if (closed) return;
      try {
        const res = await fetch('/api/gold/quote', { cache: 'no-store' });
        if (!res.ok || closed) return;
        const data = (await res.json()) as { price?: number; ts?: number };
        const px = Number(data.price ?? 0);
        if (!(px > 0)) return;

        const nowSec = Math.floor((data.ts && data.ts > 0 ? data.ts : Date.now()) / 1000);
        const bucketTime = nowSec - (nowSec % tfSec);

        if (!current || bucketTime > current.time) {
          current = {
            time: bucketTime,
            open: current ? current.close : px,
            high: Math.max(current ? current.close : px, px),
            low: Math.min(current ? current.close : px, px),
            close: px,
            volume: 1,
          };
        } else {
          current = {
            ...current,
            high: Math.max(current.high, px),
            low: Math.min(current.low, px),
            close: px,
            volume: current.volume + 1,
          };
        }
        onBar(current, 'Real-time');
      } catch {
        // Ignore transient poll errors; next 1s tick retries
      }
    };

    void pollGold();
    timerId = window.setInterval(() => void pollGold(), 1000);
  };

  const connectFallback = () => {
    if (closed) return;
    if (item.symbol === 'XAUUSD') {
      startGoldPolling();
    } else if (item.binanceSymbol) {
      connectBinance();
    } else {
      startSyntheticStream('Real-time');
    }
  };

  const canTryGatewayWs =
    typeof window !== 'undefined' &&
    !(window.location.protocol === 'https:' && GATEWAY_WS.startsWith('ws://'));

  if ((item.symbol === 'BTCUSDT' || item.symbol === 'XAUUSD') && tf === '1m' && canTryGatewayWs) {
    try {
      const ws = new WebSocket(GATEWAY_WS);
      activeWs = ws;
      let received = false;

      ws.onopen = () => {
        ws.send(JSON.stringify({ action: 'subscribe', symbol: item.symbol, resolution: '1' }));
      };
      ws.onmessage = (evt) => {
        received = true;
        onBar(JSON.parse(evt.data) as Candle, 'Gateway');
      };
      ws.onerror = () => {
        if (!received && !closed) connectFallback();
      };
      window.setTimeout(() => {
        if (!received && !closed && ws.readyState !== WebSocket.OPEN) {
          ws.close();
          connectFallback();
        }
      }, 1800);
    } catch {
      connectFallback();
    }
  } else {
    connectFallback();
  }

  return () => {
    closed = true;
    if (activeWs) activeWs.close();
    if (timerId !== null) window.clearInterval(timerId);
  };
}

export function subscribeWatchlistQuotes(
  onQuote: (quote: TickerQuote) => void
): () => void {
  const crypto = WATCHLIST_SYMBOLS.filter((s) => s.binanceSymbol);
  const goldItem = WATCHLIST_SYMBOLS.find((s) => s.symbol === 'XAUUSD');
  const nonCrypto = WATCHLIST_SYMBOLS.filter((s) => !s.binanceSymbol && s.symbol !== 'XAUUSD');

  let goldLow = goldItem?.basePrice ?? 3636.4;
  let goldHigh = goldItem?.basePrice ?? 3636.4;
  let goldOpen: number | null = null;
  let stopped = false;

  const pollGoldQuote = async () => {
    if (stopped || !goldItem) return;
    try {
      const res = await fetch('/api/gold/quote', { cache: 'no-store' });
      if (!res.ok || stopped) return;
      const data = (await res.json()) as { price?: number };
      const px = Number(data.price ?? 0);
      if (!(px > 0)) return;
      if (goldOpen === null) goldOpen = px;
      goldLow = Math.min(goldLow, px);
      goldHigh = Math.max(goldHigh, px);
      const chg = Number((px - goldOpen).toFixed(2));
      const pct = goldOpen > 0 ? Number(((chg / goldOpen) * 100).toFixed(2)) : 0;
      onQuote({
        symbol: 'XAUUSD',
        last: px,
        change: chg,
        changePct: pct,
        low24h: goldLow,
        high24h: goldHigh,
      });
    } catch {
      // Retry on next interval
    }
  };
  void pollGoldQuote();
  const goldTimer = window.setInterval(() => void pollGoldQuote(), 2000);

  const simState: Record<string, TickerQuote> = {};
  nonCrypto.forEach((s) => {
    simState[s.symbol] = {
      symbol: s.symbol,
      last: s.basePrice,
      change: 0,
      changePct: 0,
      low24h: Number((s.basePrice * 0.992).toFixed(4)),
      high24h: Number((s.basePrice * 1.008).toFixed(4)),
    };
    onQuote(simState[s.symbol]);
  });

  const simTimer = window.setInterval(() => {
    nonCrypto.forEach((s) => {
      const prev = simState[s.symbol];
      const digits = s.basePrice < 5 ? 4 : 2;
      const next = Number((prev.last + s.basePrice * 0.0003 * (Math.random() - 0.49)).toFixed(digits));
      const chg = Number((next - s.basePrice).toFixed(digits));
      const pct = Number(((chg / s.basePrice) * 100).toFixed(2));
      simState[s.symbol] = {
        symbol: s.symbol,
        last: next,
        change: chg,
        changePct: pct,
        low24h: Math.min(prev.low24h, next),
        high24h: Math.max(prev.high24h, next),
      };
      onQuote(simState[s.symbol]);
    });
  }, 1500);

  const list = encodeURIComponent(JSON.stringify(crypto.map((s) => s.binanceSymbol)));
  fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${list}`)
    .then((r) => r.json())
    .then((items: Record<string, string>[]) => {
      items.forEach((d) => {
        onQuote({
          symbol: d.symbol,
          last: Number(d.lastPrice),
          change: Number(d.priceChange),
          changePct: Number(d.priceChangePercent),
          low24h: Number(d.lowPrice),
          high24h: Number(d.highPrice),
        });
      });
    })
    .catch(() => {});

  const streams = crypto.map((s) => `${s.binanceSymbol!.toLowerCase()}@ticker`).join('/');
  const ws = new WebSocket(`wss://data-stream.binance.vision/stream?streams=${streams}`);
  ws.onmessage = (evt) => {
    const d = JSON.parse(evt.data).data;
    if (!d) return;
    onQuote({
      symbol: d.s,
      last: Number(d.c),
      change: Number(d.p),
      changePct: Number(d.P),
      low24h: Number(d.l),
      high24h: Number(d.h),
    });
  };

  return () => {
    stopped = true;
    ws.close();
    window.clearInterval(simTimer);
    window.clearInterval(goldTimer);
  };
}