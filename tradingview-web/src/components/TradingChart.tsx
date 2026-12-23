'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ColorType,
  createChart,
  CrosshairMode,
  PriceScaleMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  AlignJustify,
  Brush,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  GitFork,
  GripVertical,
  Lock,
  Magnet,
  Pause,
  Play,
  Ruler,
  SkipForward,
  Smile,
  Square,
  Trash2,
  TrendingUp,
  Type,
  X,
  ZoomIn,
} from 'lucide-react';
import type { RangePreset } from '@/components/BottomToolbar';
import { fetchHistoricalCandles } from '@/services/historyApi';
import {
  calcBollinger,
  calcEMA,
  calcRSI,
  calcSMA,
  detectFairValueGaps,
  toHeikinAshi,
  type FvgZone,
} from '@/services/indicatorEngine';
import { subscribeLiveCandle } from '@/services/marketWebSocket';
import { TIMEFRAMES } from '@/services/symbolsCatalog';
import type { ChartSettings } from '@/types/chartSettings';
import type {
  ActiveIndicator,
  ChartDrawing,
  ChartStyleType,
  DrawingPoint,
  DrawingToolId,
  PaperOrder,
  PriceAlert,
} from '@/types/chartTools';
import type { Candle, SymbolItem, Timeframe } from '@/types/market';

export interface TradingChartHandle {
  fitContent: () => void;
  takeSnapshot: () => void;
  setVisibleRangePreset: (preset: RangePreset) => void;
  scrollToDate: (isoDate: string) => void;
  setAutoScale: () => void;
  undo: () => void;
  redo: () => void;
  toggleDrawingVisible: (id: string) => void;
  toggleDrawingLock: (id: string) => void;
  deleteDrawing: (id: string) => void;
}

interface TradingChartProps {
  symbolItem: SymbolItem;
  timeframe: Timeframe;
  dark: boolean;
  chartType: ChartStyleType;
  settings: ChartSettings;
  indicators: ActiveIndicator[];
  alerts: PriceAlert[];
  orders: PaperOrder[];
  compareSymbolItem: SymbolItem | null;
  replayActive: boolean;
  onSourceChange: (source: string) => void;
  onToggleLogScale?: () => void;
  onPriceUpdate?: (price: number) => void;
  onQuickOrder?: (side: 'BUY' | 'SELL', price: number) => void;
  onToggleIndicatorVisible?: (id: string) => void;
  onDeleteIndicator?: (id: string) => void;
  onDrawingsChange?: (drawings: ChartDrawing[]) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onCloseReplay?: () => void;
  onClearCompare?: () => void;
}

type FlyoutGroup = 'cursor' | 'trend' | 'forecast' | 'shape' | 'emoji' | null;

const EMOJI_CHOICES = ['🚀', '🎯', '🔥', '⚠️', '💰', '📈', '📉'];

function LongPositionIcon() {
  return (
    <svg viewBox="0 0 18 18" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="3" y="3" width="12" height="6" fill="rgba(8,153,129,0.28)" stroke="#089981" rx="1" />
      <rect x="3" y="10" width="12" height="4" fill="rgba(242,54,69,0.28)" stroke="#f23645" rx="1" />
      <line x1="2" y1="9.5" x2="16" y2="9.5" stroke="currentColor" />
    </svg>
  );
}

function ShortPositionIcon() {
  return (
    <svg viewBox="0 0 18 18" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="3" y="3" width="12" height="4" fill="rgba(242,54,69,0.28)" stroke="#f23645" rx="1" />
      <rect x="3" y="8" width="12" height="6" fill="rgba(8,153,129,0.28)" stroke="#089981" rx="1" />
      <line x1="2" y1="7.5" x2="16" y2="7.5" stroke="currentColor" />
    </svg>
  );
}

const TradingChart = forwardRef<TradingChartHandle, TradingChartProps>(function TradingChart(
  {
    symbolItem,
    timeframe,
    dark,
    chartType,
    settings,
    indicators,
    alerts,
    orders,
    compareSymbolItem,
    replayActive,
    onSourceChange,
    onToggleLogScale,
    onPriceUpdate,
    onQuickOrder,
    onToggleIndicatorVisible,
    onDeleteIndicator,
    onDrawingsChange,
    onHistoryChange,
    onCloseReplay,
    onClearCompare,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const barRef = useRef<ISeriesApi<'Bar'> | null>(null);
  const lineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const areaRef = useRef<ISeriesApi<'Area'> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const sma20Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbBasisRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<'Line'> | null>(null);
  const compareRef = useRef<ISeriesApi<'Line'> | null>(null);

  const highLowLinesRef = useRef<IPriceLine[]>([]);
  const alertLinesRef = useRef<IPriceLine[]>([]);
  const orderLinesRef = useRef<IPriceLine[]>([]);
  const hlineDrawingsRef = useRef<IPriceLine[]>([]);

  const fullCandlesRef = useRef<Candle[]>([]);
  const candlesDataRef = useRef<Candle[]>([]);
  const fvgZonesRef = useRef<FvgZone[]>([]);
  const drawingsRef = useRef<ChartDrawing[]>([]);
  const undoStackRef = useRef<ChartDrawing[][]>([]);
  const redoStackRef = useRef<ChartDrawing[][]>([]);
  const draftPointsRef = useRef<DrawingPoint[]>([]);
  const brushPointsRef = useRef<DrawingPoint[]>([]);
  const isBrushingRef = useRef(false);

  const chartTypeRef = useRef<ChartStyleType>(chartType);
  chartTypeRef.current = chartType;

  const dragStateRef = useRef<{
    id: string;
    handle: 'tp' | 'sl' | 'width' | 'move';
    startY: number;
    origEntry: number;
    origTp: number;
    origSl: number;
  } | null>(null);

  const [posTick, setPosTick] = useState(0);
  const [tool, setTool] = useState<DrawingToolId>('cursor');
  const [flyout, setFlyout] = useState<FlyoutGroup>(null);
  const [selectedEmoji, setSelectedEmoji] = useState('🎯');
  const [magnetOn, setMagnetOn] = useState(false);
  const [stayInDrawing, setStayInDrawing] = useState(false);
  const [lockedAll, setLockedAll] = useState(false);
  const [hideDrawings, setHideDrawings] = useState(false);
  const [liveBadge, setLiveBadge] = useState('Real-time');
  const [hudBar, setHudBar] = useState<Candle | null>(null);
  const [latestRsi, setLatestRsi] = useState<number | null>(null);
  const [countdown, setCountdown] = useState('--:--');
  const [toast, setToast] = useState('');
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [textModalPos, setTextModalPos] = useState<DrawingPoint | null>(null);
  const [textInput, setTextInput] = useState('');

  const showMsg = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2200);
  };

  const getMainSeries = () => {
    if (chartTypeRef.current === 'line') return lineRef.current;
    if (chartTypeRef.current === 'area') return areaRef.current;
    if (chartTypeRef.current === 'bars') return barRef.current;
    return candleRef.current;
  };

  const commitDrawings = (next: ChartDrawing[], pushUndo = true) => {
    if (pushUndo) {
      undoStackRef.current.push([...drawingsRef.current]);
      redoStackRef.current = [];
    }
    drawingsRef.current = next;
    onDrawingsChange?.(next);
    onHistoryChange?.(undoStackRef.current.length > 0, redoStackRef.current.length > 0);
    syncHlineDrawings();
    redrawSvg();
    setPosTick((t) => t + 1);
  };

  const syncHlineDrawings = () => {
    hlineDrawingsRef.current.forEach((l) => candleRef.current?.removePriceLine(l));
    hlineDrawingsRef.current = [];
    if (hideDrawings || !candleRef.current) return;
    for (const d of drawingsRef.current) {
      if (d.tool === 'hline' && d.visible && d.points[0]) {
        hlineDrawingsRef.current.push(
          candleRef.current.createPriceLine({
            price: d.points[0].price,
            color: d.color,
            lineWidth: 1,
            lineStyle: 2,
            axisLabelVisible: true,
            title: 'Level',
          })
        );
      }
    }
  };

  const redrawSvg = () => {
    const svg = svgRef.current;
    const chart = chartRef.current;
    const activeSeries = getMainSeries();
    if (!svg || !chart || !activeSeries) return;

    const parts: string[] = [];

    // 1. Render FVG / iFVG zones if indicator active & visible
    const fvgInd = indicators.find((i) => i.type === 'fvg');
    if (fvgInd && fvgInd.visible) {
      for (const z of fvgZonesRef.current) {
        const x1 = chart.timeScale().timeToCoordinate(z.startTime);
        const x2 = chart.timeScale().timeToCoordinate(z.endTime);
        const y1 = activeSeries.priceToCoordinate(z.top);
        const y2 = activeSeries.priceToCoordinate(z.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const fill = z.direction === 'bullish' ? 'rgba(8,153,129,0.16)' : 'rgba(242,54,69,0.16)';
        const stroke = z.direction === 'bullish' ? 'rgba(8,153,129,0.5)' : 'rgba(242,54,69,0.5)';
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(4, Math.abs(x2 - x1));
        const rh = Math.max(2, Math.abs(y2 - y1));
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fill}" stroke="${stroke}" stroke-width="0.8" />`
        );
      }
    }

    // 2. Render passive user drawings (Long/Short boxes are rendered interactively in the sibling SVG)
    if (!hideDrawings) {
      for (const d of drawingsRef.current) {
        if (!d.visible || d.tool === 'hline' || d.tool === 'long_pos' || d.tool === 'short_pos' || d.points.length === 0) continue;
        const coords = d.points.map((pt) => ({
          x: chart.timeScale().timeToCoordinate(pt.time),
          y: activeSeries.priceToCoordinate(pt.price),
          price: pt.price,
        }));
        if (coords.some((c) => c.x === null || c.y === null)) continue;
        const p0 = coords[0] as { x: number; y: number; price: number };
        const p1 = (coords[1] ?? coords[0]) as { x: number; y: number; price: number };

        if (d.tool === 'trend') {
          parts.push(`<line x1="${p0.x}" y1="${p0.y}" x2="${p1.x}" y2="${p1.y}" stroke="${d.color}" stroke-width="1.8" />`);
          parts.push(`<circle cx="${p0.x}" cy="${p0.y}" r="3" fill="${d.color}" /><circle cx="${p1.x}" cy="${p1.y}" r="3" fill="${d.color}" />`);
        } else if (d.tool === 'ray') {
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const scale = Math.abs(dx) + Math.abs(dy) > 1 ? 2000 / Math.hypot(dx, dy) : 0;
          parts.push(`<line x1="${p0.x}" y1="${p0.y}" x2="${p0.x + dx * scale}" y2="${p0.y + dy * scale}" stroke="${d.color}" stroke-width="1.8" />`);
        } else if (d.tool === 'vline') {
          parts.push(`<line x1="${p0.x}" y1="0" x2="${p0.x}" y2="2000" stroke="${d.color}" stroke-width="1.4" stroke-dasharray="4,3" />`);
        } else if (d.tool === 'box') {
          const rx = Math.min(p0.x, p1.x);
          const ry = Math.min(p0.y, p1.y);
          parts.push(`<rect x="${rx}" y="${ry}" width="${Math.abs(p1.x - p0.x)}" height="${Math.abs(p1.y - p0.y)}" fill="rgba(41,98,255,0.14)" stroke="${d.color}" stroke-width="1.2" />`);
        } else if (d.tool === 'circle') {
          const rx = Math.abs(p1.x - p0.x) / 2;
          const ry = Math.abs(p1.y - p0.y) / 2;
          const cx = (p0.x + p1.x) / 2;
          const cy = (p0.y + p1.y) / 2;
          parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="rgba(41,98,255,0.12)" stroke="${d.color}" stroke-width="1.4" />`);
        } else if (d.tool === 'fib') {
          const left = Math.min(p0.x, p1.x);
          const right = Math.max(p0.x, p1.x);
          const dy = Math.abs(p1.y - p0.y);
          const levels = dy < 20 ? [0, 1] : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
          levels.forEach((lvl) => {
            const y = p0.y + (p1.y - p0.y) * lvl;
            const val = (p0.price + (p1.price - p0.price) * lvl).toFixed(2);
            parts.push(`<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${d.color}" stroke-width="1" stroke-dasharray="3,2" />`);
            if (dy >= 10 || lvl === 0) {
              parts.push(`<text x="${left + 4}" y="${y - 3}" fill="${d.color}" font-size="10">${lvl} (${val})</text>`);
            }
          });
        } else if (d.tool === 'measure') {
          const diff = (p1.price - p0.price).toFixed(2);
          const pct = p0.price ? (((p1.price - p0.price) / p0.price) * 100).toFixed(2) : '0.00';
          const up = p1.price >= p0.price;
          const col = up ? '#2962ff' : '#f23645';
          const rx = Math.min(p0.x, p1.x);
          const ry = Math.min(p0.y, p1.y);
          parts.push(`<rect x="${rx}" y="${ry}" width="${Math.abs(p1.x - p0.x)}" height="${Math.abs(p1.y - p0.y)}" fill="${up ? 'rgba(41,98,255,0.12)' : 'rgba(242,54,69,0.12)'}" stroke="${col}" stroke-width="1" />`);
          parts.push(`<text x="${rx + 6}" y="${ry + 14}" fill="${col}" font-size="11" font-weight="700">${diff} (${pct}%)</text>`);
        } else if (d.tool === 'pattern' || d.tool === 'brush') {
          const dAttr = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
          parts.push(`<path d="${dAttr}" fill="none" stroke="${d.color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />`);
        } else if (d.tool === 'text') {
          parts.push(`<text x="${p0.x}" y="${p0.y}" fill="${d.color}" font-size="12" font-weight="600">${d.text ?? 'Note'}</text>`);
        } else if (d.tool === 'emoji') {
          parts.push(`<text x="${p0.x - 8}" y="${p0.y + 6}" font-size="18">${d.text ?? '🎯'}</text>`);
        }
      }
    }

    svg.innerHTML = parts.join('');
  };

  useImperativeHandle(ref, () => ({
    fitContent: () => chartRef.current?.timeScale().fitContent(),
    takeSnapshot: () => {
      const canvas = chartRef.current?.takeScreenshot();
      if (!canvas) return;
      const a = document.createElement('a');
      a.href = canvas.toDataURL();
      a.download = `${symbolItem.symbol}_${timeframe}.png`;
      a.click();
    },
    setVisibleRangePreset: (preset: RangePreset) => {
      const ts = chartRef.current?.timeScale();
      const bars = candlesDataRef.current;
      if (!ts || bars.length < 2) return;
      if (preset === 'ALL') {
        ts.fitContent();
        return;
      }
      const last = bars[bars.length - 1].time;
      const first = bars[0].time;
      let from = first;
      if (preset === 'YTD') {
        const yr = new Date(last * 1000).getUTCFullYear();
        from = Math.floor(Date.UTC(yr, 0, 1) / 1000);
      } else {
        const daysMap: Record<Exclude<RangePreset, 'ALL' | 'YTD'>, number> = {
          '1D': 1,
          '5D': 5,
          '1M': 30,
          '3M': 90,
          '6M': 180,
          '1Y': 365,
          '5Y': 1825,
        };
        from = last - daysMap[preset] * 86400;
      }
      const clampedFrom = Math.max(first, from);
      if (clampedFrom >= last) {
        ts.fitContent();
        return;
      }
      try {
        ts.setVisibleRange({ from: clampedFrom as UTCTimestamp, to: last as UTCTimestamp });
      } catch {
        ts.fitContent();
      }
    },
    scrollToDate: (isoDate: string) => {
      const ts = chartRef.current?.timeScale();
      const bars = candlesDataRef.current;
      if (!ts || bars.length < 2) return;
      const target = Math.floor(new Date(`${isoDate}T00:00:00Z`).getTime() / 1000);
      if (Number.isNaN(target)) return;
      const first = bars[0].time;
      const last = bars[bars.length - 1].time;
      if (target < first || target > last) {
        showMsg('Date outside loaded history');
        return;
      }
      const halfSpan = Math.max(3600, Math.floor((last - first) / 6));
      try {
        ts.setVisibleRange({
          from: Math.max(first, target - halfSpan) as UTCTimestamp,
          to: Math.min(last, target + halfSpan) as UTCTimestamp,
        });
      } catch {
        ts.fitContent();
      }
    },
    setAutoScale: () => {
      const scaleId = settings.scalesPlacement === 'Left' ? 'left' : 'right';
      chartRef.current?.priceScale(scaleId).applyOptions({ autoScale: true });
      chartRef.current?.timeScale().fitContent();
    },
    undo: () => {
      const prev = undoStackRef.current.pop();
      if (!prev) return;
      redoStackRef.current.push([...drawingsRef.current]);
      drawingsRef.current = prev;
      onDrawingsChange?.(prev);
      onHistoryChange?.(undoStackRef.current.length > 0, redoStackRef.current.length > 0);
      syncHlineDrawings();
      redrawSvg();
      setPosTick((t) => t + 1);
    },
    redo: () => {
      const next = redoStackRef.current.pop();
      if (!next) return;
      undoStackRef.current.push([...drawingsRef.current]);
      drawingsRef.current = next;
      onDrawingsChange?.(next);
      onHistoryChange?.(undoStackRef.current.length > 0, redoStackRef.current.length > 0);
      syncHlineDrawings();
      redrawSvg();
      setPosTick((t) => t + 1);
    },
    toggleDrawingVisible: (id: string) => {
      commitDrawings(drawingsRef.current.map((d) => (d.id === id ? { ...d, visible: !d.visible } : d)), false);
    },
    toggleDrawingLock: (id: string) => {
      commitDrawings(drawingsRef.current.map((d) => (d.id === id ? { ...d, locked: !d.locked } : d)), false);
    },
    deleteDrawing: (id: string) => {
      commitDrawings(drawingsRef.current.filter((d) => d.id !== id));
    },
  }));

  const applyBarsToChart = (bars: Candle[]) => {
    candlesDataRef.current = bars;
    const displayBars = chartType === 'heikin_ashi' ? toHeikinAshi(bars) : bars;
    const formatted = displayBars.map((c) => ({ ...c, time: c.time as UTCTimestamp }));

    candleRef.current?.setData(formatted);
    barRef.current?.setData(formatted);
    lineRef.current?.setData(formatted.map((c) => ({ time: c.time, value: c.close })));
    areaRef.current?.setData(formatted.map((c) => ({ time: c.time, value: c.close })));
    volRef.current?.setData(
      formatted.map((c) => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(8,153,129,0.28)' : 'rgba(242,54,69,0.28)',
      }))
    );

    ema20Ref.current?.setData(calcEMA(bars, 20));
    ema50Ref.current?.setData(calcEMA(bars, 50));
    sma20Ref.current?.setData(calcSMA(bars, 20));
    const bb = calcBollinger(bars, 20, 2);
    bbUpperRef.current?.setData(bb.upper);
    bbBasisRef.current?.setData(bb.basis);
    bbLowerRef.current?.setData(bb.lower);
    const rsiArr = calcRSI(bars, 14);
    setLatestRsi(rsiArr.length ? rsiArr[rsiArr.length - 1].value : null);

    fvgZonesRef.current = detectFairValueGaps(bars);
    if (bars.length) {
      setHudBar(bars[bars.length - 1]);
      onPriceUpdate?.(bars[bars.length - 1].close);
    }
    redrawSvg();
    setPosTick((t) => t + 1);
  };

  const syncPriceLines = (bars: Candle[], s: ChartSettings) => {
    highLowLinesRef.current.forEach((l) => candleRef.current?.removePriceLine(l));
    highLowLinesRef.current = [];
    if (!bars.length || !candleRef.current) return;

    if (s.highAndLow === 'Visible') {
      let maxH = -Infinity;
      let minL = Infinity;
      for (const b of bars) {
        if (b.high > maxH) maxH = b.high;
        if (b.low < minL) minL = b.low;
      }
      highLowLinesRef.current.push(
        candleRef.current.createPriceLine({ price: maxH, color: s.highAndLowColor, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'High' }),
        candleRef.current.createPriceLine({ price: minL, color: s.highAndLowColor, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Low' })
      );
    }

    if (s.prevDayClose === 'Visible' && bars.length > 1) {
      highLowLinesRef.current.push(
        candleRef.current.createPriceLine({ price: bars[bars.length - 2].close, color: s.prevDayCloseColor, lineWidth: 1, lineStyle: 3, axisLabelVisible: true, title: 'Prev Close' })
      );
    }

    if (s.bidAndAsk === 'Visible') {
      const last = bars[bars.length - 1].close;
      const spread = Math.max(last * 0.0001, 0.01);
      highLowLinesRef.current.push(
        candleRef.current.createPriceLine({ price: last - spread / 2, color: s.bidColor, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'Bid' }),
        candleRef.current.createPriceLine({ price: last + spread / 2, color: s.askColor, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'Ask' })
      );
    }
  };

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      layout: { background: { color: dark ? '#131722' : '#ffffff' }, textColor: dark ? '#d1d4dc' : '#131722' },
      grid: { vertLines: { visible: false, color: '#e0e3eb' }, horzLines: { visible: false, color: '#e0e3eb' } },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { borderColor: '#e0e3eb', timeVisible: true },
      rightPriceScale: { borderColor: '#e0e3eb' },
    });

    const candles = chart.addCandlestickSeries({ upColor: '#089981', downColor: '#f23645', borderUpColor: '#131722', borderDownColor: '#131722', wickUpColor: '#131722', wickDownColor: '#131722' });
    const barsSeries = chart.addBarSeries({ upColor: '#089981', downColor: '#f23645', visible: false });
    const line = chart.addLineSeries({ color: '#2962ff', lineWidth: 2, visible: false });
    const area = chart.addAreaSeries({ lineColor: '#2962ff', topColor: 'rgba(41,98,255,0.28)', bottomColor: 'rgba(41,98,255,0.02)', visible: false });
    const vol = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: '' });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    const ema20 = chart.addLineSeries({ color: '#2962ff', lineWidth: 1, priceLineVisible: false });
    const ema50 = chart.addLineSeries({ color: '#ff9800', lineWidth: 1, priceLineVisible: false, visible: false });
    const sma20 = chart.addLineSeries({ color: '#9c27b0', lineWidth: 1, priceLineVisible: false, visible: false });
    const bbUpper = chart.addLineSeries({ color: '#00bcd4', lineWidth: 1, priceLineVisible: false, visible: false });
    const bbBasis = chart.addLineSeries({ color: '#ff9800', lineWidth: 1, priceLineVisible: false, visible: false });
    const bbLower = chart.addLineSeries({ color: '#00bcd4', lineWidth: 1, priceLineVisible: false, visible: false });
    const cmp = chart.addLineSeries({ color: '#ff9800', lineWidth: 2, priceScaleId: 'compare', priceLineVisible: false, visible: false });

    chartRef.current = chart;
    candleRef.current = candles;
    barRef.current = barsSeries;
    lineRef.current = line;
    areaRef.current = area;
    volRef.current = vol;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;
    sma20Ref.current = sma20;
    bbUpperRef.current = bbUpper;
    bbBasisRef.current = bbBasis;
    bbLowerRef.current = bbLower;
    compareRef.current = cmp;

    const handleSync = () => {
      redrawSvg();
      setPosTick((t) => t + 1);
    };

    const ro = new ResizeObserver(() => {
      if (!containerRef.current) return;
      chart.applyOptions({ width: containerRef.current.clientWidth, height: containerRef.current.clientHeight });
      handleSync();
    });
    ro.observe(containerRef.current);
    chart.timeScale().subscribeVisibleTimeRangeChange(handleSync);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, []);

  // Global drag handler for Long/Short Position TP, SL, Width, and Move handles
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const activeSeries = getMainSeries();
      const chart = chartRef.current;
      const svg = svgRef.current;
      if (!drag || !activeSeries || !chart || !svg) return;

      const rect = svg.getBoundingClientRect();
      const priceAtCursor = activeSeries.coordinateToPrice(e.clientY - rect.top);
      const timeAtCursor = chart.timeScale().coordinateToTime(e.clientX - rect.left);

      drawingsRef.current = drawingsRef.current.map((d) => {
        if (d.id !== drag.id || !d.position || d.locked) return d;
        const p = { ...d.position };
        const isLong = d.tool === 'long_pos';

        if (drag.handle === 'tp' && priceAtCursor !== null) {
          p.tpPrice = isLong
            ? Math.max(p.entryPrice + 0.0001, Number(priceAtCursor))
            : Math.min(p.entryPrice - 0.0001, Number(priceAtCursor));
        } else if (drag.handle === 'sl' && priceAtCursor !== null) {
          p.slPrice = isLong
            ? Math.min(p.entryPrice - 0.0001, Number(priceAtCursor))
            : Math.max(p.entryPrice + 0.0001, Number(priceAtCursor));
        } else if (drag.handle === 'width' && timeAtCursor !== null) {
          if (Number(timeAtCursor) > Number(p.startTime)) p.endTime = timeAtCursor;
        } else if (drag.handle === 'move' && priceAtCursor !== null) {
          const startP = activeSeries.coordinateToPrice(drag.startY - rect.top);
          if (startP !== null) {
            const delta = Number(priceAtCursor) - Number(startP);
            p.entryPrice = drag.origEntry + delta;
            p.tpPrice = drag.origTp + delta;
            p.slPrice = drag.origSl + delta;
          }
        }
        return { ...d, position: p };
      });
      setPosTick((t) => t + 1);
    };

    const onUp = () => {
      if (!dragStateRef.current) return;
      dragStateRef.current = null;
      chartRef.current?.applyOptions({ handleScroll: true, handleScale: true });
      onDrawingsChange?.([...drawingsRef.current]);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onDrawingsChange]);

  useEffect(() => {
    const tfSec = (TIMEFRAMES.find((t) => t.value === timeframe) ?? TIMEFRAMES[2]).seconds;
    const tick = () => {
      const now = Math.floor(Date.now() / 1000);
      const rem = tfSec - (now % tfSec);
      const hrs = Math.floor(rem / 3600);
      const mins = Math.floor((rem % 3600) / 60);
      const secs = rem % 60;
      setCountdown(hrs > 0 ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}` : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [timeframe]);

  useEffect(() => {
    const mode = settings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal;
    const isLeft = settings.scalesPlacement === 'Left';
    const scaleId = isLeft ? 'left' : 'right';

    const bgTop = dark && settings.backgroundColor === '#ffffff' ? '#131722' : settings.backgroundColor;
    const bgBottom = dark && settings.backgroundGradientBottom === '#f1f5f9' ? '#1e222d' : settings.backgroundGradientBottom;
    const textCol = dark && settings.scaleTextColor === '#131722' ? '#d1d4dc' : settings.scaleTextColor;
    const lineCol = dark && settings.scaleLineColor === '#cbd5e1' ? '#2a2e39' : settings.scaleLineColor;

    const precisionMap: Record<ChartSettings['precision'], { precision: number; minMove: number } | null> = {
      Default: null,
      '1/100': { precision: 2, minMove: 0.01 },
      '1/1000': { precision: 3, minMove: 0.001 },
      '1/10000': { precision: 4, minMove: 0.0001 },
      '1/100000': { precision: 5, minMove: 0.00001 },
    };
    const pf = precisionMap[settings.precision];

    chartRef.current?.applyOptions({
      layout: {
        background: settings.backgroundMode === 'Gradient'
          ? { type: ColorType.VerticalGradient, topColor: bgTop, bottomColor: bgBottom }
          : { type: ColorType.Solid, color: bgTop },
        textColor: textCol,
        fontSize: settings.scaleFontSize,
      },
      grid: {
        vertLines: { visible: settings.showVertGrid, color: settings.vertGridColor },
        horzLines: { visible: settings.showHorzGrid, color: settings.horzGridColor },
      },
      crosshair: {
        mode: magnetOn ? CrosshairMode.Magnet : CrosshairMode.Normal,
        vertLine: { color: settings.crosshairColor },
        horzLine: { color: settings.crosshairColor },
      },
      timeScale: { borderColor: lineCol, rightOffset: settings.marginRightBars, timeVisible: true },
      rightPriceScale: { visible: !isLeft, mode, borderColor: lineCol },
      leftPriceScale: { visible: isLeft, mode, borderColor: lineCol },
      watermark: {
        visible: settings.watermarkMode !== 'None',
        text: settings.watermarkMode === 'Symbol' ? `${symbolItem.symbol} · ${timeframe}` : symbolItem.symbol,
        color: /^#[0-9a-f]{6}$/i.test(settings.watermarkColor) ? `${settings.watermarkColor}33` : settings.watermarkColor,
        fontSize: 42,
        horzAlign: 'center',
        vertAlign: 'center',
      },
    });

    chartRef.current?.priceScale(scaleId).applyOptions({
      scaleMargins: { top: settings.marginTop / 100, bottom: settings.marginBottom / 100 },
    });

    const isHollow = chartType === 'hollow';
    candleRef.current?.applyOptions({
      visible: chartType === 'candles' || chartType === 'hollow' || chartType === 'heikin_ashi',
      upColor: isHollow ? 'rgba(0,0,0,0)' : settings.showBody ? settings.upColor : 'rgba(0,0,0,0)',
      downColor: isHollow ? 'rgba(0,0,0,0)' : settings.showBody ? settings.downColor : 'rgba(0,0,0,0)',
      borderVisible: isHollow ? true : settings.showBorders,
      borderUpColor: isHollow ? settings.upColor : settings.borderUpColor,
      borderDownColor: isHollow ? settings.downColor : settings.borderDownColor,
      wickVisible: settings.showWick,
      wickUpColor: isHollow ? settings.upColor : settings.wickUpColor,
      wickDownColor: isHollow ? settings.downColor : settings.wickDownColor,
      lastValueVisible: settings.symbolLabel !== 'Hidden',
      priceLineVisible: settings.symbolLabel === 'Value, line',
      priceLineColor: settings.symbolLineColor,
      ...(pf ? { priceFormat: { type: 'price', precision: pf.precision, minMove: pf.minMove } } : {}),
    });
    barRef.current?.applyOptions({ visible: chartType === 'bars', upColor: settings.upColor, downColor: settings.downColor });
    lineRef.current?.applyOptions({ visible: chartType === 'line' });
    areaRef.current?.applyOptions({ visible: chartType === 'area' });

    const show = (t: ActiveIndicator['type']) => indicators.some((i) => i.type === t && i.visible);
    const labelVis = settings.indicatorsLabel !== 'Hidden';
    volRef.current?.applyOptions({ visible: settings.showVolume && show('volume') });
    ema20Ref.current?.applyOptions({ visible: show('ema20'), lastValueVisible: labelVis });
    ema50Ref.current?.applyOptions({ visible: show('ema50'), lastValueVisible: labelVis });
    sma20Ref.current?.applyOptions({ visible: show('sma20'), lastValueVisible: labelVis });
    const bbVis = show('bb');
    bbUpperRef.current?.applyOptions({ visible: bbVis, lastValueVisible: false });
    bbBasisRef.current?.applyOptions({ visible: bbVis, lastValueVisible: false });
    bbLowerRef.current?.applyOptions({ visible: bbVis, lastValueVisible: false });

    syncPriceLines(candlesDataRef.current, settings);
    syncHlineDrawings();
    redrawSvg();
    setPosTick((t) => t + 1);
  }, [dark, settings, chartType, indicators, magnetOn, hideDrawings, symbolItem.symbol, timeframe]);

  useEffect(() => {
    if (fullCandlesRef.current.length && replayIndex === null) {
      applyBarsToChart(fullCandlesRef.current);
    }
  }, [chartType]);

  // Sync alert & order price lines
  useEffect(() => {
    alertLinesRef.current.forEach((l) => candleRef.current?.removePriceLine(l));
    alertLinesRef.current = [];
    if (settings.showAlertLines && candleRef.current) {
      alerts
        .filter((a) => a.symbol === symbolItem.symbol && (!settings.onlyActiveAlerts || a.active))
        .forEach((a) => {
          alertLinesRef.current.push(
            candleRef.current!.createPriceLine({
              price: a.price,
              color: settings.alertLineColor,
              lineWidth: 1,
              lineStyle: 2,
              axisLabelVisible: true,
              title: `Alert ${a.condition === 'above' ? '↑' : '↓'}`,
            })
          );
        });
    }

    orderLinesRef.current.forEach((l) => candleRef.current?.removePriceLine(l));
    orderLinesRef.current = [];
    if (settings.showPositionsAndOrders && candleRef.current) {
      orders
        .filter((o) => o.symbol === symbolItem.symbol)
        .forEach((o) => {
          orderLinesRef.current.push(
            candleRef.current!.createPriceLine({
              price: o.entryPrice,
              color: o.side === 'BUY' ? '#2962ff' : '#f23645',
              lineWidth: 2,
              lineStyle: 0,
              axisLabelVisible: true,
              title: `${o.side} ${o.qty}`,
            })
          );
        });
    }
  }, [alerts, orders, symbolItem.symbol, settings.showAlertLines, settings.onlyActiveAlerts, settings.alertLineColor, settings.showPositionsAndOrders]);

  // Compare symbol overlay
  useEffect(() => {
    if (!compareSymbolItem || compareSymbolItem.symbol === symbolItem.symbol) {
      compareRef.current?.applyOptions({ visible: false });
      compareRef.current?.setData([]);
      return;
    }
    let cancelled = false;
    fetchHistoricalCandles(compareSymbolItem, timeframe).then(({ candles }) => {
      if (cancelled || !compareRef.current) return;
      compareRef.current.applyOptions({ visible: true });
      compareRef.current.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })));
    });
    return () => {
      cancelled = true;
    };
  }, [compareSymbolItem, symbolItem.symbol, timeframe]);

  // Replay mode setup & timer
  useEffect(() => {
    if (!replayActive) {
      setReplayIndex(null);
      setReplayPlaying(false);
      if (fullCandlesRef.current.length) {
        applyBarsToChart(fullCandlesRef.current);
      }
      return;
    }
    if (fullCandlesRef.current.length > 30) {
      const startIdx = Math.max(20, Math.floor(fullCandlesRef.current.length * 0.65));
      setReplayIndex(startIdx);
      applyBarsToChart(fullCandlesRef.current.slice(0, startIdx));
    }
  }, [replayActive]);

  useEffect(() => {
    if (!replayPlaying || replayIndex === null) return;
    const id = window.setInterval(() => {
      setReplayIndex((prev) => {
        if (prev === null || prev >= fullCandlesRef.current.length) {
          setReplayPlaying(false);
          return prev;
        }
        const next = prev + 1;
        applyBarsToChart(fullCandlesRef.current.slice(0, next));
        return next;
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [replayPlaying, replayIndex]);

  // Fetch symbol history & live feed
  useEffect(() => {
    let unsub = () => {};
    let cancelled = false;

    fetchHistoricalCandles(symbolItem, timeframe).then(({ candles, source }) => {
      if (cancelled) return;
      fullCandlesRef.current = candles;
      onSourceChange(source);
      applyBarsToChart(candles);
      syncPriceLines(candles, settings);
      if (candles.length) chartRef.current?.timeScale().fitContent();

      unsub = subscribeLiveCandle(symbolItem, timeframe, candles[candles.length - 1], (bar, label) => {
        if (cancelled) return;
        setLiveBadge(label);
        if (replayActive) return;

        const arr = fullCandlesRef.current;
        if (arr.length && arr[arr.length - 1].time === bar.time) {
          arr[arr.length - 1] = bar;
        } else {
          arr.push(bar);
        }
        const t = bar.time as UTCTimestamp;
        candleRef.current?.update({ ...bar, time: t });
        barRef.current?.update({ ...bar, time: t });
        lineRef.current?.update({ time: t, value: bar.close });
        areaRef.current?.update({ time: t, value: bar.close });
        volRef.current?.update({ time: t, value: bar.volume, color: bar.close >= bar.open ? 'rgba(8,153,129,0.28)' : 'rgba(242,54,69,0.28)' });
        setHudBar(bar);
        onPriceUpdate?.(bar.close);
      });
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [symbolItem, timeframe]);

  const toChartPoint = (e: React.MouseEvent<SVGSVGElement>): DrawingPoint | null => {
    const activeSeries = getMainSeries();
    if (!svgRef.current || !chartRef.current || !activeSeries) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const rawPrice = activeSeries.coordinateToPrice(e.clientY - rect.top);
    const time = chartRef.current.timeScale().coordinateToTime(e.clientX - rect.left);
    if (rawPrice === null || time === null) return null;

    let price: number = Number(rawPrice);
    if (magnetOn) {
      const bar = candlesDataRef.current.find((b) => b.time === Number(time));
      if (bar) {
        const candidates = [bar.open, bar.high, bar.low, bar.close];
        price = candidates.reduce((best, c) => (Math.abs(c - price) < Math.abs(best - price) ? c : best), bar.close);
      }
    }
    return { time, price };
  };

  const handleOverlayMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (tool === 'cursor' || tool === 'dot' || tool === 'arrow') return;
    if (lockedAll) {
      showMsg('Drawings are locked');
      return;
    }
    const pt = toChartPoint(e);
    if (!pt) return;

    if (tool === 'long_pos' || tool === 'short_pos') {
      const tfSec = (TIMEFRAMES.find((t) => t.value === timeframe) ?? TIMEFRAMES[2]).seconds;
      const bars = candlesDataRef.current;
      const recent = bars.slice(-20);
      const avgRange =
        recent.length > 0
          ? recent.reduce((sum, b) => sum + (b.high - b.low), 0) / recent.length
          : Math.max(pt.price * 0.004, 0.01);
      const risk = Math.max(avgRange * 1.5, pt.price * 0.002);
      const reward = risk * 2;
      const isLong = tool === 'long_pos';

      commitDrawings([
        ...drawingsRef.current,
        {
          id: `d_${Date.now()}`,
          tool,
          name: isLong ? 'Long Position' : 'Short Position',
          points: [pt],
          position: {
            entryPrice: pt.price,
            tpPrice: isLong ? pt.price + reward : pt.price - reward,
            slPrice: isLong ? pt.price - risk : pt.price + risk,
            startTime: pt.time,
            endTime: (Number(pt.time) + tfSec * 18) as UTCTimestamp,
          },
          color: isLong ? '#089981' : '#f23645',
          visible: true,
          locked: false,
        },
      ]);
      if (!stayInDrawing) setTool('cursor');
      return;
    }

    if (tool === 'brush') {
      isBrushingRef.current = true;
      brushPointsRef.current = [pt];
      return;
    }
    if (tool === 'text') {
      setTextModalPos(pt);
      setTextInput('');
      return;
    }
    if (tool === 'emoji') {
      commitDrawings([
        ...drawingsRef.current,
        { id: `d_${Date.now()}`, tool: 'emoji', name: `Emoji ${selectedEmoji}`, points: [pt], color: '#2962ff', text: selectedEmoji, visible: true, locked: false },
      ]);
      if (!stayInDrawing) setTool('cursor');
      return;
    }
    if (tool === 'hline' || tool === 'vline') {
      commitDrawings([
        ...drawingsRef.current,
        { id: `d_${Date.now()}`, tool, name: tool === 'hline' ? `H-Line ${pt.price.toFixed(2)}` : 'Vertical Line', points: [pt], color: '#2962ff', visible: true, locked: false },
      ]);
      if (!stayInDrawing) setTool('cursor');
      return;
    }
    if (tool === 'pattern') {
      draftPointsRef.current.push(pt);
      if (draftPointsRef.current.length >= 4) {
        commitDrawings([
          ...drawingsRef.current,
          { id: `d_${Date.now()}`, tool: 'pattern', name: 'XABCD Pattern', points: [...draftPointsRef.current], color: '#2962ff', visible: true, locked: false },
        ]);
        draftPointsRef.current = [];
        if (!stayInDrawing) setTool('cursor');
      } else {
        showMsg(`Pattern point ${draftPointsRef.current.length}/4`);
      }
      return;
    }

    if (draftPointsRef.current.length === 0) {
      draftPointsRef.current = [pt];
      showMsg('Click second point');
    } else {
      const p0 = draftPointsRef.current[0];
      draftPointsRef.current = [];

      const activeSeries = getMainSeries();
      const xA = chartRef.current?.timeScale().timeToCoordinate(p0.time);
      const yA = activeSeries?.priceToCoordinate(p0.price);
      const xB = chartRef.current?.timeScale().timeToCoordinate(pt.time);
      const yB = activeSeries?.priceToCoordinate(pt.price);
      if (
        xA !== null &&
        xA !== undefined &&
        yA !== null &&
        yA !== undefined &&
        xB !== null &&
        xB !== undefined &&
        yB !== null &&
        yB !== undefined &&
        Math.hypot(xB - xA, yB - yA) < 6
      ) {
        showMsg('Drag or click two distinct points');
        return;
      }

      if (tool === 'zoom') {
        const tA = Number(p0.time);
        const tB = Number(pt.time);
        if (tA !== tB) {
          try {
            chartRef.current?.timeScale().setVisibleRange({
              from: Math.min(tA, tB) as UTCTimestamp,
              to: Math.max(tA, tB) as UTCTimestamp,
            });
          } catch {
            chartRef.current?.timeScale().fitContent();
          }
        }
        setTool('cursor');
        return;
      }

      const nameMap: Record<string, string> = {
        trend: 'Trend Line',
        ray: 'Ray',
        fib: 'Fib Retracement',
        box: 'Rectangle',
        circle: 'Circle',
        measure: 'Price Range',
      };
      commitDrawings([
        ...drawingsRef.current,
        { id: `d_${Date.now()}`, tool, name: nameMap[tool] ?? tool, points: [p0, pt], color: '#2962ff', visible: true, locked: false },
      ]);
      if (!stayInDrawing) setTool('cursor');
    }
  };

  const handleOverlayMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isBrushingRef.current || tool !== 'brush') return;
    const pt = toChartPoint(e);
    if (pt) brushPointsRef.current.push(pt);
  };

  const handleOverlayMouseUp = () => {
    if (!isBrushingRef.current || tool !== 'brush') return;
    isBrushingRef.current = false;
    if (brushPointsRef.current.length > 1) {
      commitDrawings([
        ...drawingsRef.current,
        { id: `d_${Date.now()}`, tool: 'brush', name: 'Brush Stroke', points: [...brushPointsRef.current], color: '#2962ff', visible: true, locked: false },
      ]);
    }
    brushPointsRef.current = [];
    if (!stayInDrawing) setTool('cursor');
  };

  const clearDrawings = () => {
    if (lockedAll) {
      showMsg('Drawings are locked');
      return;
    }
    commitDrawings([]);
    showMsg('Drawings cleared');
  };

  const toolBtnCls = (active: boolean) =>
    `relative grid h-8 w-8 place-items-center rounded-md transition ${
      active
        ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]'
        : 'text-[#131722] hover:bg-[#f0f3fa] dark:text-[#d1d4dc] dark:hover:bg-[#2a2e39]'
    }`;

  const cursorClass =
    tool === 'arrow'
      ? 'cursor-default'
      : tool !== 'cursor' && tool !== 'dot'
        ? 'pointer-events-auto cursor-crosshair'
        : 'pointer-events-none';

  return (
    <div className="flex h-full min-w-0 gap-[1px]">
      {/* Left Drawing Toolbar (52px) */}
      <aside className="tv-surface relative flex w-[52px] shrink-0 flex-col items-center justify-between py-1.5 select-none">
        <div className="flex flex-col items-center gap-0.5">
          {/* Cursor group */}
          <div className="relative flex items-center">
            <button onClick={() => setTool('cursor')} className={toolBtnCls(tool === 'cursor' || tool === 'dot' || tool === 'arrow')} title="Crosshair / Cursor">
              <Crosshair className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'cursor' ? null : 'cursor')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'cursor' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-32 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                {(['cursor', 'dot', 'arrow'] as const).map((c) => (
                  <button key={c} onClick={() => { setTool(c); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left capitalize hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">{c}</button>
                ))}
              </div>
            )}
          </div>

          {/* Trend-line group */}
          <div className="relative flex items-center">
            <button onClick={() => setTool('trend')} className={toolBtnCls(tool === 'trend' || tool === 'ray' || tool === 'hline' || tool === 'vline')} title="Trend-line tools">
              <TrendingUp className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'trend' ? null : 'trend')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'trend' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-36 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                <button onClick={() => { setTool('trend'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Trend line</button>
                <button onClick={() => { setTool('ray'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Ray</button>
                <button onClick={() => { setTool('hline'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Horizontal line</button>
                <button onClick={() => { setTool('vline'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Vertical line</button>
              </div>
            )}
          </div>

          <button onClick={() => setTool('fib')} className={toolBtnCls(tool === 'fib')} title="Fib retracement">
            <AlignJustify className="h-[17px] w-[17px]" />
          </button>

          <button onClick={() => setTool('pattern')} className={toolBtnCls(tool === 'pattern')} title="Pattern (XABCD)">
            <GitFork className="h-[17px] w-[17px]" />
          </button>

          {/* Forecasting (Long / Short Position) */}
          <div className="relative flex items-center">
            <button onClick={() => setTool(tool === 'short_pos' ? 'short_pos' : 'long_pos')} className={toolBtnCls(tool === 'long_pos' || tool === 'short_pos')} title="Long / Short Position">
              {tool === 'short_pos' ? <ShortPositionIcon /> : <LongPositionIcon />}
            </button>
            <button onClick={() => setFlyout(flyout === 'forecast' ? null : 'forecast')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'forecast' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-40 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                <button onClick={() => { setTool('long_pos'); setFlyout(null); }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
                  <LongPositionIcon /><span>Long position</span>
                </button>
                <button onClick={() => { setTool('short_pos'); setFlyout(null); }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
                  <ShortPositionIcon /><span>Short position</span>
                </button>
              </div>
            )}
          </div>

          {/* Shapes */}
          <div className="relative flex items-center">
            <button onClick={() => setTool('box')} className={toolBtnCls(tool === 'box' || tool === 'circle' || tool === 'brush')} title="Shapes & Brush">
              <Brush className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'shape' ? null : 'shape')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'shape' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-36 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                <button onClick={() => { setTool('box'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Rectangle</button>
                <button onClick={() => { setTool('circle'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Circle</button>
                <button onClick={() => { setTool('brush'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Brush</button>
              </div>
            )}
          </div>

          <button onClick={() => setTool('text')} className={toolBtnCls(tool === 'text')} title="Text annotation">
            <Type className="h-[17px] w-[17px]" />
          </button>

          {/* Emoji */}
          <div className="relative flex items-center">
            <button onClick={() => setTool('emoji')} className={toolBtnCls(tool === 'emoji')} title="Emoji marker">
              <Smile className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'emoji' ? null : 'emoji')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'emoji' && (
              <div className="tv-surface absolute left-11 top-0 z-40 flex gap-1 rounded border border-[#e0e3eb] p-1.5 shadow-lg dark:border-[#2a2e39]">
                {EMOJI_CHOICES.map((em) => (
                  <button key={em} onClick={() => { setSelectedEmoji(em); setTool('emoji'); setFlyout(null); }} className="rounded p-1 hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="my-1 h-px w-7 bg-[#e0e3eb] dark:bg-[#2a2e39]" />

          <button onClick={() => setTool('measure')} className={toolBtnCls(tool === 'measure')} title="Measure">
            <Ruler className="h-[17px] w-[17px]" />
          </button>
          <button onClick={() => setTool('zoom')} className={toolBtnCls(tool === 'zoom')} title="Zoom in (drag box)">
            <ZoomIn className="h-[17px] w-[17px]" />
          </button>

          <div className="my-1 h-px w-7 bg-[#e0e3eb] dark:bg-[#2a2e39]" />

          <button onClick={() => setMagnetOn((v) => !v)} className={toolBtnCls(magnetOn)} title="Magnet mode (OHLC snap)">
            <Magnet className="h-[17px] w-[17px]" />
          </button>
          <button onClick={() => setStayInDrawing((v) => !v)} className={toolBtnCls(stayInDrawing)} title="Stay in drawing mode">
            <span className="text-[10px] font-bold">Pin</span>
          </button>
          <button onClick={() => setLockedAll((v) => !v)} className={toolBtnCls(lockedAll)} title="Lock all drawings">
            <Lock className="h-[17px] w-[17px]" />
          </button>
          <button onClick={() => setHideDrawings((v) => !v)} className={toolBtnCls(hideDrawings)} title="Hide all drawings">
            {hideDrawings ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
          </button>
        </div>

        <button onClick={clearDrawings} className="grid h-8 w-8 place-items-center rounded-md text-[#787b86] hover:bg-[#f0f3fa] hover:text-[#f23645] dark:hover:bg-[#2a2e39]" title="Remove all drawings">
          <Trash2 className="h-[17px] w-[17px]" />
        </button>
      </aside>

      {/* Main Chart Canvas */}
      <main className="tv-surface relative min-w-0 flex-1 overflow-hidden">
        {/* Top-Left Legend + BUY/SELL + Indicator Rows */}
        <div className="pointer-events-none absolute left-3 top-2.5 z-10 flex flex-col gap-1">
          {settings.showTitle && (
            <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
              {settings.showLogo && (
                <span className="grid h-[18px] w-[18px] place-items-center rounded-full text-[9px] font-bold text-white" style={{ backgroundColor: symbolItem.color }}>
                  {symbolItem.tag}
                </span>
              )}
              <span className="text-[#131722] dark:text-[#d1d4dc]">
                {settings.titleMode === 'Ticker'
                  ? `${symbolItem.symbol} \u00B7 ${timeframe}`
                  : `${symbolItem.name} \u00B7 ${timeframe} \u00B7 ${symbolItem.exchange}`}
              </span>
              {settings.showMarketStatus && (
                <span className="inline-flex items-center gap-1 text-[11px] font-normal text-[#089981]">
                  <span className="h-2 w-2 rounded-full bg-[#089981]" />
                  <span>{liveBadge}</span>
                </span>
              )}
              {settings.countdownToBarClose && (
                <span className="rounded bg-[#f0f3fa] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[#787b86] dark:bg-[#2a2e39]">
                  {countdown}
                </span>
              )}
              {compareSymbolItem && (
                <span className="pointer-events-auto inline-flex items-center gap-1 rounded bg-[#ff9800]/15 px-1.5 py-0.5 text-[11px] font-medium text-[#ff9800]">
                  vs {compareSymbolItem.symbol}
                  <button onClick={onClearCompare} className="hover:text-[#f23645]"><X className="h-3 w-3" /></button>
                </span>
              )}
            </div>
          )}

          {(settings.showOhlc || settings.showBarChange || settings.showVolumeStatus) && hudBar && (
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-[#787b86]">
              {settings.showOhlc && (
                <>
                  <span>O<b className={`ml-0.5 font-normal ${hudBar.close >= hudBar.open ? 'text-[#089981]' : 'text-[#f23645]'}`}>{hudBar.open}</b></span>
                  <span>H<b className={`ml-0.5 font-normal ${hudBar.close >= hudBar.open ? 'text-[#089981]' : 'text-[#f23645]'}`}>{hudBar.high}</b></span>
                  <span>L<b className={`ml-0.5 font-normal ${hudBar.close >= hudBar.open ? 'text-[#089981]' : 'text-[#f23645]'}`}>{hudBar.low}</b></span>
                  <span>C<b className={`ml-0.5 font-normal ${hudBar.close >= hudBar.open ? 'text-[#089981]' : 'text-[#f23645]'}`}>{hudBar.close}</b></span>
                </>
              )}
              {settings.showBarChange && (() => {
                const diff = hudBar.close - hudBar.open;
                const pct = hudBar.open ? (diff / hudBar.open) * 100 : 0;
                const sign = diff >= 0 ? '+' : '';
                return <span className={diff >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}>{`${sign}${diff.toFixed(2)} (${sign}${pct.toFixed(2)}%)`}</span>;
              })()}
              {settings.showVolumeStatus && <span>Vol <b className="font-normal text-[#131722] dark:text-[#d1d4dc]">{hudBar.volume.toLocaleString()}</b></span>}
            </div>
          )}

          {settings.showBuySell && hudBar && (
            <div className="pointer-events-auto mt-0.5 flex items-center gap-1.5">
              <button
                onClick={() => {
                  onQuickOrder?.('SELL', hudBar.close);
                  showMsg(`SELL ${symbolItem.symbol} @ ${hudBar.close}`);
                }}
                className="flex min-w-[70px] flex-col items-center rounded border border-[#f23645] bg-white/95 px-2 py-0.5 text-[11px] font-bold leading-tight text-[#f23645] hover:bg-[#f23645]/10 dark:bg-[#131722]/90"
              >
                <span className="tabular-nums">{hudBar.close}</span>
                <span className="text-[9px] font-semibold">SELL</span>
              </button>
              <span className="text-[11px] tabular-nums text-[#787b86]">0.0</span>
              <button
                onClick={() => {
                  onQuickOrder?.('BUY', hudBar.close);
                  showMsg(`BUY ${symbolItem.symbol} @ ${hudBar.close}`);
                }}
                className="flex min-w-[70px] flex-col items-center rounded border border-[#2962ff] bg-white/95 px-2 py-0.5 text-[11px] font-bold leading-tight text-[#2962ff] hover:bg-[#2962ff]/10 dark:bg-[#131722]/90"
              >
                <span className="tabular-nums">{hudBar.close}</span>
                <span className="text-[9px] font-semibold">BUY</span>
              </button>
            </div>
          )}

          {/* Active Indicator Legend Rows */}
          {settings.showIndicatorTitles && indicators.length > 0 && (
            <div className="pointer-events-auto mt-0.5 flex flex-col gap-0.5 text-[11px]">
              {indicators.map((ind) => (
                <div key={ind.id} className="inline-flex w-fit items-center gap-1.5 rounded bg-white/75 px-1.5 py-0.5 text-[#131722] dark:bg-[#131722]/75 dark:text-[#d1d4dc]">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ind.color }} />
                  <span className={!ind.visible ? 'opacity-45 line-through' : ''}>
                    {ind.name} {settings.showIndicatorInputs ? `(${ind.params})` : ''}
                    {ind.type === 'rsi' && latestRsi !== null && settings.showIndicatorValues ? ` · ${latestRsi}` : ''}
                  </span>
                  <button onClick={() => onToggleIndicatorVisible?.(ind.id)} className="text-[#787b86] hover:text-[#131722] dark:hover:text-white">
                    {ind.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  </button>
                  <button onClick={() => onDeleteIndicator?.(ind.id)} className="text-[#787b86] hover:text-[#f23645]">
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Floating Favorite Drawing Tools Bar */}
        <div className="absolute right-20 top-10 z-20 hidden items-center gap-0.5 rounded-md border border-[#e0e3eb] bg-white/95 px-1.5 py-1 shadow-md sm:flex dark:border-[#2a2e39] dark:bg-[#1e222d]/95">
          <GripVertical className="mr-0.5 h-3.5 w-3.5 text-[#787b86]" />
          <button onClick={() => setTool('trend')} title="Trend line" className={`rounded p-1 ${tool === 'trend' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><TrendingUp className="h-4 w-4" /></button>
          <button onClick={() => setTool('short_pos')} title="Short position" className={`rounded p-1 ${tool === 'short_pos' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><ShortPositionIcon /></button>
          <button onClick={() => setTool('box')} title="Rectangle" className={`rounded p-1 ${tool === 'box' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><Square className="h-4 w-4" /></button>
          <button onClick={() => setTool('long_pos')} title="Long position" className={`rounded p-1 ${tool === 'long_pos' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><LongPositionIcon /></button>
          <button onClick={() => setTool('fib')} title="Fib retracement" className={`rounded p-1 ${tool === 'fib' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><AlignJustify className="h-4 w-4" /></button>
        </div>

        <div ref={containerRef} className="h-full w-full" />

        {/* Passive SVG layer (FVG zones & lines) */}
        <svg
          ref={svgRef}
          onMouseDown={handleOverlayMouseDown}
          onMouseMove={handleOverlayMouseMove}
          onMouseUp={handleOverlayMouseUp}
          className={`absolute inset-0 z-10 h-full w-full ${cursorClass}`}
        />

        {/* Interactive SVG layer for Long / Short Position handles */}
        <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full">
          {!hideDrawings &&
            posTick >= 0 &&
            drawingsRef.current
              .filter((d) => (d.tool === 'long_pos' || d.tool === 'short_pos') && d.visible && d.position)
              .map((d) => {
                const pos = d.position!;
                const chart = chartRef.current;
                const series = getMainSeries();
                if (!chart || !series) return null;
                const x1 = chart.timeScale().timeToCoordinate(pos.startTime);
                const x2 = chart.timeScale().timeToCoordinate(pos.endTime);
                const yEntry = series.priceToCoordinate(pos.entryPrice);
                const yTp = series.priceToCoordinate(pos.tpPrice);
                const ySl = series.priceToCoordinate(pos.slPrice);
                if (x1 === null || yEntry === null || yTp === null || ySl === null) return null;

                const left = x1;
                const width = Math.max(80, (x2 ?? x1 + 140) - x1);
                const risk = Math.abs(pos.entryPrice - pos.slPrice);
                const reward = Math.abs(pos.tpPrice - pos.entryPrice);
                const rr = risk > 0 ? (reward / risk).toFixed(2) : '0.00';
                const tpPct = pos.entryPrice > 0 ? ((reward / pos.entryPrice) * 100).toFixed(2) : '0.00';
                const slPct = pos.entryPrice > 0 ? ((risk / pos.entryPrice) * 100).toFixed(2) : '0.00';

                const startDrag = (handle: 'tp' | 'sl' | 'width' | 'move') => (e: React.PointerEvent) => {
                  e.stopPropagation();
                  if (lockedAll || d.locked) {
                    showMsg('Drawing is locked');
                    return;
                  }
                  chart.applyOptions({ handleScroll: false, handleScale: false });
                  dragStateRef.current = {
                    id: d.id,
                    handle,
                    startY: e.clientY,
                    origEntry: pos.entryPrice,
                    origTp: pos.tpPrice,
                    origSl: pos.slPrice,
                  };
                };

                return (
                  <g key={d.id} className="pointer-events-auto">
                    <rect
                      x={left}
                      y={Math.min(yEntry, yTp)}
                      width={width}
                      height={Math.max(4, Math.abs(yTp - yEntry))}
                      fill="rgba(8,153,129,0.22)"
                      stroke="#089981"
                      strokeWidth="1"
                    />
                    <rect
                      x={left}
                      y={Math.min(yEntry, ySl)}
                      width={width}
                      height={Math.max(4, Math.abs(ySl - yEntry))}
                      fill="rgba(242,54,69,0.22)"
                      stroke="#f23645"
                      strokeWidth="1"
                    />
                    <line
                      x1={left}
                      y1={yEntry}
                      x2={left + width}
                      y2={yEntry}
                      stroke="#787b86"
                      strokeWidth="5"
                      className="cursor-move opacity-70"
                      onPointerDown={startDrag('move')}
                    />
                    <text x={left + 6} y={yTp + (yTp < yEntry ? 12 : -4)} fill="#089981" fontSize="10" fontWeight="700" className="pointer-events-none select-none">
                      {`Target: ${pos.tpPrice.toFixed(2)} (+${tpPct}%)`}
                    </text>
                    <text x={left + 6} y={yEntry - 5} fill={dark ? '#d1d4dc' : '#131722'} fontSize="10" fontWeight="700" className="pointer-events-none select-none">
                      {`${d.tool === 'long_pos' ? 'Long' : 'Short'} · R:R ${rr}`}
                    </text>
                    <text x={left + 6} y={ySl + (ySl > yEntry ? -4 : 12)} fill="#f23645" fontSize="10" fontWeight="700" className="pointer-events-none select-none">
                      {`Stop: ${pos.slPrice.toFixed(2)} (-${slPct}%)`}
                    </text>
                    <circle cx={left + width / 2} cy={yTp} r="5" fill="#ffffff" stroke="#089981" strokeWidth="2" className="cursor-ns-resize" onPointerDown={startDrag('tp')} />
                    <circle cx={left + width / 2} cy={ySl} r="5" fill="#ffffff" stroke="#f23645" strokeWidth="2" className="cursor-ns-resize" onPointerDown={startDrag('sl')} />
                    <circle cx={left + width} cy={yEntry} r="5" fill="#ffffff" stroke="#2962ff" strokeWidth="2" className="cursor-ew-resize" onPointerDown={startDrag('width')} />
                    <g
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitDrawings(drawingsRef.current.filter((item) => item.id !== d.id));
                      }}
                    >
                      <circle cx={left + width - 10} cy={yEntry - 10} r="7" fill="#131722" fillOpacity="0.75" />
                      <text x={left + width - 13.5} y={yEntry - 6.5} fill="#ffffff" fontSize="10" fontWeight="700">×</text>
                    </g>
                  </g>
                );
              })}
        </svg>

        {/* Bar Replay Controls */}
        {replayActive && (
          <div className="tv-surface absolute bottom-12 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[#e0e3eb] px-3 py-1.5 text-xs shadow-xl dark:border-[#2a2e39]">
            <span className="font-semibold text-[#2962ff]">Replay</span>
            <button onClick={() => setReplayPlaying((v) => !v)} className="rounded p-1 hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
              {replayPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button
              onClick={() => {
                if (replayIndex !== null && replayIndex < fullCandlesRef.current.length) {
                  const next = replayIndex + 1;
                  setReplayIndex(next);
                  applyBarsToChart(fullCandlesRef.current.slice(0, next));
                }
              }}
              title="Step forward"
              className="rounded p-1 hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]"
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <span className="tabular-nums text-[#787b86]">
              {replayIndex ?? 0}/{fullCandlesRef.current.length}
            </span>
            <button onClick={onCloseReplay} className="rounded px-1.5 py-0.5 text-[#f23645] hover:bg-[#f23645]/10">Exit</button>
          </div>
        )}

        {/* Inline Text Annotation Prompt */}
        {textModalPos && (
          <div className="tv-surface absolute left-1/2 top-24 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[#e0e3eb] p-2 shadow-xl dark:border-[#2a2e39]">
            <input
              autoFocus
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Chart note..."
              className="rounded border border-[#e0e3eb] bg-transparent px-2 py-1 text-xs outline-none dark:border-[#2a2e39]"
            />
            <button
              onClick={() => {
                if (textInput.trim()) {
                  commitDrawings([
                    ...drawingsRef.current,
                    { id: `d_${Date.now()}`, tool: 'text', name: `Text: ${textInput.trim()}`, points: [textModalPos], color: '#2962ff', text: textInput.trim(), visible: true, locked: false },
                  ]);
                }
                setTextModalPos(null);
                if (!stayInDrawing) setTool('cursor');
              }}
              className="rounded bg-[#2962ff] px-2.5 py-1 text-xs font-semibold text-white"
            >
              Add
            </button>
            <button onClick={() => setTextModalPos(null)} className="text-xs text-[#787b86]">Cancel</button>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-8 left-3 z-10 text-[13px] font-bold tracking-tight text-[#131722]/75 dark:text-[#d1d4dc]/50">
          TradingView
        </div>

        {settings.currencyAndUnit !== 'Hidden' && (
          <div className="pointer-events-none absolute right-20 top-2 z-10 rounded border border-[#e0e3eb] bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[#131722] dark:border-[#2a2e39] dark:bg-[#1e222d]/90 dark:text-[#d1d4dc]">
            USD
          </div>
        )}

        {settings.scaleModes !== 'Hidden' && (
          <div className="absolute bottom-8 right-20 z-10 flex gap-1">
            <button
              onClick={() => {
                const scaleId = settings.scalesPlacement === 'Left' ? 'left' : 'right';
                chartRef.current?.priceScale(scaleId).applyOptions({ autoScale: true });
              }}
              title="Auto scale"
              className="rounded border border-[#e0e3eb] bg-white/90 px-1.5 py-0.5 text-[11px] font-semibold text-[#131722] hover:bg-[#f0f3fa] dark:border-[#2a2e39] dark:bg-[#1e222d]/90 dark:text-[#d1d4dc]"
            >
              A
            </button>
            {onToggleLogScale && (
              <button
                onClick={onToggleLogScale}
                title="Logarithmic scale"
                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                  settings.logScale
                    ? 'border-[#2962ff] bg-[#2962ff]/15 text-[#2962ff]'
                    : 'border-[#e0e3eb] bg-white/90 text-[#131722] hover:bg-[#f0f3fa] dark:border-[#2a2e39] dark:bg-[#1e222d]/90 dark:text-[#d1d4dc]'
                }`}
              >
                L
              </button>
            )}
          </div>
        )}

        {toast && (
          <div className="absolute bottom-9 left-1/2 z-20 -translate-x-1/2 rounded-md bg-[#131722] px-3 py-1.5 text-xs text-white shadow-lg dark:bg-[#2a2e39]">
            {toast}
          </div>
        )}
      </main>
    </div>
  );
});

export default TradingChart;