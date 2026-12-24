package com.tradingview.history_service.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OrderBlockResponse {
    private String id;
    private String kind;          // "bull_ob" | "bear_ob"
    private String timeframeTag;  // "1H" | "5M" | "CHART"
    private Long originTime;
    private Long startTime;
    private Long endTime;
    private Double top;
    private Double mid;
    private Double bottom;
    private String status;        // "fresh" | "tested" | "broken"
    private Integer retestCount;
    private Boolean bosConfirmed;
}
