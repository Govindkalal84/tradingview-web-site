'use client';

import { useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, SeriesType, UTCTimestamp } from 'lightweight-charts';
import { X } from 'lucide-react';
import ColorPickerPopover from '@/components/ColorPickerPopover';
import type { LongPosition } from '@/types/chartTools';

interface LongPositionOverlayProps {
  chart: IChartApi | null;
  series: ISeriesApi<SeriesType> | null;
  positions: LongPosition[];
  locked?: boolean;
  hidden?: boolean;
  onChange: (next: LongPosition[]) => void;
  onDelete: (id: string) => void;
}

type DragHandle = 'target' | 'stop' | 'entry' | 'right';

export default function LongPositionOverlay({
  chart,
  series,
  positions,
  locked = false,
  hidden = false,
  onChange,
  onDelete,
}: LongPositionOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [, setSyncTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const positionsRef = useRef(positions);
  positionsRef.current = positions;

  const dragRef = useRef<{
    id: string;
    handle: DragHandle;
    startY: number;
    origEntry: number;
    origTarget: number;
    origStop: number;
  } | null>(null);

  useEffect(() => {
    if (!chart) return;
    const onRangeChange = () => setSyncTick((t) => t + 1);
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

    const ro = new ResizeObserver(onRangeChange);
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      ro.disconnect();
    };
  }, [chart]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const el = containerRef.current;
      if (!drag || !chart || !series || !el) return;

      const rect = el.getBoundingClientRect();
      const rawPrice = series.coordinateToPrice(e.clientY - rect.top);
      const rawTime = chart.timeScale().coordinateToTime(e.clientX - rect.left);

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
          } else if (drag.handle === 'right' && rawTime !== null) {
            const t = Number(rawTime);
            if (t > pos.entryTime) next.exitTime = t;
          } else if (drag.handle === 'entry' && rawPrice !== null) {
            const startP = series.coordinateToPrice(drag.startY - rect.top);
            if (startP !== null) {
              const delta = Number(rawPrice) - Number(startP);
              next.entryPrice = drag.origEntry + delta;
              next.targetPrice = drag.origTarget + delta;
              next.stopPrice = drag.origStop + delta;
            }
          }
          return next;
        })
      );
    };

    const onPointerUp = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      chart?.applyOptions({ handleScroll: true, handleScale: true });
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [chart, series, onChange]);

  if (hidden || !chart || !series || positions.length === 0) {
    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />;
  }

  const selectedPos = selectedId ? positions.find((p) => p.id === selectedId) : null;

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {selectedPos && (
        <div
          className="tv-surface pointer-events-auto absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border border-[#e0e3eb] px-2.5 py-1 text-xs shadow-lg dark:border-[#2a2e39]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="font-semibold">
            {selectedPos.side === 'short' ? 'Short Position' : 'Long Position'}
          </span>
          <span className="text-[#787b86]">TP</span>
          <ColorPickerPopover
            value={selectedPos.profitColor ?? 'rgba(8, 153, 129, 0.22)'}
            onChange={(col) =>
              onChange(positions.map((p) => (p.id === selectedPos.id ? { ...p, profitColor: col } : p)))
            }
          />
          <span className="text-[#787b86]">SL</span>
          <ColorPickerPopover
            value={selectedPos.stopColor ?? 'rgba(242, 54, 69, 0.22)'}
            onChange={(col) =>
              onChange(positions.map((p) => (p.id === selectedPos.id ? { ...p, stopColor: col } : p)))
            }
          />
          <button
            onClick={() => setSelectedId(null)}
            className="rounded px-1.5 py-0.5 text-[#787b86] hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]"
          >
            Done
          </button>
        </div>
      )}

      {positions.map((pos) => {
        const x1 = chart.timeScale().timeToCoordinate(pos.entryTime as UTCTimestamp);
        const x2 = chart.timeScale().timeToCoordinate(pos.exitTime as UTCTimestamp);
        const yEntry = series.priceToCoordinate(pos.entryPrice);
        const yTarget = series.priceToCoordinate(pos.targetPrice);
        const yStop = series.priceToCoordinate(pos.stopPrice);

        if (x1 === null || yEntry === null || yTarget === null || yStop === null) return null;

        const isShort = pos.side === 'short';
        const left = x1;
        const width = Math.max(90, (x2 ?? x1 + 150) - x1);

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

        const beginDrag = (handle: DragHandle) => (e: React.PointerEvent) => {
          e.stopPropagation();
          setSelectedId(pos.id);
          if (locked) return;
          chart.applyOptions({ handleScroll: false, handleScale: false });
          dragRef.current = {
            id: pos.id,
            handle,
            startY: e.clientY,
            origEntry: pos.entryPrice,
            origTarget: pos.targetPrice,
            origStop: pos.stopPrice,
          };
        };

        return (
          <div key={pos.id} className="pointer-events-none absolute inset-0">
            <div
              onPointerDown={() => setSelectedId(pos.id)}
              style={{ left, top: tpTop, width, height: tpHeight, backgroundColor: profitBg }}
              className="pointer-events-auto absolute border border-[#089981]"
            >
              <span className="pointer-events-none select-none px-1.5 text-[10px] font-bold text-[#089981]">
                {`Target: ${pos.targetPrice.toFixed(2)} (+${tpPct}%)`}
              </span>
            </div>

            <div
              onPointerDown={() => setSelectedId(pos.id)}
              style={{ left, top: slTop, width, height: slHeight, backgroundColor: stopBg }}
              className="pointer-events-auto absolute border border-[#f23645]"
            >
              <span className="pointer-events-none select-none px-1.5 text-[10px] font-bold text-[#f23645]">
                {`Stop: ${pos.stopPrice.toFixed(2)} (-${slPct}%)`}
              </span>
            </div>

            <div
              onPointerDown={beginDrag('entry')}
              style={{ left, top: yEntry - 9, width, height: 18 }}
              className="pointer-events-auto absolute flex cursor-ns-resize items-center justify-between px-1.5"
            >
              <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-[#787b86]" />
              <span className="relative z-10 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-[#131722] shadow-sm dark:bg-[#131722]/90 dark:text-[#d1d4dc]">
                {`${isShort ? 'Short' : 'Long'} · R:R ${rr}`}
              </span>
              <button
                type="button"
                title="Delete position"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectedId === pos.id) setSelectedId(null);
                  onDelete(pos.id);
                }}
                className="relative z-10 grid h-4 w-4 place-items-center rounded-full bg-[#131722]/80 text-white hover:bg-[#f23645]"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>

            <div
              title={isShort ? 'Drag Stop Loss' : 'Drag Target'}
              onPointerDown={beginDrag(isShort ? 'stop' : 'target')}
              style={{ left: left + width / 2 - 5, top: (isShort ? yStop : yTarget) - 5, borderColor: isShort ? '#f23645' : '#089981' }}
              className="pointer-events-auto absolute h-2.5 w-2.5 cursor-ns-resize rounded-full border-2 bg-white shadow"
            />
            <div
              title={isShort ? 'Drag Target' : 'Drag Stop Loss'}
              onPointerDown={beginDrag(isShort ? 'target' : 'stop')}
              style={{ left: left + width / 2 - 5, top: (isShort ? yTarget : yStop) - 5, borderColor: isShort ? '#089981' : '#f23645' }}
              className="pointer-events-auto absolute h-2.5 w-2.5 cursor-ns-resize rounded-full border-2 bg-white shadow"
            />
            <div
              title="Drag to resize width"
              onPointerDown={beginDrag('right')}
              style={{ left: left + width - 5, top: yEntry - 5 }}
              className="pointer-events-auto absolute h-2.5 w-2.5 cursor-ew-resize rounded-full border-2 border-[#2962ff] bg-white shadow"
            />
          </div>
        );
      })}
    </div>
  );
}
