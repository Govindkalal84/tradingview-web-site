import type { Time } from 'lightweight-charts';

export type ChartStyleType =
  | 'candles'
  | 'hollow'
  | 'heikin_ashi'
  | 'bars'
  | 'line'
  | 'area';

export type DrawingToolId =
  | 'cursor'
  | 'dot'
  | 'arrow'
  | 'trend'
  | 'ray'
  | 'hline'
  | 'vline'
  | 'fib'
  | 'pattern'
  | 'long_pos'
  | 'short_pos'
  | 'box'
  | 'circle'
  | 'brush'
  | 'text'
  | 'emoji'
  | 'measure'
  | 'zoom';

export interface DrawingPoint {
  time: Time;
  price: number;
}

export interface LongPosition {
  id: string;
  side?: 'long' | 'short';
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  targetPrice: number;
  stopPrice: number;
  profitColor?: string;
  stopColor?: string;
  lineColor?: string;
  locked?: boolean;
}

export interface PositionBoxData {
  entryPrice: number;
  tpPrice: number;
  slPrice: number;
  startTime: Time;
  endTime: Time;
}

export interface ChartDrawing {
  id: string;
  tool: Exclude<DrawingToolId, 'cursor' | 'dot' | 'arrow' | 'zoom'>;
  name: string;
  points: DrawingPoint[];
  position?: PositionBoxData;
  color: string;
  text?: string;
  visible: boolean;
  locked: boolean;
}

export type IndicatorId =
  | 'ema20'
  | 'ema50'
  | 'sma20'
  | 'bb'
  | 'rsi'
  | 'fvg'
  | 'volume'
  | 'actual_pressure'
  | 'fake_trap'
  | 'supply_demand'
  | 'order_blocks'
  | 'supertrend';

export interface ActiveIndicator {
  id: string;
  type: IndicatorId;
  name: string;
  params: string;
  visible: boolean;
  color: string;
  bullColor?: string;
  bearColor?: string;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  condition: 'above' | 'below';
  active: boolean;
  createdAt: string;
  triggeredAt?: string;
}

export interface PaperOrder {
  id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  entryPrice: number;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
}

export type RightPanelTab =
  | 'watchlist'
  | 'alerts'
  | 'objects'
  | 'trading'
  | 'ideas'
  | 'calendar'
  | 'community'
  | 'notifications'
  | 'chat'
  | 'apps'
  | null;