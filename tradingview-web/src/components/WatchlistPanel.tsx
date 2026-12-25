'use client';

import type { SymbolItem, TickerQuote } from '@/types/market';

interface WatchlistPanelProps {
  symbols: SymbolItem[];
  quotes: Record<string, TickerQuote>;
  activeSymbol: string;
  onSelectSymbol: (symbol: string) => void;
}

function formatPx(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 10) return n.toFixed(2);
  return n.toFixed(4);
}

export default function WatchlistPanel({
  symbols,
  quotes,
  activeSymbol,
  onSelectSymbol,
}: WatchlistPanelProps) {
  const activeMeta = symbols.find((s) => s.symbol === activeSymbol) ?? symbols[0];
  const activeQuote = quotes[activeSymbol];

  const span = activeQuote ? Math.max(activeQuote.high24h - activeQuote.low24h, 0.0001) : 1;
  const pctPos = activeQuote
    ? Math.min(100, Math.max(0, ((activeQuote.last - activeQuote.low24h) / span) * 100))
    : 50;

  return (
    <aside className="tv-surface flex h-full flex-col overflow-hidden select-none">
      <div className="flex items-center justify-between border-b border-[#e0e3eb] px-3 py-2 text-[13px] font-semibold dark:border-[#2a2e39]">
        <span>Watchlist</span>
        <span className="text-[11px] font-normal text-[#787b86]">
          {symbols.length <= 2
            ? symbols.map((s) => s.symbol.replace('USDT', '')).join(' · ')
            : 'All markets'}
        </span>
      </div>

      <div className="grid grid-cols-[1.15fr_1fr_0.85fr_0.8fr] gap-1 border-b border-[#e0e3eb] px-3 py-1.5 text-[11px] text-[#787b86] dark:border-[#2a2e39]">
        <span>Symbol</span>
        <span className="text-right">Last</span>
        <span className="text-right">Chg</span>
        <span className="text-right">Chg%</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {symbols.map((s) => {
          const q = quotes[s.symbol];
          const up = (q?.change ?? 0) >= 0;
          return (
            <button
              key={s.symbol}
              onClick={() => onSelectSymbol(s.symbol)}
              className={`grid w-full grid-cols-[1.15fr_1fr_0.85fr_0.8fr] gap-1 items-center border-b border-[#e0e3eb]/50 px-3 py-2 text-left text-xs tabular-nums transition dark:border-[#2a2e39]/60 ${
                s.symbol === activeSymbol
                  ? 'bg-[#bbd9fb]/35 font-semibold dark:bg-[#2962ff]/20'
                  : 'hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]'
              }`}
            >
              <span className="flex items-center gap-2 font-semibold">
                <span
                  className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white"
                  style={{ backgroundColor: s.color }}
                >
                  {s.tag}
                </span>
                <span className="truncate">{s.symbol.replace('USDT', '')}</span>
              </span>
              <span className="text-right">{q ? formatPx(q.last) : '--'}</span>
              <span className={`text-right ${up ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                {q ? `${up ? '+' : ''}${formatPx(q.change)}` : '--'}
              </span>
              <span className={`text-right ${up ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                {q ? `${up ? '+' : ''}${q.changePct.toFixed(2)}%` : '--'}
              </span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-[#e0e3eb] p-3 dark:border-[#2a2e39]">
        <div className="flex items-center justify-between text-sm font-bold">
          <span>{activeMeta.symbol}</span>
          <span className="text-[11px] font-normal text-[#787b86]">{activeMeta.exchange}</span>
        </div>
        <div className="text-[11px] text-[#787b86]">{activeMeta.name}</div>
        <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
          <span className="text-2xl font-bold">
            {activeQuote ? formatPx(activeQuote.last) : '--'}
          </span>
          <span className="text-xs text-[#787b86]">USD</span>
        </div>
        <div className={`text-xs font-semibold tabular-nums ${(activeQuote?.change ?? 0) >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
          {activeQuote
            ? `${activeQuote.change >= 0 ? '+' : ''}${formatPx(activeQuote.change)} (${activeQuote.changePct.toFixed(2)}%)`
            : '--'}
        </div>
        <div className="mt-2.5 text-[11px] text-[#787b86] tabular-nums">
          <div className="mb-1 flex justify-between">
            <span>{activeQuote ? formatPx(activeQuote.low24h) : '--'}</span>
            <span>Day&apos;s Range</span>
            <span>{activeQuote ? formatPx(activeQuote.high24h) : '--'}</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#e0e3eb] dark:bg-[#2a2e39]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#f23645] to-[#089981]"
              style={{ width: `${pctPos}%` }}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
