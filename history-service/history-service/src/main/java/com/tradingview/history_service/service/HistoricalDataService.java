package com.tradingview.history_service.service;

import com.tradingview.history_service.model.Candle;
import com.tradingview.history_service.repository.CandleRepository;
import com.tradingview.history_service.response.UdfConfigResponse;
import com.tradingview.history_service.response.UdfHistoryResponse;
import com.tradingview.history_service.response.UdfSymbolInfoResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class HistoricalDataService {

    private final CandleRepository candleRepository;
    private final ExternalCandleLoader externalCandleLoader;
    private static final List<String> SUPPORTED_RESOLUTIONS = List.of("1", "5", "15", "60", "1D", "1W");

    // 1. Platform capabilities & supported timeframes
    public UdfConfigResponse getConfig() {
        return UdfConfigResponse.builder()
                .supportsSearch(true)
                .supportsGroupRequest(false)
                .supportedResolutions(SUPPORTED_RESOLUTIONS)
                .supportsMarks(false)
                .supportsTimescaleMarks(false)
                .supportsTime(true)
                .build();
    }

    // 2. Symbol metadata & decimal scale
    public UdfSymbolInfoResponse getSymbolInfo(String symbol) {
        String normalizedSymbol = symbol.trim().toUpperCase();
        return UdfSymbolInfoResponse.builder()
                .name(normalizedSymbol)
                .ticker(normalizedSymbol)
                .description(normalizedSymbol + " Market Price")
                .type("crypto")
                .session("24x7")
                .exchange("INTERNAL")
                .timezone("Etc/UTC")
                .minmov(1)
                .pricescale(100) // 2 decimal places ($100.50)
                .hasIntraday(true)
                .supportedResolutions(SUPPORTED_RESOLUTIONS)
                .hasNoVolume(false)
                .build();
    }

    // 3. Query DB bars & transform into TradingView columnar arrays
    public UdfHistoryResponse getBars(String symbol, String resolution, Long from, Long to) {
        String normalizedSymbol = symbol.trim().toUpperCase();
        List<Candle> bars = candleRepository.findBars(normalizedSymbol, resolution, from, to);

        if (bars.isEmpty() && "XAUUSD".equals(normalizedSymbol)) {
            bars = externalCandleLoader.loadBars(normalizedSymbol, resolution).bars();
            if (from != null && to != null) {
                bars = bars.stream()
                        .filter(b -> b.getTime() >= from && b.getTime() <= to)
                        .toList();
            }
        }

        if (bars.isEmpty()) {
            return UdfHistoryResponse.builder()
                    .s("no_data")
                    .build();
        }

        int size = bars.size();
        List<Long> t = new ArrayList<>(size);
        List<Double> o = new ArrayList<>(size);
        List<Double> h = new ArrayList<>(size);
        List<Double> l = new ArrayList<>(size);
        List<Double> c = new ArrayList<>(size);
        List<Double> v = new ArrayList<>(size);

        for (Candle bar : bars) {
            t.add(bar.getTime());
            o.add(bar.getOpen());
            h.add(bar.getHigh());
            l.add(bar.getLow());
            c.add(bar.getClose());
            v.add(bar.getVolume());
        }

        return UdfHistoryResponse.builder()
                .s("ok")
                .t(t)
                .o(o)
                .h(h)
                .l(l)
                .c(c)
                .v(v)
                .build();
    }
}