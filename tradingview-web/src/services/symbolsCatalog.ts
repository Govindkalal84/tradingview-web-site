import type { SymbolItem, Timeframe } from '@/types/market';

export const TIMEFRAMES: { label: string; value: Timeframe; udf: string; seconds: number }[] = [
  { label: '1m', value: '1m', udf: '1', seconds: 60 },
  { label: '3m', value: '3m', udf: '3', seconds: 180 },
  { label: '5m', value: '5m', udf: '5', seconds: 300 },
  { label: '15m', value: '15m', udf: '15', seconds: 900 },
  { label: '30m', value: '30m', udf: '30', seconds: 1800 },
  { label: '1h', value: '1h', udf: '60', seconds: 3600 },
  { label: '4h', value: '4h', udf: '240', seconds: 14400 },
  { label: 'D', value: '1d', udf: '1D', seconds: 86400 },
  { label: 'W', value: '1w', udf: '1W', seconds: 604800 },
  { label: 'M', value: '1M', udf: '1M', seconds: 2592000 },
];

export const WATCHLIST_SYMBOLS: SymbolItem[] = [
  { symbol: 'BTCUSDT', name: 'Bitcoin / TetherUS', exchange: 'BINANCE', assetClass: 'crypto', basePrice: 95800, color: '#f7931a', tag: 'B', binanceSymbol: 'BTCUSDT' },
  { symbol: 'ETHUSDT', name: 'Ethereum / TetherUS', exchange: 'BINANCE', assetClass: 'crypto', basePrice: 3450, color: '#627eea', tag: 'E', binanceSymbol: 'ETHUSDT' },
  { symbol: 'SOLUSDT', name: 'Solana / TetherUS', exchange: 'BINANCE', assetClass: 'crypto', basePrice: 215, color: '#00bfa5', tag: 'S', binanceSymbol: 'SOLUSDT' },
  { symbol: 'XAUUSD', name: 'Gold Spot / US Dollar', exchange: 'SWISSQUOTE', assetClass: 'gold', basePrice: 3636.40, color: '#eab308', tag: 'Au' },
  { symbol: 'EURUSD', name: 'Euro / US Dollar', exchange: 'FOREXCOM', assetClass: 'forex', basePrice: 1.0542, color: '#2563eb', tag: '€' },
  { symbol: 'GBPUSD', name: 'British Pound / US Dollar', exchange: 'FOREXCOM', assetClass: 'forex', basePrice: 1.2922, color: '#0ea5e9', tag: '£' },
  { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', assetClass: 'stock', basePrice: 242.50, color: '#1e293b', tag: 'A' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', assetClass: 'stock', basePrice: 138.80, color: '#16a34a', tag: 'N' },
];