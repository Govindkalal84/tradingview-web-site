package com.tradingview.history_service.controller;

import com.tradingview.history_service.response.OrderBlockScanResponse;
import com.tradingview.history_service.response.UdfConfigResponse;
import com.tradingview.history_service.response.UdfHistoryResponse;
import com.tradingview.history_service.response.UdfSymbolInfoResponse;
import com.tradingview.history_service.service.HistoricalDataService;
import com.tradingview.history_service.service.OrderBlockService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;

@RestController
@RequestMapping("/api/v1")
@CrossOrigin(origins = "*") // Allows frontend chart apps to query without CORS errors
@RequiredArgsConstructor
public class UdfDatafeedController {

    private final HistoricalDataService historicalDataService;
    private final OrderBlockService orderBlockService;

    // 1. Chart Config
    @GetMapping("/config")
    public UdfConfigResponse getConfig() {
        return historicalDataService.getConfig();
    }

    // 2. Server UNIX Time
    @GetMapping("/time")
    public long getServerTime() {
        return Instant.now().getEpochSecond();
    }

    // 3. Symbol Details
    @GetMapping("/symbols")
    public UdfSymbolInfoResponse getSymbolInfo(@RequestParam String symbol) {
        return historicalDataService.getSymbolInfo(symbol);
    }

    // 4. Historical Candlesticks
    @GetMapping("/history")
    public UdfHistoryResponse getHistory(
            @RequestParam String symbol,
            @RequestParam String resolution,
            @RequestParam Long from,
            @RequestParam Long to) {
        return historicalDataService.getBars(symbol, resolution, from, to);
    }

    // 5. Backend Deep Order Block Scanner (PostgreSQL + 1H/5M)
    @GetMapping("/order-blocks")
    public OrderBlockScanResponse getOrderBlocks(
            @RequestParam String symbol,
            @RequestParam(defaultValue = "5") String resolution) {
        return orderBlockService.scanOrderBlocks(symbol, resolution);
    }
}