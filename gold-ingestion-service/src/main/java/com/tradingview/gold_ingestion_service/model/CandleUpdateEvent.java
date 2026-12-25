package com.tradingview.gold_ingestion_service.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CandleUpdateEvent {
    private String symbol;       // "XAUUSD"
    private String resolution;   // "1" (TradingView 1m)
    private Long time;           // UNIX epoch seconds
    private Double open;
    private Double high;
    private Double low;
    private Double close;
    private Double volume;
}
