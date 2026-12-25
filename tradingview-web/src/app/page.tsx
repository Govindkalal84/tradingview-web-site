'use client';

import { useEffect, useRef, useState } from 'react';
import BottomToolbar, { type RangePreset } from '@/components/BottomToolbar';
import ChartSettingsModal from '@/components/ChartSettingsModal';
import IndicatorsModal from '@/components/IndicatorsModal';
import LoginModal from '@/components/LoginModal';
import RightSidebar from '@/components/RightSidebar';
import TopToolbar from '@/components/TopToolbar';
import TradingChart, { type TradingChartHandle } from '@/components/TradingChart';
import { fetchCurrentUser, logoutUser } from '@/services/authService';
import { subscribeWatchlistQuotes } from '@/services/marketWebSocket';
import {
  DEFAULT_WORKSPACE_STATE,
  loadWorkspaceState,
  saveWorkspaceState,
} from '@/services/storageService';
import { WATCHLIST_SYMBOLS } from '@/services/symbolsCatalog';
import type { ChartSettings } from '@/types/chartSettings';
import type {
  ActiveIndicator,
  ChartDrawing,
  ChartStyleType,
  NotificationItem,
  PaperOrder,
  PriceAlert,
  RightPanelTab,
} from '@/types/chartTools';
import type { AuthUser, TickerQuote, Timeframe } from '@/types/market';

export default function HomePage() {
  const chartRef = useRef<TradingChartHandle>(null);

  const [hydrated, setHydrated] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_WORKSPACE_STATE.symbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(DEFAULT_WORKSPACE_STATE.timeframe);
  const [dark, setDark] = useState(DEFAULT_WORKSPACE_STATE.dark);
  const [chartType, setChartType] = useState<ChartStyleType>(DEFAULT_WORKSPACE_STATE.chartType);
  const [layoutName, setLayoutName] = useState(DEFAULT_WORKSPACE_STATE.layoutName);
  const [compareSymbol, setCompareSymbol] = useState<string | null>(DEFAULT_WORKSPACE_STATE.compareSymbol);
  const [ethEnabled, setEthEnabled] = useState(DEFAULT_WORKSPACE_STATE.ethEnabled);
  const [rightTab, setRightTab] = useState<RightPanelTab>(DEFAULT_WORKSPACE_STATE.rightTab);
  const [indicators, setIndicators] = useState<ActiveIndicator[]>(DEFAULT_WORKSPACE_STATE.indicators);
  const [alerts, setAlerts] = useState<PriceAlert[]>(DEFAULT_WORKSPACE_STATE.alerts);
  const [orders, setOrders] = useState<PaperOrder[]>(DEFAULT_WORKSPACE_STATE.orders);
  const [chartSettings, setChartSettings] = useState<ChartSettings>(DEFAULT_WORKSPACE_STATE.settings);

  const [activeRange, setActiveRange] = useState<RangePreset | null>(null);
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [replayActive, setReplayActive] = useState(false);
  const [lastPrice, setLastPrice] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [sourceLabel, setSourceLabel] = useState('Connecting...');
  const [quotes, setQuotes] = useState<Record<string, TickerQuote>>({});
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [searchMode, setSearchMode] = useState<'symbol' | 'compare' | null>(null);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const saved = loadWorkspaceState();
    setSymbol(saved.symbol);
    setTimeframe(saved.timeframe);
    setDark(saved.dark);
    setChartType(saved.chartType);
    setLayoutName(saved.layoutName);
    setCompareSymbol(saved.compareSymbol);
    setEthEnabled(saved.ethEnabled);
    setRightTab(saved.rightTab);
    setIndicators(saved.indicators);
    setAlerts(saved.alerts);
    setOrders(saved.orders);
    setChartSettings(saved.settings);
    setHydrated(true);

    fetchCurrentUser().then(setUser);
    return subscribeWatchlistQuotes((quote) => {
      setQuotes((prev) => ({ ...prev, [quote.symbol]: quote }));
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    if (!hydrated) return;
    saveWorkspaceState({
      symbol,
      timeframe,
      dark,
      chartType,
      layoutName,
      compareSymbol,
      ethEnabled,
      rightTab,
      indicators,
      alerts,
      orders,
      settings: chartSettings,
    });
  }, [hydrated, symbol, timeframe, dark, chartType, layoutName, compareSymbol, ethEnabled, rightTab, indicators, alerts, orders, chartSettings]);

  const activeItem = WATCHLIST_SYMBOLS.find((s) => s.symbol === symbol) ?? WATCHLIST_SYMBOLS[0];
  const compareItem = compareSymbol ? WATCHLIST_SYMBOLS.find((s) => s.symbol === compareSymbol) ?? null : null;

  const pushNotif = (title: string, detail: string) => {
    setNotifications((prev) => [
      { id: `n_${Date.now()}`, title, detail, time: new Date().toLocaleTimeString([], { hour12: false }) },
      ...prev.slice(0, 19),
    ]);
  };

  const handlePriceUpdate = (price: number) => {
    setLastPrice(price);
    setAlerts((prev) => {
      let changed = false;
      const next = prev.map((a) => {
        if (!a.active || a.symbol !== symbol) return a;
        const hit = a.condition === 'above' ? price >= a.price : price <= a.price;
        if (!hit) return a;
        changed = true;
        pushNotif(`Alert Triggered: ${a.symbol}`, `Price crossed ${a.condition} ${a.price} (now ${price.toFixed(2)})`);
        return { ...a, active: false, triggeredAt: new Date().toLocaleTimeString([], { hour12: false }) };
      });
      return changed ? next : prev;
    });
  };

  const handlePlaceOrder = (side: 'BUY' | 'SELL', qty: number, explicitPrice?: number) => {
    const px = explicitPrice ?? quotes[symbol]?.last ?? lastPrice;
    if (!px) return;
    const order: PaperOrder = {
      id: `ord_${Date.now()}`,
      symbol,
      side,
      qty,
      entryPrice: px,
      createdAt: new Date().toLocaleTimeString([], { hour12: false }),
    };
    setOrders((prev) => [order, ...prev]);
    pushNotif(`Order Filled: ${side} ${qty} ${symbol}`, `Executed @ ${px.toFixed(2)}`);
  };

  const handleToggleLogScale = () => {
    setChartSettings((prev) => ({ ...prev, logScale: !prev.logScale }));
  };

  return (
    <div className="grid h-screen w-screen grid-cols-[minmax(0,1fr)_auto] grid-rows-[38px_minmax(0,1fr)_38px] gap-[1px] overflow-hidden bg-[#e0e3eb] dark:bg-[#2a2e39]">
      <TopToolbar
        symbol={symbol}
        timeframe={timeframe}
        dark={dark}
        sourceLabel={sourceLabel}
        user={user}
        chartType={chartType}
        layoutName={layoutName}
        compareSymbol={compareSymbol}
        replayActive={replayActive}
        canUndo={canUndo}
        canRedo={canRedo}
        onSelectTimeframe={(tf) => {
          setActiveRange(null);
          setTimeframe(tf);
        }}
        onOpenSearch={() => {
          setQuery('');
          setSearchMode('symbol');
        }}
        onOpenCompare={() => {
          setQuery('');
          setSearchMode('compare');
        }}
        onToggleTheme={() => setDark((d) => !d)}
        onSelectChartType={setChartType}
        onOpenIndicators={() => setIndicatorsOpen(true)}
        onOpenAlerts={() => setRightTab('alerts')}
        onToggleReplay={() => setReplayActive((v) => !v)}
        onUndo={() => chartRef.current?.undo()}
        onRedo={() => chartRef.current?.redo()}
        onRenameLayout={setLayoutName}
        onOpenTrading={() => setRightTab('trading')}
        onOpenIdeas={() => setRightTab('ideas')}
        onOpenLogin={() => setLoginOpen(true)}
        onLogout={() => {
          logoutUser();
          setUser(null);
        }}
        onSnapshot={() => chartRef.current?.takeSnapshot()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <TradingChart
        ref={chartRef}
        symbolItem={activeItem}
        timeframe={timeframe}
        dark={dark}
        chartType={chartType}
        settings={chartSettings}
        indicators={indicators}
        alerts={alerts}
        orders={orders}
        compareSymbolItem={compareItem}
        replayActive={replayActive}
        onSourceChange={setSourceLabel}
        onToggleLogScale={handleToggleLogScale}
        onPriceUpdate={handlePriceUpdate}
        onQuickOrder={(side, px) => handlePlaceOrder(side, 1, px)}
        onToggleIndicatorVisible={(id) =>
          setIndicators((prev) => prev.map((i) => (i.id === id ? { ...i, visible: !i.visible } : i)))
        }
        onUpdateIndicator={(id, patch) =>
          setIndicators((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
        }
        onDeleteIndicator={(id) => setIndicators((prev) => prev.filter((i) => i.id !== id))}
        onDrawingsChange={setDrawings}
        onHistoryChange={(u, r) => {
          setCanUndo(u);
          setCanRedo(r);
        }}
        onCloseReplay={() => setReplayActive(false)}
        onClearCompare={() => setCompareSymbol(null)}
      />

      <RightSidebar
        activeTab={rightTab}
        symbols={WATCHLIST_SYMBOLS.filter((s) => s.symbol === 'BTCUSDT' || s.symbol === 'XAUUSD')}
        quotes={quotes}
        activeSymbol={symbol}
        lastPrice={lastPrice}
        drawings={drawings}
        indicators={indicators}
        alerts={alerts}
        orders={orders}
        notifications={notifications}
        onChangeTab={setRightTab}
        onSelectSymbol={setSymbol}
        onAddAlert={(price, condition) => {
          setAlerts((prev) => [
            { id: `al_${Date.now()}`, symbol, price, condition, active: true, createdAt: new Date().toLocaleTimeString([], { hour12: false }) },
            ...prev,
          ]);
          pushNotif(`Alert Created: ${symbol}`, `Notify when ${condition} ${price}`);
        }}
        onDeleteAlert={(id) => setAlerts((prev) => prev.filter((a) => a.id !== id))}
        onToggleDrawingVisible={(id) => chartRef.current?.toggleDrawingVisible(id)}
        onToggleDrawingLock={(id) => chartRef.current?.toggleDrawingLock(id)}
        onDeleteDrawing={(id) => chartRef.current?.deleteDrawing(id)}
        onToggleIndicatorVisible={(id) =>
          setIndicators((prev) => prev.map((i) => (i.id === id ? { ...i, visible: !i.visible } : i)))
        }
        onDeleteIndicator={(id) => setIndicators((prev) => prev.filter((i) => i.id !== id))}
        onPlaceOrder={(side, qty) => handlePlaceOrder(side, qty)}
        onCloseOrder={(id) => setOrders((prev) => prev.filter((o) => o.id !== id))}
      />

      <BottomToolbar
        activeRange={activeRange}
        logScale={chartSettings.logScale}
        ethEnabled={ethEnabled}
        onSelectRange={(preset) => {
          setActiveRange(preset);
          chartRef.current?.setVisibleRangePreset(preset);
        }}
        onGoToDate={(iso) => chartRef.current?.scrollToDate(iso)}
        onToggleEth={() => setEthEnabled((v) => !v)}
        onAutoScale={() => chartRef.current?.setAutoScale()}
        onToggleLogScale={handleToggleLogScale}
      />

      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />

      <IndicatorsModal
        open={indicatorsOpen}
        activeIndicators={indicators}
        onClose={() => setIndicatorsOpen(false)}
        onToggleIndicator={(item) => {
          setIndicators((prev) => {
            const exists = prev.some((i) => i.type === item.type);
            if (exists) return prev.filter((i) => i.type !== item.type);
            return [
              ...prev,
              {
                id: `ind_${item.type}`,
                type: item.type,
                name: item.name,
                params: item.params,
                visible: true,
                color: item.color,
                bullColor: item.bullColor,
                bearColor: item.bearColor,
              },
            ];
          });
        }}
      />

      <ChartSettingsModal
        open={settingsOpen}
        settings={chartSettings}
        onClose={() => setSettingsOpen(false)}
        onApply={setChartSettings}
      />

      {searchMode && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45"
          onClick={() => setSearchMode(null)}
        >
          <div className="tv-surface w-[480px] max-w-[94vw] overflow-hidden rounded-lg border border-[#e0e3eb] shadow-2xl dark:border-[#2a2e39]" onClick={(e) => e.stopPropagation()}>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchMode === 'compare' ? 'Compare with another symbol...' : 'Symbol search (BTCUSDT, XAUUSD, EURUSD, AAPL...)'}
              className="w-full border-b border-[#e0e3eb] bg-transparent px-4 py-3 text-sm outline-none dark:border-[#2a2e39]"
            />
            <div className="max-h-72 overflow-y-auto p-1.5">
              {WATCHLIST_SYMBOLS.filter(
                (s) =>
                  s.symbol.includes(query.toUpperCase()) ||
                  s.name.toUpperCase().includes(query.toUpperCase())
              ).map((s) => (
                <button
                  key={s.symbol}
                  onClick={() => {
                    if (searchMode === 'compare') {
                      setCompareSymbol(s.symbol === symbol ? null : s.symbol);
                    } else {
                      setSymbol(s.symbol);
                    }
                    setSearchMode(null);
                  }}
                  className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-xs hover:bg-[#f0f3fa] dark:hover:bg-[#2a2e39]"
                >
                  <span className="font-bold">{s.symbol}</span>
                  <span className="text-[#787b86]">{`${s.name} \u00B7 ${s.exchange}`}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
