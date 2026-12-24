'use client';

import { useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { ActiveIndicator, IndicatorId } from '@/types/chartTools';

interface IndicatorCatalogItem {
  type: IndicatorId;
  name: string;
  params: string;
  category: 'Technicals' | 'Community' | 'Volume';
  color: string;
  bullColor?: string;
  bearColor?: string;
  description: string;
}

const CATALOG: IndicatorCatalogItem[] = [
  {
    type: 'actual_pressure',
    name: 'Actual Buy / Sell Pressure (1H + 5M)',
    params: '1H+5M, Vol 1.3x',
    category: 'Technicals',
    color: '#089981',
    bullColor: '#089981',
    bearColor: '#f23645',
    description: 'Marks REAL BUY / REAL SELL & 1H+5M aligned candles backed by strong body close and high volume',
  },
  {
    type: 'fake_trap',
    name: 'Fakeout / Trap Detector (Fake Buy & Sell)',
    params: 'Swing 15',
    category: 'Technicals',
    color: '#f59e0b',
    bullColor: '#06b6d4',
    bearColor: '#f59e0b',
    description: 'Spots bull traps (FAKE BUY) & bear traps (FAKE SELL) where price sweeps highs/lows and fails',
  },
  {
    type: 'order_blocks',
    name: 'Order Blocks (1H + 5M SMC Accurate)',
    params: 'BOS/FVG + 50% EQ',
    category: 'Community',
    color: '#7c3aed',
    bullColor: 'rgba(16, 185, 129, 0.12)',
    bearColor: 'rgba(239, 68, 68, 0.12)',
    description: 'Accurate institutional Order Blocks confirmed by BOS/FVG displacement, 50% equilibrium line, and Fresh/Tested/Broken status',
  },
  {
    type: 'supply_demand',
    name: 'Origin & Repeat Buy/Sell Zones (1H + 5M)',
    params: '1H+5M Origin & Repeat',
    category: 'Community',
    color: '#ef4444',
    bullColor: 'rgba(8, 153, 129, 0.12)',
    bearColor: 'rgba(242, 54, 69, 0.12)',
    description: 'Highlights exact responsible Origin candles for previous buying/selling & marks Repeat Buy/Sell reactions (x2, x3)',
  },
  {
    type: 'supertrend',
    name: 'Supertrend (Trend Flip Signals)',
    params: '10, 3',
    category: 'Technicals',
    color: '#2962ff',
    bullColor: '#089981',
    bearColor: '#f23645',
    description: 'Non-repainting ATR trailing trend line with ST BUY and ST SELL flip signals',
  },
  {
    type: 'fvg',
    name: 'FVG / iFVG (Fair Value Gap)',
    params: '10',
    category: 'Community',
    color: '#089981',
    bullColor: 'rgba(8, 153, 129, 0.12)',
    bearColor: 'rgba(242, 54, 69, 0.12)',
    description: 'Highlights bullish and bearish 3-candle imbalance zones directly on chart',
  },
  {
    type: 'ema20',
    name: 'EMA (Exponential Moving Average)',
    params: '20',
    category: 'Technicals',
    color: '#2962ff',
    description: '20-period exponential moving average overlay',
  },
  {
    type: 'ema50',
    name: 'EMA (Exponential Moving Average)',
    params: '50',
    category: 'Technicals',
    color: '#ff9800',
    description: '50-period trend moving average overlay',
  },
  {
    type: 'sma20',
    name: 'SMA (Simple Moving Average)',
    params: '20',
    category: 'Technicals',
    color: '#9c27b0',
    description: '20-period simple moving average overlay',
  },
  {
    type: 'bb',
    name: 'Bollinger Bands',
    params: '20, 2',
    category: 'Technicals',
    color: '#00bcd4',
    description: 'Upper, basis, and lower volatility envelope',
  },
  {
    type: 'rsi',
    name: 'RSI (Relative Strength Index)',
    params: '14',
    category: 'Technicals',
    color: '#7e57c2',
    description: 'Momentum oscillator shown in legend & bottom scale overlay',
  },
  {
    type: 'volume',
    name: 'Volume',
    params: 'SMA',
    category: 'Volume',
    color: '#089981',
    description: 'Candle volume histogram at bottom of main pane',
  },
];

interface IndicatorsModalProps {
  open: boolean;
  activeIndicators: ActiveIndicator[];
  onClose: () => void;
  onToggleIndicator: (item: IndicatorCatalogItem) => void;
}

export default function IndicatorsModal({
  open,
  activeIndicators,
  onClose,
  onToggleIndicator,
}: IndicatorsModalProps) {
  const [query, setQuery] = useState('');

  if (!open) return null;

  const filtered = CATALOG.filter(
    (c) =>
      c.name.toLowerCase().includes(query.toLowerCase()) ||
      c.description.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40"
      onClick={onClose}
    >
      <div
        className="tv-surface flex h-[500px] w-[540px] max-w-[95vw] flex-col overflow-hidden rounded-xl border border-[#e0e3eb] shadow-2xl dark:border-[#2a2e39]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e0e3eb] px-5 py-3.5 dark:border-[#2a2e39]">
          <h2 className="text-base font-bold">Indicators, metrics, and strategies</h2>
          <button onClick={onClose} className="rounded p-1 hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[#e0e3eb] px-4 py-2.5 dark:border-[#2a2e39]">
          <Search className="h-4 w-4 text-[#787b86]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search indicators (Order Blocks, Actual Buy, Fakeout, Supertrend, EMA...)"
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {filtered.map((item) => {
            const active = activeIndicators.some((a) => a.type === item.type);
            return (
              <button
                key={item.type}
                onClick={() => onToggleIndicator(item)}
                className={`mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-[#2962ff]/10 text-[#2962ff]'
                    : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                    <span>{item.name}</span>
                    <span className="rounded bg-[#e0e3eb]/60 px-1.5 py-0.5 text-[10px] font-normal text-[#787b86] dark:bg-[#2a2e39]">
                      {item.category}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#787b86]">{item.description}</p>
                </div>
                {active && <Check className="h-4 w-4 shrink-0 text-[#2962ff]" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
