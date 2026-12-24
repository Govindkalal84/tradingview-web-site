package com.tradingview.history_service.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OrderBlockScanResponse {
    private String symbol;
    private String resolution;
    private String source;
    private Integer scannedCandles;
    private List<OrderBlockResponse> blocks;
}
