import type { SeriesMarker, Time, UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '@/types/market';

export interface LinePoint {
  time: UTCTimestamp;
  value: number;
  color?: string;
}

export interface FvgZone {
  id: string;
  direction: 'bullish' | 'bearish';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  top: number;
  bottom: number;
}

export interface SupplyDemandZone {
  id: string;
  kind: 'prev_buy' | 'prev_sell';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  top: number;
  bottom: number;
  active: boolean;
}

export function toHeikinAshi(bars: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const haOpen = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(b.high, haOpen, haClose);
    const haLow = Math.min(b.low, haOpen, haClose);
    out.push({
      time: b.time,
      open: Number(haOpen.toFixed(4)),
      high: Number(haHigh.toFixed(4)),
      low: Number(haLow.toFixed(4)),
      close: Number(haClose.toFixed(4)),
      volume: b.volume,
    });
  }
  return out;
}

export function calcSMA(bars: Candle[], period = 20): LinePoint[] {
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) {
      out.push({
        time: bars[i].time as UTCTimestamp,
        value: Number((sum / period).toFixed(4)),
      });
    }
  }
  return out;
}

export function calcEMA(bars: Candle[], period = 20): LinePoint[] {
  const out: LinePoint[] = [];
  if (bars.length < period) return out;
  const k = 2 / (period + 1);
  let prev = bars.slice(0, period).reduce((s, b) => s + b.close, 0) / period;
  for (let i = period - 1; i < bars.length; i++) {
    if (i > period - 1) {
      prev = bars[i].close * k + prev * (1 - k);
    }
    out.push({
      time: bars[i].time as UTCTimestamp,
      value: Number(prev.toFixed(4)),
    });
  }
  return out;
}

export function calcBollinger(
  bars: Candle[],
  period = 20,
  mult = 2
): { upper: LinePoint[]; basis: LinePoint[]; lower: LinePoint[] } {
  const upper: LinePoint[] = [];
  const basis: LinePoint[] = [];
  const lower: LinePoint[] = [];

  for (let i = period - 1; i < bars.length; i++) {
    const slice = bars.slice(i - period + 1, i + 1);
    const mean = slice.reduce((s, b) => s + b.close, 0) / period;
    const variance = slice.reduce((s, b) => s + (b.close - mean) ** 2, 0) / period;
    const std = Math.sqrt(variance);
    const t = bars[i].time as UTCTimestamp;
    basis.push({ time: t, value: Number(mean.toFixed(4)) });
    upper.push({ time: t, value: Number((mean + mult * std).toFixed(4)) });
    lower.push({ time: t, value: Number((mean - mult * std).toFixed(4)) });
  }
  return { upper, basis, lower };
}

export function calcRSI(bars: Candle[], period = 14): LinePoint[] {
  const out: LinePoint[] = [];
  if (bars.length <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;

  const toRsi = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out.push({ time: bars[period].time as UTCTimestamp, value: Number(toRsi(avgGain, avgLoss).toFixed(2)) });

  for (let i = period + 1; i < bars.length; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out.push({ time: bars[i].time as UTCTimestamp, value: Number(toRsi(avgGain, avgLoss).toFixed(2)) });
  }
  return out;
}

export function detectFairValueGaps(bars: Candle[]): FvgZone[] {
  const zones: FvgZone[] = [];
  if (bars.length < 5) return zones;
  const endTime = bars[bars.length - 1].time as UTCTimestamp;

  for (let i = 2; i < bars.length; i++) {
    const c1 = bars[i - 2];
    const c3 = bars[i];
    if (c3.low > c1.high) {
      zones.push({
        id: `fvg_bull_${c1.time}`,
        direction: 'bullish',
        startTime: c1.time as UTCTimestamp,
        endTime,
        top: c3.low,
        bottom: c1.high,
      });
    } else if (c3.high < c1.low) {
      zones.push({
        id: `fvg_bear_${c1.time}`,
        direction: 'bearish',
        startTime: c1.time as UTCTimestamp,
        endTime,
        top: c1.low,
        bottom: c3.high,
      });
    }
  }
  return zones.slice(-10);
}

function calcATR(bars: Candle[], period = 14): number[] {
  const atr = new Array<number>(bars.length).fill(0);
  if (bars.length <= period) return atr;

  let trSum = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
    if (i <= period) {
      trSum += tr;
      if (i === period) atr[i] = trSum / period;
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
    }
  }
  return atr;
}

function calcAvgVolume(bars: Candle[], period = 20): number[] {
  const avg = new Array<number>(bars.length).fill(0);
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].volume;
    if (i >= period) sum -= bars[i - period].volume;
    avg[i] = i >= period - 1 ? sum / period : sum / (i + 1);
  }
  return avg;
}

function calcEmaValues(bars: Candle[], period = 20): number[] {
  const out = new Array<number>(bars.length).fill(0);
  if (bars.length === 0) return out;
  const k = 2 / (period + 1);
  let ema = bars[0].close;
  out[0] = ema;
  for (let i = 1; i < bars.length; i++) {
    ema = bars[i].close * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Non-repainting Supertrend (ATR 10, Multiplier 3).
 * Markers are emitted only on closed candles when trend flips.
 */
export function calcSupertrend(
  bars: Candle[],
  period = 10,
  multiplier = 3
): { line: LinePoint[]; markers: SeriesMarker<Time>[] } {
  const line: LinePoint[] = [];
  const markers: SeriesMarker<Time>[] = [];
  if (bars.length <= period + 2) return { line, markers };

  const atr = calcATR(bars, period);
  let finalUpper = 0;
  let finalLower = 0;
  let trend: 1 | -1 = 1;

  for (let i = period; i < bars.length; i++) {
    const b = bars[i];
    const hl2 = (b.high + b.low) / 2;
    const basicUpper = hl2 + multiplier * atr[i];
    const basicLower = hl2 - multiplier * atr[i];

    if (i === period) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trend = b.close >= hl2 ? 1 : -1;
    } else {
      const prevClose = bars[i - 1].close;
      finalUpper = basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
      finalLower = basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;

      const prevTrend: 1 | -1 = trend;
      if (prevTrend === 1 && b.close < finalLower) trend = -1;
      else if (prevTrend === -1 && b.close > finalUpper) trend = 1;

      if (i < bars.length - 1 && trend !== prevTrend) {
        markers.push(
          trend === 1
            ? {
                time: b.time as UTCTimestamp,
                position: 'belowBar',
                color: '#089981',
                shape: 'arrowUp',
                text: 'ST BUY',
              }
            : {
                time: b.time as UTCTimestamp,
                position: 'aboveBar',
                color: '#f23645',
                shape: 'arrowDown',
                text: 'ST SELL',
              }
        );
      }
    }

    line.push({
      time: b.time as UTCTimestamp,
      value: Number((trend === 1 ? finalLower : finalUpper).toFixed(4)),
      color: trend === 1 ? '#089981' : '#f23645',
    });
  }

  return { line, markers };
}

/**
 * Detects real institutional/high-conviction buying & selling on closed candles
 * using candle body dominance, close strength, EMA(20) trend alignment, and volume spike.
 */
export function detectActualBuySell(bars: Candle[]): {
  markers: SeriesMarker<Time>[];
  summary: string | null;
} {
  const markers: SeriesMarker<Time>[] = [];
  if (bars.length < 25) return { markers, summary: null };

  const avgVol = calcAvgVolume(bars, 20);
  const ema20 = calcEmaValues(bars, 20);
  let lastSignalIdx = -10;
  let lastLabel: string | null = null;

  for (let i = 20; i < bars.length - 1; i++) {
    const b = bars[i];
    const range = b.high - b.low;
    if (range <= 0) continue;

    const body = Math.abs(b.close - b.open);
    const bodyRatio = body / range;
    const closePos = (b.close - b.low) / range;
    const volRatio = avgVol[i] > 0 ? b.volume / avgVol[i] : 1;

    if (i - lastSignalIdx < 3) continue;

    const isActualBuy =
      b.close > b.open &&
      bodyRatio >= 0.55 &&
      closePos >= 0.72 &&
      volRatio >= 1.3 &&
      b.close > ema20[i];

    const isActualSell =
      b.close < b.open &&
      bodyRatio >= 0.55 &&
      closePos <= 0.28 &&
      volRatio >= 1.3 &&
      b.close < ema20[i];

    if (isActualBuy) {
      lastSignalIdx = i;
      lastLabel = 'REAL BUY';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'belowBar',
        color: '#089981',
        shape: 'arrowUp',
        text: 'REAL BUY',
      });
    } else if (isActualSell) {
      lastSignalIdx = i;
      lastLabel = 'REAL SELL';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'aboveBar',
        color: '#f23645',
        shape: 'arrowDown',
        text: 'REAL SELL',
      });
    }
  }

  return { markers, summary: lastLabel };
}

/**
 * Detects fake breakouts (Fake Buy / Bull Trap) and fake breakdowns (Fake Sell / Bear Trap)
 * on closed candles by checking swept 15-bar highs/lows that fail to hold and reject.
 */
export function detectFakeBuySell(bars: Candle[]): {
  markers: SeriesMarker<Time>[];
  summary: string | null;
} {
  const markers: SeriesMarker<Time>[] = [];
  if (bars.length < 20) return { markers, summary: null };

  const lookback = 15;
  const avgVol = calcAvgVolume(bars, 20);
  let lastTrapIdx = -10;
  let lastLabel: string | null = null;

  for (let i = lookback; i < bars.length - 1; i++) {
    if (i - lastTrapIdx < 2) continue;

    const b = bars[i];
    const range = b.high - b.low;
    if (range <= 0) continue;

    let prevHigh = -Infinity;
    let prevLow = Infinity;
    for (let j = i - lookback; j < i; j++) {
      if (bars[j].high > prevHigh) prevHigh = bars[j].high;
      if (bars[j].low < prevLow) prevLow = bars[j].low;
    }

    const body = Math.abs(b.close - b.open);
    const upperWick = b.high - Math.max(b.open, b.close);
    const lowerWick = Math.min(b.open, b.close) - b.low;
    const lowFollowThroughVol = avgVol[i] > 0 && b.volume < avgVol[i] * 0.95;

    // Bull trap (Fake Buy): sweeps above prior high or shoots strong upper wick, fails back below
    const sweptHighAndFailed =
      b.high > prevHigh &&
      b.close <= prevHigh &&
      (upperWick >= body * 0.85 || b.close < b.open || lowFollowThroughVol);
    const sharpUpperRejection = upperWick >= range * 0.58 && b.close < b.open && b.high >= prevHigh * 0.999;

    // Bear trap (Fake Sell): sweeps below prior low or shoots strong lower wick, snaps back above
    const sweptLowAndFailed =
      b.low < prevLow &&
      b.close >= prevLow &&
      (lowerWick >= body * 0.85 || b.close > b.open || lowFollowThroughVol);
    const sharpLowerRejection = lowerWick >= range * 0.58 && b.close > b.open && b.low <= prevLow * 1.001;

    if (sweptHighAndFailed || sharpUpperRejection) {
      lastTrapIdx = i;
      lastLabel = 'FAKE BUY';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'aboveBar',
        color: '#f59e0b',
        shape: 'arrowDown',
        text: 'FAKE BUY',
      });
    } else if (sweptLowAndFailed || sharpLowerRejection) {
      lastTrapIdx = i;
      lastLabel = 'FAKE SELL';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'belowBar',
        color: '#06b6d4',
        shape: 'arrowUp',
        text: 'FAKE SELL',
      });
    }
  }

  return { markers, summary: lastLabel };
}

/**
 * Finds historical Demand (Previous Buying) and Supply (Previous Selling) zones
 * where strong impulsive moves originated from a base candle.
 */
export function detectSupplyDemandZones(bars: Candle[]): SupplyDemandZone[] {
  if (bars.length < 25) return [];

  const atr = calcATR(bars, 14);
  const avgVol = calcAvgVolume(bars, 20);
  const lastTime = bars[bars.length - 1].time as UTCTimestamp;

  const buyZones: SupplyDemandZone[] = [];
  const sellZones: SupplyDemandZone[] = [];

  for (let i = 15; i < bars.length - 3; i++) {
    const base = bars[i];
    const c1 = bars[i + 1];
    const c2 = bars[i + 2];
    const localAtr = atr[i] || Math.max(base.high - base.low, 0.0001);

    // Previous Buying Zone (Demand): explosive upward displacement from base
    const bullImpulse = c2.close - base.high;
    const bullVolStrong = c1.volume >= avgVol[i] * 1.05 || c2.volume >= avgVol[i] * 1.05;
    if (c1.close > c1.open && c2.close > c2.open && bullImpulse > localAtr * 1.35 && bullVolStrong) {
      const top = Math.max(base.open, base.close);
      const bottom = base.low;
      if (top > bottom) {
        let endTime = lastTime;
        let active = true;
        for (let k = i + 3; k < bars.length - 1; k++) {
          if (bars[k].close < bottom) {
            endTime = bars[k].time as UTCTimestamp;
            active = false;
            break;
          }
        }
        const overlaps = buyZones.some((z) => Math.abs(z.bottom - bottom) < localAtr * 0.6);
        if (!overlaps) {
          buyZones.push({
            id: `sd_buy_${base.time}`,
            kind: 'prev_buy',
            startTime: base.time as UTCTimestamp,
            endTime,
            top,
            bottom,
            active,
          });
        }
      }
    }

    // Previous Selling Zone (Supply): explosive downward displacement from base
    const bearImpulse = base.low - c2.close;
    const bearVolStrong = c1.volume >= avgVol[i] * 1.05 || c2.volume >= avgVol[i] * 1.05;
    if (c1.close < c1.open && c2.close < c2.open && bearImpulse > localAtr * 1.35 && bearVolStrong) {
      const top = base.high;
      const bottom = Math.min(base.open, base.close);
      if (top > bottom) {
        let endTime = lastTime;
        let active = true;
        for (let k = i + 3; k < bars.length - 1; k++) {
          if (bars[k].close > top) {
            endTime = bars[k].time as UTCTimestamp;
            active = false;
            break;
          }
        }
        const overlaps = sellZones.some((z) => Math.abs(z.top - top) < localAtr * 0.6);
        if (!overlaps) {
          sellZones.push({
            id: `sd_sell_${base.time}`,
            kind: 'prev_sell',
            startTime: base.time as UTCTimestamp,
            endTime,
            top,
            bottom,
            active,
          });
        }
      }
    }
  }

  return [...buyZones.slice(-5), ...sellZones.slice(-5)];
}
