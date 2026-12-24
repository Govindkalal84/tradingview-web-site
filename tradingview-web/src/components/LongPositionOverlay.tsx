'use client';

import { useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, Logical, SeriesType, UTCTimestamp } from 'lightweight-charts';
import { GripVertical, Lock, SlidersHorizontal, Trash2, Unlock, X } from 'lucide-react';
import ColorPickerPopover from '@/components/ColorPickerPopover';
import type { LongPosition } from '@/types/chartTools';
import type { Candle } from '@/types/market';

interface LongPositionOverlayProps {
  chart: IChartApi | null;
  series: ISeriesApi<SeriesType> | null;
  bars?: Candle[];
  timeframeSeconds?: number;
  positions: LongPosition[];
  locked?: boolean;
  hidden?: boolean;
  onChange: (next: LongPosition[]) => void;
  onDelete: (id: string) => void;
}

type DragHandle = 'target' | 'stop' | 'entry' | 'right';

function toSolidAccent(color: string, fallback: string): string {
  const c = color.trim();
  const rgba = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgba) return `rgb(${rgba[1]}, ${rgba[2]}, ${rgba[3]})`;
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  return fallback;
}

function timeToLogical(timeSec: number, bars: Candle[], tfSec: number): number | null {
  if (!bars.length) return null;
  const first = bars[0].time;
  const last = bars[bars.length - 1].time;
  if (timeSec <= first) return (timeSec - first) / Math.max(1, tfSec);
  if (timeSec >= last) return bars.length - 1 + (timeSec - last) / Math.max(1, tfSec);

  let lo = 0;
  let hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time === timeSec) return mid;
    if (bars[mid].time < timeSec) lo = mid + 1;
    else hi = mid - 1;
  }
  const leftIdx = Math.max(0, hi);
  const rightIdx = Math.min(bars.length - 1, lo);
  const span = bars[rightIdx].time - bars[leftIdx].time;
  if (span <= 0) return leftIdx;
  return leftIdx + (timeSec - bars[leftIdx].time) / span;
}

function timeToPixelX(
  chart: IChartApi,
  timeSec: number,
  bars: Candle[],
  tfSec: number
): number | null {
  const direct = chart.timeScale().timeToCoordinate(timeSec as UTCTimestamp);
  if (direct !== null) return direct;
  const logical = timeToLogical(timeSec, bars, tfSec);
  if (logical === null) return null;
  return chart.timeScale().logicalToCoordinate(logical as Logical);
}

function pixelXToTime(
  chart: IChartApi,
  x: number,
  bars: Candle[],
  tfSec: number
): number | null {
  const logical = chart.timeScale().coordinateToLogical(x);
  if (logical !== null && bars.length > 0) {
    const idx = Math.round(logical);
    if (idx < 0) return Math.round(bars[0].time + logical * tfSec);
    if (idx >= bars.length) {
      return Math.round(bars[bars.length - 1].time + (logical - (bars.length - 1)) * tfSec);
    }
    const baseIdx = Math.floor(logical);
    const frac = logical - baseIdx;
    const b0 = bars[baseIdx];
    const b1 = bars[Math.min(bars.length - 1, baseIdx + 1)];
    const step = b1.time > b0.time ? b1.time - b0.time : tfSec;
    return Math.round(b0.time + frac * step);
  }
  const t = chart.timeScale().coordinateToTime(x);
  return t !== null ? Number(t) : null;
}

export default function LongPositionOverlay({
  chart,
  series,
  bars = [],
  timeframeSeconds = 300,
  positions,
  locked = false,
  hidden = false,
  onChange,
  onDelete,
}: LongPositionOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [, setSyncTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toolbarPos, setToolbarPos] = useState<{ top: number; left: number } | null>(null);

  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const barsRef = useRef(bars);
  barsRef.current = bars;
  const tfSecRef = useRef(timeframeSeconds);
  tfSecRef.current = timeframeSeconds;

  useEffect(() => {
    if (selectedId && !positions.some((p) => p.id === selectedId)) {
      setSelectedId(null);
      setToolbarPos(null);
    }
  }, [positions, selectedId]);

  const dragRef = useRef<{
    id: string;
    handle: DragHandle;
    startX: number;
    startY: number;
    moved: boolean;
    origEntry: number;
    origTarget: number;
    origStop: number;
    origEntryTime: number;
    origExitTime: number;
  } | null>(null);

  const toolbarDragRef = useRef<{
    startX: number;
    startY: number;
    origTop: number;
    origLeft: number;
  } | null>(null);

  useEffect(() => {
    if (!chart) return;
    let rafId: number | null = null;
    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setSyncTick((t) => t + 1);
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(scheduleSync);

    const ro = new ResizeObserver(scheduleSync);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('wheel', scheduleSync, { passive: true });

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(scheduleSync);
      window.removeEventListener('wheel', scheduleSync);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [chart]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const tbDrag = toolbarDragRef.current;
      const el = containerRef.current;
      if (tbDrag && el) {
        const elW = el.clientWidth || 900;
        const elH = el.clientHeight || 600;
        const nextLeft = Math.min(Math.max(8, tbDrag.origLeft + (e.clientX - tbDrag.startX)), Math.max(8, elW - 360));
        const nextTop = Math.min(Math.max(8, tbDrag.origTop + (e.clientY - tbDrag.startY)), Math.max(8, elH - 44));
        setToolbarPos({ top: nextTop, left: nextLeft });
        return;
      }

      const drag = dragRef.current;
      if (!drag || !chart || !series || !el) return;

      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= 4) {
        drag.moved = true;
      }

      const rect = el.getBoundingClientRect();
      const curX = e.clientX - rect.left;
      const startLocalX = drag.startX - rect.left;
      const rawPrice = series.coordinateToPrice(e.clientY - rect.top);
      const startP = series.coordinateToPrice(drag.startY - rect.top);

      const curBars = barsRef.current;
      const curTf = tfSecRef.current;
      const curT = pixelXToTime(chart, curX, curBars, curTf);
      const startT = pixelXToTime(chart, startLocalX, curBars, curTf);

      onChange(
        positionsRef.current.map((pos) => {
          if (pos.id !== drag.id) return pos;
          const isShort = pos.side === 'short';
          const next = { ...pos };

          if (drag.handle === 'target' && rawPrice !== null) {
            const p = Number(rawPrice);
            next.targetPrice = isShort
              ? Math.min(pos.entryPrice - 0.0001, p)
              : Math.max(pos.entryPrice + 0.0001, p);
          } else if (drag.handle === 'stop' && rawPrice !== null) {
            const p = Number(rawPrice);
            next.stopPrice = isShort
              ? Math.max(pos.entryPrice + 0.0001, p)
              : Math.min(pos.entryPrice - 0.0001, p);
          } else if (drag.handle === 'right' && curT !== null) {
            const minWidthTime = Math.max(60, curTf * 2);
            if (curT > pos.entryTime + minWidthTime) {
              next.exitTime = curT;
            }
          } else if (drag.handle === 'entry') {
            if (rawPrice !== null && startP !== null) {
              const deltaP = Number(rawPrice) - Number(startP);
              next.entryPrice = drag.origEntry + deltaP;
              next.targetPrice = drag.origTarget + deltaP;
              next.stopPrice = drag.origStop + deltaP;
            }
            if (curT !== null && startT !== null) {
              const deltaT = curT - startT;
              next.entryTime = drag.origEntryTime + deltaT;
              next.exitTime = drag.origExitTime + deltaT;
            }
          }
          return next;
        })
      );
    };

    const onPointerUp = () => {
      if (toolbarDragRef.current) {
        toolbarDragRef.current = null;
      }
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      chart?.applyOptions({ handleScroll: true, handleScale: true });
      if (!drag.moved) {
        setSelectedId((prev) => (prev === drag.id ? null : drag.id));
        setToolbarPos(null);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [chart, series, onChange]);

  if (hidden || !chart || !series || positions.length === 0) {
    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden" />;
  }

  const selectedPos = selectedId ? positions.find((p) => p.id === selectedId) : null;
  let computedToolbarStyle: { top: number; left: number } = { top: 12, left: 220 };
  if (toolbarPos) {
    computedToolbarStyle = toolbarPos;
  } else if (selectedPos) {
    const sx = timeToPixelX(chart, selectedPos.entryTime, bars, timeframeSeconds);
    const syTarget = series.priceToCoordinate(selectedPos.targetPrice);
    const syStop = series.priceToCoordinate(selectedPos.stopPrice);
    if (sx !== null && syTarget !== null && syStop !== null) {
      const boxTop = Math.min(syTarget, syStop);
      const elW = containerRef.current?.clientWidth ?? 900;
      const top = Math.max(48, boxTop - 44);
      const left = Math.min(Math.max(12, sx - 80), Math.max(12, elW - 360));
      computedToolbarStyle = { top, left };
    }
  }

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {selectedPos && (
        <div
          style={computedToolbarStyle}
          className="tv-surface pointer-events-auto absolute z-30 flex items-center gap-2 rounded-lg border border-[#e0e3eb] px-2.5 py-1.5 text-xs shadow-xl dark:border-[#2a2e39]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            title="Drag toolbar"
            onPointerDown={(e) => {
              e.stopPropagation();
              toolbarDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origTop: computedToolbarStyle.top,
                origLeft: computedToolbarStyle.left,
              };
            }}
            className="cursor-grab rounded p-0.5 text-[#787b86] hover:bg-[#f0f3fa] active:cursor-grabbing dark:hover:bg-[#2a2e39]"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </div>
          <span className="font-semibold">
            {selectedPos.side === 'short' ? 'Short' : 'Long'}
          </span>
          <div className="flex items-center gap-1" title="Profit (Target) Color & Opacity">
            <span className="text-[11px] text-[#787b86]">TP</span>
            <ColorPickerPopover
              value={selectedPos.profitColor ?? 'rgba(8, 153, 129, 0.22)'}
              onChange={(col) =>
                onChange(positions.map((p) => (p.id === selectedPos.id ? { ...p, profitColor: col } : p)))
              }
            />
          </div>
          <div className="flex items-center gap-1" title="Stop Loss Color & Opacity">
            <span className="text-[11px] text-[#787b86]">SL</span>
            <ColorPickerPopover
              value={selectedPos.stopColor ?? 'rgba(242, 54, 69, 0.22)'}
              onChange={(col) =>
                onChange(positions.map((p) => (p.id === selectedPos.id ? { ...p, stopColor: col } : p)))
              }
            />
          </div>
          <div className="flex items-center gap-1" title="Entry Line Color">
            <span className="text-[11px] text-[#787b86]">Line</span>
            <ColorPickerPopover
              value={selectedPos.lineColor ?? '#787b86'}
              onChange={(col) =>
                onChange(positions.map((p) => (p.id === selectedPos.id ? { ...p, lineColor: col } : p)))
              }
            />
          </div>
          <button
            type="button"
            title={selectedPos.locked ? 'Unlock position' : 'Lock position'}
            onClick={() =>
              onChange(positions.map((p) => (p.id === selectedPos.id ? { ...p, locked: !p.locked } : p)))
            }
            className={`rounded p-1 hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39] ${
              selectedPos.locked ? 'text-[#2962ff]' : 'text-[#787b86]'
            }`}
          >
            {selectedPos.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            title="Delete position"
            onClick={() => {
              const id = selectedPos.id;
              setSelectedId(null);
              setToolbarPos(null);
              onDelete(id);
            }}
            className="rounded p-1 text-[#787b86] hover:bg-[#f0f3fa] hover:text-[#f23645] dark:hover:bg-[#2a2e39]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setToolbarPos(null);
            }}
            className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#2962ff] hover:bg-[#2962ff]/10"
          >
            Done
          </button>
        </div>
      )}

      {positions.map((pos) => {
        const x1 = timeToPixelX(chart, pos.entryTime, bars, timeframeSeconds);
        const x2 = timeToPixelX(chart, pos.exitTime, bars, timeframeSeconds);
        const yEntry = series.priceToCoordinate(pos.entryPrice);
        const yTarget = series.priceToCoordinate(pos.targetPrice);
        const yStop = series.priceToCoordinate(pos.stopPrice);

        if (x1 === null || yEntry === null || yTarget === null || yStop === null) return null;

        const isShort = pos.side === 'short';
        const left = x1;
        const width = Math.max(70, (x2 ?? x1 + 140) - x1);

        const tpTop = Math.min(yEntry, yTarget);
        const tpHeight = Math.max(6, Math.abs(yTarget - yEntry));
        const slTop = Math.min(yEntry, yStop);
        const slHeight = Math.max(6, Math.abs(yStop - yEntry));

        const reward = Math.abs(pos.targetPrice - pos.entryPrice);
        const risk = Math.abs(pos.entryPrice - pos.stopPrice);
        const rr = risk > 0 ? (reward / risk).toFixed(2) : '0.00';
        const tpPct = pos.entryPrice > 0 ? ((reward / pos.entryPrice) * 100).toFixed(2) : '0.00';
        const slPct = pos.entryPrice > 0 ? ((risk / pos.entryPrice) * 100).toFixed(2) : '0.00';

        const profitBg = pos.profitColor ?? 'rgba(8, 153, 129, 0.22)';
        const stopBg = pos.stopColor ?? 'rgba(242, 54, 69, 0.22)';
        const profitBorder = toSolidAccent(profitBg, '#089981');
        const stopBorder = toSolidAccent(stopBg, '#f23645');
        const entryLineCol = pos.lineColor ?? '#787b86';
        const isPosLocked = locked || Boolean(pos.locked);

        const beginDrag = (handle: DragHandle) => (e: React.PointerEvent) => {
          e.stopPropagation();
          if (isPosLocked) {
            setSelectedId((prev) => (prev === pos.id ? null : pos.id));
            setToolbarPos(null);
            return;
          }
          chart.applyOptions({ handleScroll: false, handleScale: false });
          dragRef.current = {
            id: pos.id,
            handle,
            startX: e.clientX,
            startY: e.clientY,
            moved: false,
            origEntry: pos.entryPrice,
            origTarget: pos.targetPrice,
            origStop: pos.stopPrice,
            origEntryTime: pos.entryTime,
            origExitTime: pos.exitTime,
          };
        };

        return (
          <div key={pos.id} className="pointer-events-none absolute inset-0">
            <div
              onPointerDown={beginDrag('entry')}
              style={{ left, top: tpTop, width, height: tpHeight, backgroundColor: profitBg, borderColor: profitBorder }}
              className={`pointer-events-auto absolute border ${isPosLocked ? 'cursor-default' : 'cursor-move'}`}
            >
              <span
                style={{ color: profitBorder }}
                className="pointer-events-none select-none px-1.5 text-[10px] font-bold"
              >
                {`Target: ${pos.targetPrice.toFixed(2)} (+${tpPct}%)`}
              </span>
            </div>

            <div
              onPointerDown={beginDrag('entry')}
              style={{ left, top: slTop, width, height: slHeight, backgroundColor: stopBg, borderColor: stopBorder }}
              className={`pointer-events-auto absolute border ${isPosLocked ? 'cursor-default' : 'cursor-move'}`}
            >
              <span
                style={{ color: stopBorder }}
                className="pointer-events-none select-none px-1.5 text-[10px] font-bold"
              >
                {`Stop: ${pos.stopPrice.toFixed(2)} (-${slPct}%)`}
              </span>
            </div>

            <div
              onPointerDown={beginDrag('entry')}
              style={{ left, top: yEntry - 9, width, height: 18 }}
              className={`pointer-events-auto absolute flex items-center justify-between px-1.5 ${isPosLocked ? 'cursor-default' : 'cursor-move'}`}
            >
              <div
                style={{ backgroundColor: entryLineCol }}
                className="pointer-events-none absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2"
              />
              <span className="relative z-10 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-[#131722] shadow-sm dark:bg-[#131722]/90 dark:text-[#d1d4dc]">
                {`${isShort ? 'Short' : 'Long'} · R:R ${rr}`}
              </span>
              <div className="relative z-10 flex items-center gap-1">
                <button
                  type="button"
                  title="Edit colors & settings"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId((prev) => (prev === pos.id ? null : pos.id));
                    setToolbarPos(null);
                  }}
                  className="grid h-4 w-4 place-items-center rounded-full bg-[#131722]/80 text-white hover:bg-[#2962ff]"
                >
                  <SlidersHorizontal className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  title="Delete position"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (selectedId === pos.id) {
                      setSelectedId(null);
                      setToolbarPos(null);
                    }
                    onDelete(pos.id);
                  }}
                  className="grid h-4 w-4 place-items-center rounded-full bg-[#131722]/80 text-white hover:bg-[#f23645]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>

            <div
              title={isShort ? 'Drag Stop Loss' : 'Drag Target'}
              onPointerDown={beginDrag(isShort ? 'stop' : 'target')}
              style={{ left: left + width / 2 - 5, top: (isShort ? yStop : yTarget) - 5, borderColor: isShort ? stopBorder : profitBorder }}
              className="pointer-events-auto absolute h-2.5 w-2.5 cursor-ns-resize rounded-full border-2 bg-white shadow"
            />
            <div
              title={isShort ? 'Drag Target' : 'Drag Stop Loss'}
              onPointerDown={beginDrag(isShort ? 'target' : 'stop')}
              style={{ left: left + width / 2 - 5, top: (isShort ? yTarget : yStop) - 5, borderColor: isShort ? profitBorder : stopBorder }}
              className="pointer-events-auto absolute h-2.5 w-2.5 cursor-ns-resize rounded-full border-2 bg-white shadow"
            />
            <div
              title="Drag to resize width"
              onPointerDown={beginDrag('right')}
              style={{ left: left + width - 5, top: yEntry - 5, borderColor: entryLineCol }}
              className="pointer-events-auto absolute h-2.5 w-2.5 cursor-ew-resize rounded-full border-2 bg-white shadow"
            />
          </div>
        );
      })}
    </div>
  );
}
