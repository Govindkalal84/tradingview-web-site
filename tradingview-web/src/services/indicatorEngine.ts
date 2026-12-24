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

export type MtfBias = 'BUY' | 'SELL' | null;

export interface SupplyDemandZone {
  id: string;
  kind: 'prev_buy' | 'prev_sell';
  timeframeTag: '1H' | '5M' | 'CHART';
  originTime: UTCTimestamp;
  originBarTime: UTCTimestamp | null;
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  top: number;
  bottom: number;
  active: boolean;
  repeatCount: number;
}

export interface OrderBlockZone {
  id: string;
  kind: 'bull_ob' | 'bear_ob';
  timeframeTag: '1H' | '5M' | 'CHART';
  originTime: UTCTimestamp;
  originBarTime: UTCTimestamp | null;
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  top: number;
  mid: number;
  bottom: number;
  status: 'fresh' | 'tested' | 'broken';
  retestCount: number;
  bosConfirmed: boolean;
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

export function aggregateTo1h(bars: Candle[]): Candle[] {
  if (!bars.length) return [];
  const buckets = new Map<number, Candle>();
  for (const b of bars) {
    const hourTime = Math.floor(b.time / 3600) * 3600;
    const prev = buckets.get(hourTime);
    if (!prev) {
      buckets.set(hourTime, { ...b, time: hourTime });
    } else {
      prev.high = Math.max(prev.high, b.high);
      prev.low = Math.min(prev.low, b.low);
      prev.close = b.close;
      prev.volume += b.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function getTimeframeBias(bars: Candle[]): MtfBias {
  if (bars.length < 15) return null;
  const closed = bars.length > 2 ? bars.slice(0, -1) : bars;
  const last = closed[closed.length - 1];
  const ema20 = calcEmaValues(closed, 20);
  const lastEma = ema20[ema20.length - 1];
  const st = calcSupertrend(closed, 10, 3);
  const lastSt = st.line.length ? st.line[st.line.length - 1] : null;
  if (lastSt) {
    const stBull = lastSt.color === '#089981';
    if (stBull && last.close >= lastEma) return 'BUY';
    if (!stBull && last.close <= lastEma) return 'SELL';
    return stBull ? 'BUY' : 'SELL';
  }
  return last.close >= lastEma ? 'BUY' : 'SELL';
}

/**
 * Detects real institutional/high-conviction buying & selling on closed candles
 * using candle body dominance, close strength, EMA(20) trend alignment, and volume spike,
 * annotated with 1H + 5M multi-timeframe alignment.
 */
export function detectActualBuySell(
  bars: Candle[],
  bias1h: MtfBias = null,
  bias5m: MtfBias = null
): {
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
      const mtfMatch = bias1h === 'BUY' && bias5m === 'BUY';
      lastLabel = mtfMatch ? '1H+5M BUY' : 'REAL BUY';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'belowBar',
        color: '#089981',
        shape: 'arrowUp',
        text: mtfMatch ? 'MTF BUY' : 'R-BUY',
      });
    } else if (isActualSell) {
      lastSignalIdx = i;
      const mtfMatch = bias1h === 'SELL' && bias5m === 'SELL';
      lastLabel = mtfMatch ? '1H+5M SELL' : 'REAL SELL';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'aboveBar',
        color: '#f23645',
        shape: 'arrowDown',
        text: mtfMatch ? 'MTF SELL' : 'R-SELL',
      });
    }
  }

  const biasParts: string[] = [];
  if (bias1h) biasParts.push(`1H:${bias1h}`);
  if (bias5m) biasParts.push(`5M:${bias5m}`);
  const prefix = biasParts.length ? biasParts.join(' ') : '';
  const summary = [prefix, lastLabel].filter(Boolean).join(' · ') || null;

  return { markers, summary };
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
        text: 'F-BUY',
      });
    } else if (sweptLowAndFailed || sharpLowerRejection) {
      lastTrapIdx = i;
      lastLabel = 'FAKE SELL';
      markers.push({
        time: b.time as UTCTimestamp,
        position: 'belowBar',
        color: '#06b6d4',
        shape: 'arrowUp',
        text: 'F-SELL',
      });
    }
  }

  return { markers, summary: lastLabel };
}

function alignTimeToChart(targetTime: number, chartBars: Candle[]): UTCTimestamp | null {
  if (!chartBars.length) return null;
  const firstTime = chartBars[0].time;
  const lastTime = chartBars[chartBars.length - 1].time;
  if (targetTime < firstTime || targetTime > lastTime) return null;
  for (const b of chartBars) {
    if (b.time >= targetTime) return b.time as UTCTimestamp;
  }
  return lastTime as UTCTimestamp;
}

function evaluateZoneReactions(
  evalBars: Candle[],
  kind: 'prev_buy' | 'prev_sell',
  top: number,
  bottom: number,
  afterTime: number,
  tfTag: '1H' | '5M' | 'CHART'
): {
  endTime: UTCTimestamp;
  active: boolean;
  repeatCount: number;
  repeatMarkers: SeriesMarker<Time>[];
} {
  const lastTime = evalBars[evalBars.length - 1].time as UTCTimestamp;
  const repeatMarkers: SeriesMarker<Time>[] = [];
  let endTime = lastTime;
  let active = true;
  let leftZone = false;
  let repeatCount = 0;
  let lastTouchIdx = -10;

  for (let k = 0; k < evalBars.length - 1; k++) {
    const b = evalBars[k];
    if (b.time <= afterTime) continue;

    if (kind === 'prev_buy') {
      if (b.close < bottom) {
        endTime = b.time as UTCTimestamp;
        active = false;
        break;
      }
      if (!leftZone && b.low > top) {
        leftZone = true;
        continue;
      }
      if (leftZone && b.low <= top && b.close >= bottom && k - lastTouchIdx >= 3) {
        const range = b.high - b.low;
        const lowerWick = Math.min(b.open, b.close) - b.low;
        const defended = b.close > b.open || (range > 0 && lowerWick / range >= 0.4);
        if (defended) {
          repeatCount += 1;
          lastTouchIdx = k;
          leftZone = false;
          repeatMarkers.push({
            time: b.time as UTCTimestamp,
            position: 'belowBar',
            color: '#10b981',
            shape: 'arrowUp',
            text: `${tfTag} RPT BUY x${repeatCount}`,
          });
        }
      }
    } else {
      if (b.close > top) {
        endTime = b.time as UTCTimestamp;
        active = false;
        break;
      }
      if (!leftZone && b.high < bottom) {
        leftZone = true;
        continue;
      }
      if (leftZone && b.high >= bottom && b.close <= top && k - lastTouchIdx >= 3) {
        const range = b.high - b.low;
        const upperWick = b.high - Math.max(b.open, b.close);
        const defended = b.close < b.open || (range > 0 && upperWick / range >= 0.4);
        if (defended) {
          repeatCount += 1;
          lastTouchIdx = k;
          leftZone = false;
          repeatMarkers.push({
            time: b.time as UTCTimestamp,
            position: 'aboveBar',
            color: '#ef4444',
            shape: 'arrowDown',
            text: `${tfTag} RPT SELL x${repeatCount}`,
          });
        }
      }
    }
  }

  return { endTime, active, repeatCount, repeatMarkers };
}

function scanOriginZones(
  sourceBars: Candle[],
  evalBars: Candle[],
  timeframeTag: '1H' | '5M' | 'CHART'
): { zones: SupplyDemandZone[]; markers: SeriesMarker<Time>[] } {
  if (sourceBars.length < 25 || !evalBars.length) return { zones: [], markers: [] };

  const atr = calcATR(sourceBars, 14);
  const avgVol = calcAvgVolume(sourceBars, 20);
  const chartStartTime = evalBars[0].time as UTCTimestamp;

  const buyList: { zone: SupplyDemandZone; markers: SeriesMarker<Time>[] }[] = [];
  const sellList: { zone: SupplyDemandZone; markers: SeriesMarker<Time>[] }[] = [];

  for (let i = 15; i < sourceBars.length - 3; i++) {
    const base = sourceBars[i];
    const c1 = sourceBars[i + 1];
    const c2 = sourceBars[i + 2];
    const localAtr = atr[i] || Math.max(base.high - base.low, 0.0001);
    const volStrong = c1.volume >= avgVol[i] * 1.05 || c2.volume >= avgVol[i] * 1.05;

    const candidates: {
      kind: 'prev_buy' | 'prev_sell';
      matched: boolean;
      top: number;
      bottom: number;
      list: { zone: SupplyDemandZone; markers: SeriesMarker<Time>[] }[];
    }[] = [
      {
        kind: 'prev_buy',
        matched: c1.close > c1.open && c2.close > c2.open && c2.close - base.high > localAtr * 1.35 && volStrong,
        top: Math.max(base.open, base.close),
        bottom: base.low,
        list: buyList,
      },
      {
        kind: 'prev_sell',
        matched: c1.close < c1.open && c2.close < c2.open && base.low - c2.close > localAtr * 1.35 && volStrong,
        top: base.high,
        bottom: Math.min(base.open, base.close),
        list: sellList,
      },
    ];

    for (const cand of candidates) {
      if (!cand.matched || cand.top <= cand.bottom) continue;
      const overlaps = cand.list.some((item) =>
        cand.kind === 'prev_buy'
          ? Math.abs(item.zone.bottom - cand.bottom) < localAtr * 0.6
          : Math.abs(item.zone.top - cand.top) < localAtr * 0.6
      );
      if (overlaps) continue;

      const reaction = evaluateZoneReactions(evalBars, cand.kind, cand.top, cand.bottom, c2.time, timeframeTag);
      if (reaction.endTime < chartStartTime) continue;

      const originBarTime = alignTimeToChart(base.time, evalBars);
      const startTime = (base.time < chartStartTime ? chartStartTime : base.time) as UTCTimestamp;
      const markers: SeriesMarker<Time>[] = [...reaction.repeatMarkers];
      if (originBarTime !== null) {
        markers.push({
          time: originBarTime,
          position: cand.kind === 'prev_buy' ? 'belowBar' : 'aboveBar',
          color: cand.kind === 'prev_buy' ? '#059669' : '#dc2626',
          shape: 'circle',
          text: `${timeframeTag} ${cand.kind === 'prev_buy' ? 'BUY ORIGIN' : 'SELL ORIGIN'}`,
        });
      }

      cand.list.push({
        zone: {
          id: `sd_${timeframeTag}_${cand.kind}_${base.time}`,
          kind: cand.kind,
          timeframeTag,
          originTime: base.time as UTCTimestamp,
          originBarTime,
          startTime,
          endTime: reaction.endTime,
          top: cand.top,
          bottom: cand.bottom,
          active: reaction.active,
          repeatCount: reaction.repeatCount,
        },
        markers,
      });
    }
  }

  const kept = [...buyList.slice(-4), ...sellList.slice(-4)];
  return {
    zones: kept.map((k) => k.zone),
    markers: kept.flatMap((k) => k.markers),
  };
}

/**
 * Finds Responsible Origin Candles and Repeating Buying/Selling Zones across 1H + 5M (or active timeframe).
 */
export function detectSupplyDemandZones(
  chartBars: Candle[],
  bars1h: Candle[] = [],
  bars5m: Candle[] = [],
  activeTimeframe = '5m'
): {
  zones: SupplyDemandZone[];
  markers: SeriesMarker<Time>[];
  summary: string | null;
} {
  if (chartBars.length < 25) return { zones: [], markers: [], summary: null };

  const htfSource = activeTimeframe === '1h' ? chartBars : bars1h;
  const htfRes = htfSource.length >= 25 ? scanOriginZones(htfSource, chartBars, '1H') : { zones: [], markers: [] };

  const ltfTag: '5M' | 'CHART' = activeTimeframe === '5m' ? '5M' : 'CHART';
  const ltfRes =
    activeTimeframe !== '1h'
      ? scanOriginZones(chartBars, chartBars, ltfTag)
      : bars5m.length >= 25
        ? scanOriginZones(bars5m, chartBars, '5M')
        : { zones: [], markers: [] };

  const zones = [...htfRes.zones.slice(-4), ...ltfRes.zones.slice(-4)];
  const markers = [...htfRes.markers, ...ltfRes.markers].sort((a, b) => Number(a.time) - Number(b.time));

  const activeCount = zones.filter((z) => z.active).length;
  const totalRepeats = zones.reduce((acc, z) => acc + z.repeatCount, 0);
  const summary = zones.length ? `1H+5M · ${activeCount} Active · ${totalRepeats} Repeats` : null;

  return { zones, markers, summary };
}

function scanOrderBlocksForTf(
  sourceBars: Candle[],
  evalBars: Candle[],
  timeframeTag: '1H' | '5M' | 'CHART'
): { blocks: OrderBlockZone[]; markers: SeriesMarker<Time>[] } {
  if (sourceBars.length < 25 || !evalBars.length) return { blocks: [], markers: [] };

  const atr = calcATR(sourceBars, 14);
  const chartStartTime = evalBars[0].time as UTCTimestamp;
  const bullItems: { block: OrderBlockZone; markers: SeriesMarker<Time>[] }[] = [];
  const bearItems: { block: OrderBlockZone; markers: SeriesMarker<Time>[] }[] = [];

  for (let i = 12; i < sourceBars.length - 3; i++) {
    const ob = sourceBars[i];
    const c1 = sourceBars[i + 1];
    const c2 = sourceBars[i + 2];
    const localAtr = atr[i] || Math.max(ob.high - ob.low, 0.0001);

    let swingHigh = -Infinity;
    let swingLow = Infinity;
    for (let j = i - 10; j < i; j++) {
      if (sourceBars[j].high > swingHigh) swingHigh = sourceBars[j].high;
      if (sourceBars[j].low < swingLow) swingLow = sourceBars[j].low;
    }

    const bullMoveEnd = Math.max(c1.close, c2.close);
    const bullBos = bullMoveEnd > swingHigh;
    const bullFvg = c2.low > ob.high;
    const isBullOb =
      ob.close < ob.open &&
      c1.close > c1.open &&
      bullMoveEnd - ob.low >= localAtr * 1.45 &&
      (bullBos || bullFvg);

    const bearMoveEnd = Math.min(c1.close, c2.close);
    const bearBos = bearMoveEnd < swingLow;
    const bearFvg = c2.high < ob.low;
    const isBearOb =
      ob.close > ob.open &&
      c1.close < c1.open &&
      ob.high - bearMoveEnd >= localAtr * 1.45 &&
      (bearBos || bearFvg);

    const candidates: {
      kind: 'bull_ob' | 'bear_ob';
      matched: boolean;
      top: number;
      bottom: number;
      bosConfirmed: boolean;
      list: { block: OrderBlockZone; markers: SeriesMarker<Time>[] }[];
    }[] = [
      {
        kind: 'bull_ob',
        matched: isBullOb,
        top: ob.open > ob.low ? ob.open : ob.high,
        bottom: ob.low,
        bosConfirmed: bullBos,
        list: bullItems,
      },
      {
        kind: 'bear_ob',
        matched: isBearOb,
        top: ob.high,
        bottom: ob.high > ob.open ? ob.open : ob.low,
        bosConfirmed: bearBos,
        list: bearItems,
      },
    ];

    for (const cand of candidates) {
      if (!cand.matched || cand.top <= cand.bottom) continue;

      const overlaps = cand.list.some((item) =>
        cand.kind === 'bull_ob'
          ? Math.abs(item.block.bottom - cand.bottom) < localAtr * 0.55
          : Math.abs(item.block.top - cand.top) < localAtr * 0.55
      );
      if (overlaps) continue;

      const evalKind = cand.kind === 'bull_ob' ? 'prev_buy' : 'prev_sell';
      const reaction = evaluateZoneReactions(evalBars, evalKind, cand.top, cand.bottom, c2.time, timeframeTag);
      if (reaction.endTime < chartStartTime) continue;

      const status: OrderBlockZone['status'] = !reaction.active
        ? 'broken'
        : reaction.repeatCount > 0
          ? 'tested'
          : 'fresh';

      // Do not display historical broken OBs whose origin occurred before the loaded chart window
      if (status === 'broken' && ob.time < chartStartTime) continue;

      const originBarTime = alignTimeToChart(ob.time, evalBars);
      const startTime = (ob.time < chartStartTime ? chartStartTime : ob.time) as UTCTimestamp;
      const mid = Number(((cand.top + cand.bottom) / 2).toFixed(4));
      const obShort = cand.kind === 'bull_ob' ? '+OB' : '-OB';

      const markers: SeriesMarker<Time>[] = reaction.repeatMarkers.map((m) => ({
        ...m,
        text: `${obShort} RPT`,
      }));
      if (originBarTime !== null) {
        markers.push({
          time: originBarTime,
          position: cand.kind === 'bull_ob' ? 'belowBar' : 'aboveBar',
          color: cand.kind === 'bull_ob' ? '#089981' : '#f23645',
          shape: 'square',
          text: `${obShort}`,
        });
      }

      cand.list.push({
        block: {
          id: `ob_${timeframeTag}_${cand.kind}_${ob.time}`,
          kind: cand.kind,
          timeframeTag,
          originTime: ob.time as UTCTimestamp,
          originBarTime,
          startTime,
          endTime: reaction.endTime,
          top: cand.top,
          mid,
          bottom: cand.bottom,
          status,
          retestCount: reaction.repeatCount,
          bosConfirmed: cand.bosConfirmed,
        },
        markers,
      });
    }
  }

  // Prioritize active (fresh/tested) order blocks plus most recent broken historical OB
  const sortKeep = (items: { block: OrderBlockZone; markers: SeriesMarker<Time>[] }[]) => {
    const activeOnes = items.filter((it) => it.block.status !== 'broken').slice(-3);
    const brokenOnes = items.filter((it) => it.block.status === 'broken').slice(-1);
    return [...brokenOnes, ...activeOnes];
  };

  const kept = [...sortKeep(bullItems), ...sortKeep(bearItems)];
  return {
    blocks: kept.map((k) => k.block),
    markers: kept.flatMap((k) => k.markers),
  };
}

/**
 * SMC Institutional Order Blocks (1H + 5M) with BOS/FVG confirmation,
 * 50% Equilibrium line, and Fresh / Tested / Broken mitigation lifecycle.
 */
export function detectOrderBlocks(
  chartBars: Candle[],
  bars1h: Candle[] = [],
  bars5m: Candle[] = [],
  activeTimeframe = '5m'
): {
  blocks: OrderBlockZone[];
  markers: SeriesMarker<Time>[];
  summary: string | null;
} {
  if (chartBars.length < 25) return { blocks: [], markers: [], summary: null };

  const htfSource = activeTimeframe === '1h' ? chartBars : bars1h;
  const htfRes = htfSource.length >= 25 ? scanOrderBlocksForTf(htfSource, chartBars, '1H') : { blocks: [], markers: [] };

  const ltfTag: '5M' | 'CHART' = activeTimeframe === '5m' ? '5M' : 'CHART';
  const ltfRes =
    activeTimeframe !== '1h'
      ? scanOrderBlocksForTf(chartBars, chartBars, ltfTag)
      : bars5m.length >= 25
        ? scanOrderBlocksForTf(bars5m, chartBars, '5M')
        : { blocks: [], markers: [] };

  const blocks = [...htfRes.blocks, ...ltfRes.blocks];
  const markers = [...htfRes.markers, ...ltfRes.markers].sort((a, b) => Number(a.time) - Number(b.time));

  const freshCount = blocks.filter((b) => b.status === 'fresh').length;
  const testedCount = blocks.filter((b) => b.status === 'tested').length;
  const summary = blocks.length ? `${freshCount} Fresh · ${testedCount} Tested` : null;

  return { blocks, markers, summary };
}

/**
 * Maps deep backend-scanned Order Blocks onto currently visible chart bar coordinates.
 */
export function alignBackendOrderBlocks(
  backendBlocks: OrderBlockZone[],
  chartBars: Candle[],
  sourceLabel: string
): {
  blocks: OrderBlockZone[];
  markers: SeriesMarker<Time>[];
  summary: string | null;
} {
  if (!backendBlocks.length || !chartBars.length) {
    return { blocks: [], markers: [], summary: null };
  }
  const chartStart = chartBars[0].time as UTCTimestamp;
  const chartEnd = chartBars[chartBars.length - 1].time as UTCTimestamp;
  const blocks: OrderBlockZone[] = [];
  const markers: SeriesMarker<Time>[] = [];

  for (const ob of backendBlocks) {
    if (ob.endTime < chartStart) continue;
    const originBarTime = alignTimeToChart(ob.originTime, chartBars);
    const startTime = (ob.startTime < chartStart ? chartStart : ob.startTime) as UTCTimestamp;
    const endTime = (ob.endTime > chartEnd ? chartEnd : ob.endTime) as UTCTimestamp;
    blocks.push({
      ...ob,
      originBarTime,
      startTime,
      endTime,
    });
    if (originBarTime !== null) {
      markers.push({
        time: originBarTime,
        position: ob.kind === 'bull_ob' ? 'belowBar' : 'aboveBar',
        color: ob.kind === 'bull_ob' ? '#089981' : '#f23645',
        shape: 'square',
        text: `${ob.kind === 'bull_ob' ? '+OB' : '-OB'}`,
      });
    }
  }

  markers.sort((a, b) => Number(a.time) - Number(b.time));
  const freshCount = blocks.filter((b) => b.status === 'fresh').length;
  const testedCount = blocks.filter((b) => b.status === 'tested').length;
  const tag = sourceLabel.includes('PostgreSQL') ? 'DB' : 'API';
  const summary = blocks.length ? `${tag} · ${freshCount} Fresh · ${testedCount} Tested` : null;
  return { blocks, markers, summary };
}
