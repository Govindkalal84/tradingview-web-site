import { DEFAULT_CHART_SETTINGS, type ChartSettings } from '@/types/chartSettings';
import type {
  ActiveIndicator,
  ChartStyleType,
  PaperOrder,
  PriceAlert,
  RightPanelTab,
} from '@/types/chartTools';
import type { Timeframe } from '@/types/market';

export type { RightPanelTab } from '@/types/chartTools';

export interface WorkspaceState {
  symbol: string;
  timeframe: Timeframe;
  dark: boolean;
  chartType: ChartStyleType;
  layoutName: string;
  compareSymbol: string | null;
  ethEnabled: boolean;
  rightTab: RightPanelTab;
  indicators: ActiveIndicator[];
  alerts: PriceAlert[];
  orders: PaperOrder[];
  settings: ChartSettings;
}

const STORAGE_KEY = 'tv_workspace_v3';

export const DEFAULT_INDICATORS: ActiveIndicator[] = [
  { id: 'ind_ema20', type: 'ema20', name: 'EMA', params: '20', visible: true, color: '#2962ff' },
  { id: 'ind_vol', type: 'volume', name: 'Volume', params: 'SMA', visible: true, color: '#089981' },
];

export const DEFAULT_WORKSPACE_STATE: WorkspaceState = {
  symbol: 'BTCUSDT',
  timeframe: '5m',
  dark: false,
  chartType: 'candles',
  layoutName: 'Unnamed',
  compareSymbol: null,
  ethEnabled: true,
  rightTab: 'watchlist',
  indicators: DEFAULT_INDICATORS,
  alerts: [],
  orders: [],
  settings: DEFAULT_CHART_SETTINGS,
};

export function loadWorkspaceState(): WorkspaceState {
  if (typeof window === 'undefined') return DEFAULT_WORKSPACE_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WORKSPACE_STATE;
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    return {
      ...DEFAULT_WORKSPACE_STATE,
      ...parsed,
      indicators: Array.isArray(parsed.indicators) ? parsed.indicators : DEFAULT_INDICATORS,
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      settings: {
        ...DEFAULT_CHART_SETTINGS,
        ...(parsed.settings ?? {}),
      },
    };
  } catch {
    return DEFAULT_WORKSPACE_STATE;
  }
}

export function saveWorkspaceState(partial: Partial<WorkspaceState>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = loadWorkspaceState();
    const next: WorkspaceState = {
      ...current,
      ...partial,
      settings: partial.settings
        ? { ...current.settings, ...partial.settings }
        : current.settings,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }
}