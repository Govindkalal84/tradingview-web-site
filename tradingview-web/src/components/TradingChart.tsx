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
  type SeriesMarker,
  type SeriesType,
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
  SlidersHorizontal,
  Smile,
  Square,
  Trash2,
  TrendingUp,
  Type,
  X,
  ZoomIn,
} from 'lucide-react';
import type { RangePreset } from '@/components/BottomToolbar';
import ColorPickerPopover from '@/components/ColorPickerPopover';
import LongPositionOverlay from '@/components/LongPositionOverlay';
import { fetchBackendOrderBlocks, fetchHistoricalCandles } from '@/services/historyApi';
import {
  aggregateTo1h,
  alignBackendOrderBlocks,
  calcBollinger,
  calcEMA,
  calcRSI,
  calcSMA,
  calcSupertrend,
  detectActualBuySell,
  detectFairValueGaps,
  detectFakeBuySell,
  detectOrderBlocks,
  detectSupplyDemandZones,
  getTimeframeBias,
  toHeikinAshi,
  type FvgZone,
  type OrderBlockZone,
  type SupplyDemandZone,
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
  LongPosition,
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
  onUpdateIndicator?: (id: string, patch: Partial<ActiveIndicator>) => void;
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

function parseColorRgba(color: string | undefined, fallbackRgb: [number, number, number], fallbackAlpha: number) {
  const c = (color ?? '').trim();
  const rgba = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (rgba) {
    return {
      r: Math.min(255, Number(rgba[1])),
      g: Math.min(255, Number(rgba[2])),
      b: Math.min(255, Number(rgba[3])),
      a: rgba[4] !== undefined ? Math.min(1, Math.max(0, Number(rgba[4]))) : 1,
    };
  }
  if (/^#[0-9a-f]{6}$/i.test(c)) {
    return {
      r: parseInt(c.slice(1, 3), 16),
      g: parseInt(c.slice(3, 5), 16),
      b: parseInt(c.slice(5, 7), 16),
      a: fallbackAlpha,
    };
  }
  return { r: fallbackRgb[0], g: fallbackRgb[1], b: fallbackRgb[2], a: fallbackAlpha };
}

function deriveZoneColors(color: string | undefined, fallbackRgb: [number, number, number], fallbackAlpha = 0.12) {
  const { r, g, b, a } = parseColorRgba(color, fallbackRgb, fallbackAlpha);
  return {
    fill: (mult = 1) => `rgba(${r}, ${g}, ${b}, ${Math.min(0.9, Math.max(0.02, a * mult)).toFixed(3)})`,
    stroke: `rgba(${r}, ${g}, ${b}, ${Math.min(0.8, Math.max(0.25, a * 3.2)).toFixed(2)})`,
    text: `rgba(${r}, ${g}, ${b}, ${Math.min(0.92, Math.max(0.55, a * 4.5)).toFixed(2)})`,
  };
}

function setColorOpacity(color: string, opacityPct: number): string {
  const { r, g, b } = parseColorRgba(color, [16, 185, 129], 0.12);
  const a = Number((Math.min(100, Math.max(0, opacityPct)) / 100).toFixed(2));
  return a === 1
    ? `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
    : `rgba(${r}, ${g}, ${b}, ${a})`;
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
    onUpdateIndicator,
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
  const supertrendRef = useRef<ISeriesApi<'Line'> | null>(null);
  const compareRef = useRef<ISeriesApi<'Line'> | null>(null);

  const highLowLinesRef = useRef<IPriceLine[]>([]);
  const alertLinesRef = useRef<IPriceLine[]>([]);
  const orderLinesRef = useRef<IPriceLine[]>([]);
  const hlineDrawingsRef = useRef<IPriceLine[]>([]);

  const fullCandlesRef = useRef<Candle[]>([]);
  const candlesDataRef = useRef<Candle[]>([]);
  const candles1hRef = useRef<Candle[]>([]);
  const candles5mRef = useRef<Candle[]>([]);
  const fvgZonesRef = useRef<FvgZone[]>([]);
  const sdZonesRef = useRef<SupplyDemandZone[]>([]);
  const sdMarkersRef = useRef<SeriesMarker<Time>[]>([]);
  const orderBlocksRef = useRef<OrderBlockZone[]>([]);
  const obMarkersRef = useRef<SeriesMarker<Time>[]>([]);
  const backendOrderBlocksRef = useRef<{ blocks: OrderBlockZone[]; source: string } | null>(null);
  const actualMarkersRef = useRef<SeriesMarker<Time>[]>([]);
  const fakeMarkersRef = useRef<SeriesMarker<Time>[]>([]);
  const supertrendMarkersRef = useRef<SeriesMarker<Time>[]>([]);
  const indicatorsRef = useRef<ActiveIndicator[]>(indicators);
  indicatorsRef.current = indicators;
  const timeframeRef = useRef<Timeframe>(timeframe);
  timeframeRef.current = timeframe;
  const drawingsRef = useRef<ChartDrawing[]>([]);
  const undoStackRef = useRef<ChartDrawing[][]>([]);
  const redoStackRef = useRef<ChartDrawing[][]>([]);
  const draftPointsRef = useRef<DrawingPoint[]>([]);
  const brushPointsRef = useRef<DrawingPoint[]>([]);
  const isBrushingRef = useRef(false);

  const chartTypeRef = useRef<ChartStyleType>(chartType);
  chartTypeRef.current = chartType;

  const [, setChartReadyTick] = useState(0);
  const [positions, setPositions] = useState<LongPosition[]>([]);
  const [isLongToolActive, setIsLongToolActive] = useState(false);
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
  const [actualSummary, setActualSummary] = useState<string | null>(null);
  const [fakeSummary, setFakeSummary] = useState<string | null>(null);
  const [sdSummary, setSdSummary] = useState<string | null>(null);
  const [obSummary, setObSummary] = useState<string | null>(null);
  const [editingIndId, setEditingIndId] = useState<string | null>(null);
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

  const getMainSeries = (): ISeriesApi<SeriesType> | null => {
    if (chartTypeRef.current === 'line') return lineRef.current as ISeriesApi<SeriesType> | null;
    if (chartTypeRef.current === 'area') return areaRef.current as ISeriesApi<SeriesType> | null;
    if (chartTypeRef.current === 'bars') return barRef.current as ISeriesApi<SeriesType> | null;
    return candleRef.current as ISeriesApi<SeriesType> | null;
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

  const syncMarkers = (currentIndicators: ActiveIndicator[]) => {
    const activeSeries = getMainSeries();
    const findInd = (t: ActiveIndicator['type']) => currentIndicators.find((i) => i.type === t && i.visible);
    const recolor = (list: SeriesMarker<Time>[], ind: ActiveIndicator | undefined) => {
      if (!ind) return [];
      return list.map((m) => {
        const isBull = m.position === 'belowBar';
        const custom = isBull ? ind.bullColor : ind.bearColor;
        if (!custom) return m;
        const { r, g, b } = parseColorRgba(custom, isBull ? [8, 153, 129] : [242, 54, 69], 1);
        return { ...m, color: `rgb(${r}, ${g}, ${b})` };
      });
    };

    const merged: SeriesMarker<Time>[] = [
      ...recolor(actualMarkersRef.current, findInd('actual_pressure')),
      ...recolor(fakeMarkersRef.current, findInd('fake_trap')),
      ...recolor(sdMarkersRef.current, findInd('supply_demand')),
      ...recolor(obMarkersRef.current, findInd('order_blocks')),
      ...recolor(supertrendMarkersRef.current, findInd('supertrend')),
    ];
    merged.sort((a, b) => Number(a.time) - Number(b.time));

    candleRef.current?.setMarkers(activeSeries === candleRef.current ? merged : []);
    barRef.current?.setMarkers(activeSeries === barRef.current ? merged : []);
    lineRef.current?.setMarkers(activeSeries === lineRef.current ? merged : []);
    areaRef.current?.setMarkers(activeSeries === areaRef.current ? merged : []);
  };

  const redrawSvg = () => {
    const svg = svgRef.current;
    const chart = chartRef.current;
    const activeSeries = getMainSeries();
    if (!svg || !chart || !activeSeries) return;

    const leftOffset = chart.priceScale('left').width();
    const plotRight = Math.max(leftOffset + 20, (svg.clientWidth || 1200) - chart.priceScale('right').width());
    const plotHeight = svg.clientHeight || 2000;
    const parts: string[] = [
      `<defs><clipPath id="tv-plot-clip"><rect x="${leftOffset}" y="0" width="${plotRight - leftOffset}" height="${plotHeight}" /></clipPath></defs>`,
      `<g clip-path="url(#tv-plot-clip)">`,
    ];

    const fvgInd = indicatorsRef.current.find((i) => i.type === 'fvg');
    if (fvgInd && fvgInd.visible) {
      const bullFvg = deriveZoneColors(fvgInd.bullColor, [8, 153, 129], 0.12);
      const bearFvg = deriveZoneColors(fvgInd.bearColor, [242, 54, 69], 0.12);
      for (const z of fvgZonesRef.current) {
        const x1 = chart.timeScale().timeToCoordinate(z.startTime);
        const x2 = chart.timeScale().timeToCoordinate(z.endTime);
        const y1 = activeSeries.priceToCoordinate(z.top);
        const y2 = activeSeries.priceToCoordinate(z.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const pal = z.direction === 'bullish' ? bullFvg : bearFvg;
        const rx = leftOffset + Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(4, Math.abs(x2 - x1));
        const rh = Math.max(2, Math.abs(y2 - y1));
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${pal.fill(1)}" stroke="${pal.stroke}" stroke-width="0.7" />`
        );
      }
    }

    const sdInd = indicatorsRef.current.find((i) => i.type === 'supply_demand');
    if (sdInd && sdInd.visible) {
      const bullSd = deriveZoneColors(sdInd.bullColor, [8, 153, 129], 0.12);
      const bearSd = deriveZoneColors(sdInd.bearColor, [242, 54, 69], 0.12);
      for (const z of sdZonesRef.current) {
        const x1 = chart.timeScale().timeToCoordinate(z.startTime);
        const x2 = chart.timeScale().timeToCoordinate(z.endTime);
        const y1 = activeSeries.priceToCoordinate(z.top);
        const y2 = activeSeries.priceToCoordinate(z.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const isBuy = z.kind === 'prev_buy';
        const is1h = z.timeframeTag === '1H';
        const pal = isBuy ? bullSd : bearSd;
        const fill = pal.fill(z.active ? (is1h ? 1.15 : 0.85) : 0.35);
        const stroke = pal.stroke;
        const dash = z.active ? '' : 'stroke-dasharray="4,3"';
        const rx = leftOffset + Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(18, Math.abs(x2 - x1));
        const rh = Math.max(6, Math.abs(y2 - y1));
        const repeatTxt = z.repeatCount > 0 ? ` ×${z.repeatCount + 1}` : '';
        const label = `${z.timeframeTag} ${isBuy ? 'PREV BUY' : 'PREV SELL'}${repeatTxt}`;
        const textCol = pal.text;
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fill}" stroke="${stroke}" stroke-width="${is1h ? '1.1' : '0.8'}" ${dash} />`
        );
        if (z.originBarTime !== null) {
          const ox = chart.timeScale().timeToCoordinate(z.originBarTime);
          if (ox !== null) {
            parts.push(
              `<rect x="${leftOffset + ox - 4}" y="${ry}" width="8" height="${rh}" fill="none" stroke="${stroke}" stroke-width="1.2" />`
            );
          }
        }
        const visRight = Math.min(rx + rw, plotRight);
        const labelX = rw >= 72 ? visRight - 6 : Math.max(leftOffset + 4, rx + 4);
        const anchor = rw >= 72 ? 'end' : 'start';
        parts.push(
          `<text x="${labelX}" y="${ry + Math.min(11, Math.max(9, rh - 2))}" fill="${textCol}" font-size="9" font-weight="600" text-anchor="${anchor}">${label}</text>`
        );
      }
    }

    const obInd = indicatorsRef.current.find((i) => i.type === 'order_blocks');
    if (obInd && obInd.visible) {
      const bullOb = deriveZoneColors(obInd.bullColor, [16, 185, 129], 0.12);
      const bearOb = deriveZoneColors(obInd.bearColor, [239, 68, 68], 0.12);
      for (const ob of orderBlocksRef.current) {
        const x1 = chart.timeScale().timeToCoordinate(ob.startTime);
        const x2 = chart.timeScale().timeToCoordinate(ob.endTime);
        const y1 = activeSeries.priceToCoordinate(ob.top);
        const yMid = activeSeries.priceToCoordinate(ob.mid);
        const y2 = activeSeries.priceToCoordinate(ob.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const isBull = ob.kind === 'bull_ob';
        const isBroken = ob.status === 'broken';
        const is1h = ob.timeframeTag === '1H';
        const pal = isBull ? bullOb : bearOb;
        const fill = pal.fill(isBroken ? 0.35 : ob.status === 'fresh' ? 1 : 0.72);
        const stroke = pal.stroke;
        const dash = isBroken ? 'stroke-dasharray="3,3"' : '';
        const rx = leftOffset + Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(20, Math.abs(x2 - x1));
        const rh = Math.max(8, Math.abs(y2 - y1));
        const statusTxt =
          ob.status === 'fresh'
            ? 'FRESH'
            : ob.status === 'tested'
              ? `TESTED ×${ob.retestCount}`
              : 'BROKEN';
        const label = `${ob.timeframeTag} ${isBull ? '+OB' : '-OB'} ${statusTxt}`;
        const textCol = pal.text;

        parts.push(
          `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fill}" stroke="${stroke}" stroke-width="${is1h ? '1.1' : '0.8'}" ${dash} />`
        );
        if (yMid !== null && !isBroken) {
          parts.push(
            `<line x1="${rx}" y1="${yMid}" x2="${rx + rw}" y2="${yMid}" stroke="${stroke}" stroke-width="0.9" stroke-dasharray="4,3" />`
          );
        }
        if (ob.originBarTime !== null) {
          const ox = chart.timeScale().timeToCoordinate(ob.originBarTime);
          if (ox !== null) {
            parts.push(
              `<rect x="${leftOffset + ox - 4}" y="${ry}" width="8" height="${rh}" fill="none" stroke="${stroke}" stroke-width="1.2" />`
            );
          }
        }
        const visRight = Math.min(rx + rw, plotRight);
        const labelX = rw >= 72 ? visRight - 6 : Math.max(leftOffset + 4, rx + 4);
        const anchor = rw >= 72 ? 'end' : 'start';
        parts.push(
          `<text x="${labelX}" y="${ry + Math.min(11, Math.max(9, rh - 2))}" fill="${textCol}" font-size="9" font-weight="600" text-anchor="${anchor}">${label}</text>`
        );
      }
    }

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

    parts.push('</g>');
    svg.innerHTML = parts.join('');
  };

  const redrawSvgRef = useRef(redrawSvg);
  redrawSvgRef.current = redrawSvg;
  const rafRedrawRef = useRef<number | null>(null);
  const scheduleRedraw = () => {
    if (rafRedrawRef.current !== null) return;
    rafRedrawRef.current = window.requestAnimationFrame(() => {
      rafRedrawRef.current = null;
      redrawSvgRef.current();
    });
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

  const updateIndicatorsData = (bars: Candle[]) => {
    ema20Ref.current?.setData(calcEMA(bars, 20));
    ema50Ref.current?.setData(calcEMA(bars, 50));
    sma20Ref.current?.setData(calcSMA(bars, 20));
    const bb = calcBollinger(bars, 20, 2);
    bbUpperRef.current?.setData(bb.upper);
    bbBasisRef.current?.setData(bb.basis);
    bbLowerRef.current?.setData(bb.lower);
    const rsiArr = calcRSI(bars, 14);
    setLatestRsi(rsiArr.length ? rsiArr[rsiArr.length - 1].value : null);

    const st = calcSupertrend(bars, 10, 3);
    supertrendRef.current?.setData(st.line);
    supertrendMarkersRef.current = st.markers;

    const tf = timeframeRef.current;
    const isSubHour = tf === '1m' || tf === '3m' || tf === '5m' || tf === '15m' || tf === '30m';
    const bars1h =
      tf === '1h'
        ? bars
        : candles1hRef.current.length
          ? candles1hRef.current
          : isSubHour
            ? aggregateTo1h(bars)
            : [];
    const bars5m = tf === '5m' ? bars : candles5mRef.current;

    const bias1h = getTimeframeBias(bars1h);
    const bias5m = getTimeframeBias(bars5m);

    const actual = detectActualBuySell(bars, bias1h, bias5m);
    actualMarkersRef.current = actual.markers;
    setActualSummary(actual.summary);

    const fake = detectFakeBuySell(bars);
    fakeMarkersRef.current = fake.markers;
    setFakeSummary(fake.summary);

    fvgZonesRef.current = detectFairValueGaps(bars);
    const sdRes = detectSupplyDemandZones(bars, bars1h, bars5m, tf);
    sdZonesRef.current = sdRes.zones;
    sdMarkersRef.current = sdRes.markers;
    setSdSummary(sdRes.summary);

    const obRes =
      backendOrderBlocksRef.current && !replayActive
        ? alignBackendOrderBlocks(backendOrderBlocksRef.current.blocks, bars, backendOrderBlocksRef.current.source)
        : detectOrderBlocks(bars, bars1h, bars5m, tf);
    orderBlocksRef.current = obRes.blocks;
    obMarkersRef.current = obRes.markers;
    setObSummary(obRes.summary);

    syncMarkers(indicatorsRef.current);
  };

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

    updateIndicatorsData(bars);
    if (bars.length) {
      setHudBar(bars[bars.length - 1]);
      onPriceUpdate?.(bars[bars.length - 1].close);
    }
    redrawSvg();
    scheduleRedraw();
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
    const supertrend = chart.addLineSeries({ color: '#089981', lineWidth: 2, priceLineVisible: false, visible: false });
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
    supertrendRef.current = supertrend;
    compareRef.current = cmp;
    setChartReadyTick((t) => t + 1);

    const el = containerRef.current;
    const ro = new ResizeObserver(() => {
      if (!el) return;
      chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });
      scheduleRedraw();
    });
    ro.observe(el);
    chart.timeScale().subscribeVisibleTimeRangeChange(scheduleRedraw);
    chart.timeScale().subscribeVisibleLogicalRangeChange(scheduleRedraw);

    let pointerDragging = false;
    const onPointerDown = () => {
      pointerDragging = true;
      scheduleRedraw();
    };
    const onPointerMove = () => {
      if (pointerDragging) scheduleRedraw();
    };
    const onPointerUp = () => {
      if (pointerDragging) {
        pointerDragging = false;
        scheduleRedraw();
      }
    };
    const onWheel = () => scheduleRedraw();
    el.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('wheel', onWheel);
      if (rafRedrawRef.current !== null) {
        window.cancelAnimationFrame(rafRedrawRef.current);
        rafRedrawRef.current = null;
      }
      ro.disconnect();
      chart.remove();
    };
  }, []);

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
    const findInd = (t: ActiveIndicator['type']) => indicators.find((i) => i.type === t);
    const labelVis = settings.indicatorsLabel !== 'Hidden';
    volRef.current?.applyOptions({ visible: settings.showVolume && show('volume') });
    ema20Ref.current?.applyOptions({ visible: show('ema20'), lastValueVisible: labelVis, color: findInd('ema20')?.color ?? '#2962ff' });
    ema50Ref.current?.applyOptions({ visible: show('ema50'), lastValueVisible: labelVis, color: findInd('ema50')?.color ?? '#ff9800' });
    sma20Ref.current?.applyOptions({ visible: show('sma20'), lastValueVisible: labelVis, color: findInd('sma20')?.color ?? '#9c27b0' });
    const bbVis = show('bb');
    const bbColor = findInd('bb')?.color ?? '#00bcd4';
    bbUpperRef.current?.applyOptions({ visible: bbVis, lastValueVisible: false, color: bbColor });
    bbBasisRef.current?.applyOptions({ visible: bbVis, lastValueVisible: false });
    bbLowerRef.current?.applyOptions({ visible: bbVis, lastValueVisible: false, color: bbColor });
  const stInd = indicators.find((i) => i.type === 'supertrend');
    if (stInd && candlesDataRef.current.length) {
      const st = calcSupertrend(candlesDataRef.current, 10, 3);
      const bullC = stInd.bullColor ?? '#089981';
      const bearC = stInd.bearColor ?? '#f23645';
      supertrendRef.current?.setData(
        st.line.map((pt) => ({ ...pt, color: pt.color === '#089981' ? bullC : bearC }))
      );
    }
    supertrendRef.current?.applyOptions({ visible: show('supertrend'), lastValueVisible: labelVis });

    syncMarkers(indicators);
    syncPriceLines(candlesDataRef.current, settings);
    syncHlineDrawings();
    redrawSvg();
    scheduleRedraw();
  }, [dark, settings, chartType, indicators, magnetOn, hideDrawings, symbolItem.symbol, timeframe]);

  useEffect(() => {
    if (fullCandlesRef.current.length && replayIndex === null) {
      applyBarsToChart(fullCandlesRef.current);
    }
  }, [chartType]);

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

  useEffect(() => {
    let unsub = () => {};
    let cancelled = false;
    candles1hRef.current = [];
    candles5mRef.current = [];
    backendOrderBlocksRef.current = null;

    fetchHistoricalCandles(symbolItem, timeframe).then(({ candles, source }) => {
      if (cancelled) return;
      fullCandlesRef.current = candles;
      onSourceChange(source);
      applyBarsToChart(candles);
      syncPriceLines(candles, settings);
      if (candles.length) {
        chartRef.current?.timeScale().fitContent();
        scheduleRedraw();
      }

      fetchBackendOrderBlocks(symbolItem, timeframe).then((beRes) => {
        if (cancelled || !beRes) return;
        backendOrderBlocksRef.current = { blocks: beRes.blocks, source: beRes.source };
        if (fullCandlesRef.current.length) {
          updateIndicatorsData(fullCandlesRef.current);
          scheduleRedraw();
        }
      });

      // Load 1H + 5M multi-timeframe candles in parallel for real crypto feeds
      if (symbolItem.binanceSymbol) {
        const mtfTasks: Promise<void>[] = [];
        if (timeframe !== '1h') {
          mtfTasks.push(
            fetchHistoricalCandles(symbolItem, '1h').then((res1h) => {
              if (!cancelled) candles1hRef.current = res1h.candles;
            })
          );
        }
        if (timeframe !== '5m') {
          mtfTasks.push(
            fetchHistoricalCandles(symbolItem, '5m').then((res5m) => {
              if (!cancelled) candles5mRef.current = res5m.candles;
            })
          );
        }
        if (mtfTasks.length) {
          Promise.all(mtfTasks).then(() => {
            if (!cancelled && fullCandlesRef.current.length) {
              updateIndicatorsData(fullCandlesRef.current);
              scheduleRedraw();
            }
          });
        }
      }

      unsub = subscribeLiveCandle(symbolItem, timeframe, candles[candles.length - 1], (bar, label) => {
        if (cancelled) return;
        setLiveBadge(label);
        if (replayActive) return;

        const arr = fullCandlesRef.current;
        const isNewBar = !arr.length || arr[arr.length - 1].time !== bar.time;
        if (!isNewBar) {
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
        if (isNewBar) {
          updateIndicatorsData(arr);
        }
        scheduleRedraw();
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
    const placingPosition = isLongToolActive || tool === 'long_pos' || tool === 'short_pos';
    if (!placingPosition && (tool === 'cursor' || tool === 'dot' || tool === 'arrow')) return;
    if (lockedAll) {
      showMsg('Drawings are locked');
      return;
    }
    const pt = toChartPoint(e);
    if (!pt) return;

    if (placingPosition) {
      const tfSec = (TIMEFRAMES.find((t) => t.value === timeframe) ?? TIMEFRAMES[2]).seconds;
      const isLong = isLongToolActive || tool === 'long_pos';
      const entryTime = Number(pt.time);
      const exitTime = entryTime + tfSec * 18;
      const newPos: LongPosition = {
        id: `pos_${Date.now()}`,
        side: isLong ? 'long' : 'short',
        entryTime,
        exitTime,
        entryPrice: pt.price,
        targetPrice: isLong ? pt.price * 1.01 : pt.price * 0.99,
        stopPrice: isLong ? pt.price * 0.995 : pt.price * 1.005,
        profitColor: 'rgba(8, 153, 129, 0.22)',
        stopColor: 'rgba(242, 54, 69, 0.22)',
      };
      setPositions((prev) => [...prev, newPos]);
      setIsLongToolActive(false);
      if (!stayInDrawing) setTool('cursor');
      return;
    }

    if (tool === 'cursor' || tool === 'dot' || tool === 'arrow') return;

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
    setPositions([]);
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
    isLongToolActive || (tool !== 'cursor' && tool !== 'dot' && tool !== 'arrow')
      ? 'pointer-events-auto cursor-crosshair'
      : tool === 'arrow'
        ? 'cursor-default'
        : 'pointer-events-none';

  return (
    <div className="flex h-full min-w-0 gap-[1px]">
      <aside className="tv-surface relative flex w-[52px] shrink-0 flex-col items-center justify-between py-1.5 select-none">
        <div className="flex flex-col items-center gap-0.5">
          <div className="relative flex items-center">
            <button onClick={() => { setIsLongToolActive(false); setTool('cursor'); }} className={toolBtnCls(!isLongToolActive && (tool === 'cursor' || tool === 'dot' || tool === 'arrow'))} title="Crosshair / Cursor">
              <Crosshair className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'cursor' ? null : 'cursor')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'cursor' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-32 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                {(['cursor', 'dot', 'arrow'] as const).map((c) => (
                  <button key={c} onClick={() => { setIsLongToolActive(false); setTool(c); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left capitalize hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">{c}</button>
                ))}
              </div>
            )}
          </div>

          <div className="relative flex items-center">
            <button onClick={() => { setIsLongToolActive(false); setTool('trend'); }} className={toolBtnCls(tool === 'trend' || tool === 'ray' || tool === 'hline' || tool === 'vline')} title="Trend-line tools">
              <TrendingUp className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'trend' ? null : 'trend')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'trend' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-36 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                <button onClick={() => { setIsLongToolActive(false); setTool('trend'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Trend line</button>
                <button onClick={() => { setIsLongToolActive(false); setTool('ray'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Ray</button>
                <button onClick={() => { setIsLongToolActive(false); setTool('hline'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Horizontal line</button>
                <button onClick={() => { setIsLongToolActive(false); setTool('vline'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Vertical line</button>
              </div>
            )}
          </div>

          <button onClick={() => { setIsLongToolActive(false); setTool('fib'); }} className={toolBtnCls(tool === 'fib')} title="Fib retracement">
            <AlignJustify className="h-[17px] w-[17px]" />
          </button>

          <button onClick={() => { setIsLongToolActive(false); setTool('pattern'); }} className={toolBtnCls(tool === 'pattern')} title="Pattern (XABCD)">
            <GitFork className="h-[17px] w-[17px]" />
          </button>

          <div className="relative flex items-center">
            <button onClick={() => { setIsLongToolActive(tool !== 'short_pos'); setTool(tool === 'short_pos' ? 'short_pos' : 'long_pos'); }} className={toolBtnCls(isLongToolActive || tool === 'long_pos' || tool === 'short_pos')} title="Long / Short Position">
              {tool === 'short_pos' ? <ShortPositionIcon /> : <LongPositionIcon />}
            </button>
            <button onClick={() => setFlyout(flyout === 'forecast' ? null : 'forecast')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'forecast' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-40 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                <button onClick={() => { setIsLongToolActive(true); setTool('long_pos'); setFlyout(null); }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
                  <LongPositionIcon /><span>Long position</span>
                </button>
                <button onClick={() => { setIsLongToolActive(false); setTool('short_pos'); setFlyout(null); }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
                  <ShortPositionIcon /><span>Short position</span>
                </button>
              </div>
            )}
          </div>

          <div className="relative flex items-center">
            <button onClick={() => { setIsLongToolActive(false); setTool('box'); }} className={toolBtnCls(tool === 'box' || tool === 'circle' || tool === 'brush')} title="Shapes & Brush">
              <Brush className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'shape' ? null : 'shape')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'shape' && (
              <div className="tv-surface absolute left-11 top-0 z-40 w-36 rounded border border-[#e0e3eb] p-1 text-xs shadow-lg dark:border-[#2a2e39]">
                <button onClick={() => { setIsLongToolActive(false); setTool('box'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Rectangle</button>
                <button onClick={() => { setIsLongToolActive(false); setTool('circle'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Circle</button>
                <button onClick={() => { setIsLongToolActive(false); setTool('brush'); setFlyout(null); }} className="block w-full rounded px-2 py-1 text-left hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">Brush</button>
              </div>
            )}
          </div>

          <button onClick={() => { setIsLongToolActive(false); setTool('text'); }} className={toolBtnCls(tool === 'text')} title="Text annotation">
            <Type className="h-[17px] w-[17px]" />
          </button>

          <div className="relative flex items-center">
            <button onClick={() => { setIsLongToolActive(false); setTool('emoji'); }} className={toolBtnCls(tool === 'emoji')} title="Emoji marker">
              <Smile className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => setFlyout(flyout === 'emoji' ? null : 'emoji')} className="absolute -right-1 bottom-0.5 text-[#787b86]">
              <ChevronRight className="h-2.5 w-2.5" />
            </button>
            {flyout === 'emoji' && (
              <div className="tv-surface absolute left-11 top-0 z-40 flex gap-1 rounded border border-[#e0e3eb] p-1.5 shadow-lg dark:border-[#2a2e39]">
                {EMOJI_CHOICES.map((em) => (
                  <button key={em} onClick={() => { setSelectedEmoji(em); setIsLongToolActive(false); setTool('emoji'); setFlyout(null); }} className="rounded p-1 hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="my-1 h-px w-7 bg-[#e0e3eb] dark:bg-[#2a2e39]" />

          <button onClick={() => { setIsLongToolActive(false); setTool('measure'); }} className={toolBtnCls(tool === 'measure')} title="Measure">
            <Ruler className="h-[17px] w-[17px]" />
          </button>
          <button onClick={() => { setIsLongToolActive(false); setTool('zoom'); }} className={toolBtnCls(tool === 'zoom')} title="Zoom in (drag box)">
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

      <main className="tv-surface relative min-w-0 flex-1 overflow-hidden">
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

          {settings.showIndicatorTitles && indicators.length > 0 && (
            <div className="pointer-events-auto mt-0.5 flex flex-col gap-0.5 text-[11px]">
              {indicators.map((ind) => {
                const isDual =
                  ind.type === 'order_blocks' ||
                  ind.type === 'supply_demand' ||
                  ind.type === 'fvg' ||
                  ind.type === 'actual_pressure' ||
                  ind.type === 'fake_trap' ||
                  ind.type === 'supertrend';
                const isZone = ind.type === 'order_blocks' || ind.type === 'supply_demand' || ind.type === 'fvg';
                const defBull = isZone ? 'rgba(16, 185, 129, 0.12)' : ind.type === 'fake_trap' ? '#06b6d4' : '#089981';
                const defBear = isZone ? 'rgba(239, 68, 68, 0.12)' : ind.type === 'fake_trap' ? '#f59e0b' : '#f23645';
                const bullVal = ind.bullColor ?? defBull;
                const bearVal = ind.bearColor ?? defBear;
                const isEditing = editingIndId === ind.id;

                return (
                  <div key={ind.id} className="flex flex-col gap-1">
                    <div className="inline-flex w-fit max-w-[360px] items-center gap-1.5 rounded bg-white/80 px-1.5 py-0.5 text-[#131722] dark:bg-[#131722]/80 dark:text-[#d1d4dc]">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: ind.color }} />
                      <span className={`truncate ${!ind.visible ? 'opacity-45 line-through' : ''}`}>
                        {ind.name} {settings.showIndicatorInputs ? `(${ind.params})` : ''}
                        {ind.type === 'rsi' && latestRsi !== null && settings.showIndicatorValues ? ` · ${latestRsi}` : ''}
                        {ind.type === 'actual_pressure' && actualSummary && settings.showIndicatorValues ? ` · ${actualSummary}` : ''}
                        {ind.type === 'fake_trap' && fakeSummary && settings.showIndicatorValues ? ` · ${fakeSummary}` : ''}
                        {ind.type === 'supply_demand' && sdSummary && settings.showIndicatorValues ? ` · ${sdSummary}` : ''}
                        {ind.type === 'order_blocks' && obSummary && settings.showIndicatorValues ? ` · ${obSummary}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingIndId((prev) => (prev === ind.id ? null : ind.id))}
                        title="Edit indicator colors & opacity"
                        className={`shrink-0 ${isEditing ? 'text-[#2962ff]' : 'text-[#787b86] hover:text-[#131722] dark:hover:text-white'}`}
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                      </button>
                      <button onClick={() => onToggleIndicatorVisible?.(ind.id)} className="shrink-0 text-[#787b86] hover:text-[#131722] dark:hover:text-white">
                        {ind.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      </button>
                      <button
                        onClick={() => {
                          if (isEditing) setEditingIndId(null);
                          onDeleteIndicator?.(ind.id);
                        }}
                        className="shrink-0 text-[#787b86] hover:text-[#f23645]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>

                    {isEditing && (
                      <div className="tv-surface flex w-fit flex-wrap items-center gap-2.5 rounded-lg border border-[#e0e3eb] px-2.5 py-1.5 text-[11px] shadow-lg dark:border-[#2a2e39]">
                        {isDual ? (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[#787b86]">Bull</span>
                              <ColorPickerPopover
                                value={bullVal}
                                onChange={(c) => onUpdateIndicator?.(ind.id, { bullColor: c })}
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[#787b86]">Bear</span>
                              <ColorPickerPopover
                                value={bearVal}
                                onChange={(c) => onUpdateIndicator?.(ind.id, { bearColor: c })}
                              />
                            </div>
                            {isZone && (
                              <div className="flex items-center gap-1 border-l border-[#e0e3eb] pl-2 dark:border-[#2a2e39]">
                                {[
                                  { label: 'Dim', pct: 8 },
                                  { label: 'Soft', pct: 15 },
                                  { label: 'Bold', pct: 30 },
                                ].map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() =>
                                      onUpdateIndicator?.(ind.id, {
                                        bullColor: setColorOpacity(bullVal, preset.pct),
                                        bearColor: setColorOpacity(bearVal, preset.pct),
                                      })
                                    }
                                    className="rounded border border-[#e0e3eb] px-1.5 py-0.5 text-[10px] hover:bg-[#f0f3fa] dark:border-[#2a2e39] dark:hover:bg-[#2a2e39]"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#787b86]">Color</span>
                            <ColorPickerPopover
                              value={ind.color}
                              onChange={(c) => onUpdateIndicator?.(ind.id, { color: c })}
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingIndId(null)}
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#2962ff] hover:bg-[#2962ff]/10"
                        >
                          Done
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick "L" (Long Position) & "S" (Short Position) buttons positioned cleanly below the legend */}
          <div className="pointer-events-auto mt-1 flex w-fit items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const next = !isLongToolActive;
                setIsLongToolActive(next);
                setTool(next ? 'long_pos' : 'cursor');
              }}
              title="Long Position Tool"
              className={`grid h-7 w-7 place-items-center rounded border text-xs font-bold shadow-sm transition ${
                isLongToolActive
                  ? 'border-[#089981] bg-[#089981] text-white'
                  : 'border-[#e0e3eb] bg-white/95 text-[#131722] hover:bg-[#f0f3fa] dark:border-[#2a2e39] dark:bg-[#1e222d] dark:text-[#d1d4dc]'
              }`}
            >
              L
            </button>
            <button
              type="button"
              onClick={() => {
                setIsLongToolActive(false);
                setTool((prev) => (prev === 'short_pos' ? 'cursor' : 'short_pos'));
              }}
              title="Short Position Tool"
              className={`grid h-7 w-7 place-items-center rounded border text-xs font-bold shadow-sm transition ${
                tool === 'short_pos'
                  ? 'border-[#f23645] bg-[#f23645] text-white'
                  : 'border-[#e0e3eb] bg-white/95 text-[#131722] hover:bg-[#f0f3fa] dark:border-[#2a2e39] dark:bg-[#1e222d] dark:text-[#d1d4dc]'
              }`}
            >
              S
            </button>
          </div>
        </div>

        {/* Floating Favorite Drawing Tools Bar */}
        <div className="absolute right-20 top-10 z-20 hidden items-center gap-0.5 rounded-md border border-[#e0e3eb] bg-white/95 px-1.5 py-1 shadow-md sm:flex dark:border-[#2a2e39] dark:bg-[#1e222d]/95">
          <GripVertical className="mr-0.5 h-3.5 w-3.5 text-[#787b86]" />
          <button onClick={() => { setIsLongToolActive(false); setTool('trend'); }} title="Trend line" className={`rounded p-1 ${tool === 'trend' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><TrendingUp className="h-4 w-4" /></button>
          <button onClick={() => { setIsLongToolActive(false); setTool('short_pos'); }} title="Short position" className={`rounded p-1 ${tool === 'short_pos' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><ShortPositionIcon /></button>
          <button onClick={() => { setIsLongToolActive(false); setTool('box'); }} title="Rectangle" className={`rounded p-1 ${tool === 'box' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><Square className="h-4 w-4" /></button>
          <button onClick={() => { setIsLongToolActive(true); setTool('long_pos'); }} title="Long position" className={`rounded p-1 ${isLongToolActive || tool === 'long_pos' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><LongPositionIcon /></button>
          <button onClick={() => { setIsLongToolActive(false); setTool('fib'); }} title="Fib retracement" className={`rounded p-1 ${tool === 'fib' ? 'bg-[#f0f3fa] text-[#2962ff] dark:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'}`}><AlignJustify className="h-4 w-4" /></button>
        </div>

        <div ref={containerRef} className="h-full w-full" />

        <svg
          ref={svgRef}
          onMouseDown={handleOverlayMouseDown}
          onMouseMove={handleOverlayMouseMove}
          onMouseUp={handleOverlayMouseUp}
          className={`absolute inset-0 z-10 h-full w-full ${cursorClass}`}
        />

        <LongPositionOverlay
          chart={chartRef.current}
          series={getMainSeries()}
          bars={candlesDataRef.current}
          timeframeSeconds={(TIMEFRAMES.find((t) => t.value === timeframe) ?? TIMEFRAMES[2]).seconds}
          positions={positions}
          locked={lockedAll}
          hidden={hideDrawings}
          onChange={setPositions}
          onDelete={(id) => setPositions((prev) => prev.filter((p) => p.id !== id))}
        />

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
