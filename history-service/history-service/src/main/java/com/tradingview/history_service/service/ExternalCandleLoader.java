package com.tradingview.history_service.service;

import com.tradingview.history_service.model.Candle;
import com.tradingview.history_service.repository.CandleRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * Loads historical candles from PostgreSQL first, falling back to external feeds
 * (Yahoo Finance GC=F / Binance Vision PAXGUSDT for XAUUSD, Binance Vision for *USDT).
 */
@Component
@RequiredArgsConstructor
public class ExternalCandleLoader {

    public record BarLoadResult(List<Candle> bars, String source) {}

    private final CandleRepository candleRepository;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .build();

    public BarLoadResult loadBars(String symbol, String resolution) {
        String sym = symbol.trim().toUpperCase();
        String res = resolution.trim();

        List<Candle> dbBars = candleRepository.findBySymbolAndResolutionOrderByTimeAsc(sym, res);
        if (dbBars.size() >= 30) {
            return new BarLoadResult(dbBars, "PostgreSQL");
        }

        if ("XAUUSD".equals(sym)) {
            List<Candle> goldBars = fetchYahooGoldKlines(sym, res);
            if (goldBars.size() >= 25) {
                return new BarLoadResult(goldBars, "Yahoo Finance Gold (GC=F)");
            }
            List<Candle> paxgBars = fetchBinanceKlines("PAXGUSDT", sym, res);
            if (!paxgBars.isEmpty()) {
                return new BarLoadResult(paxgBars, "Binance Vision (PAXGUSDT)");
            }
        } else if (sym.endsWith("USDT")) {
            List<Candle> remoteBars = fetchBinanceKlines(sym, sym, res);
            if (!remoteBars.isEmpty()) {
                return new BarLoadResult(remoteBars, "Binance Vision (Backend Deep Scan)");
            }
        }

        return new BarLoadResult(dbBars, "PostgreSQL");
    }

    private List<Candle> fetchYahooGoldKlines(String targetSymbol, String resolution) {
        String[] params = toYahooParams(resolution);
        if (params == null) {
            return List.of();
        }
        List<Candle> bars = new ArrayList<>();
        try {
            String url = "https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval="
                    + params[0] + "&range=" + params[1];
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .header("User-Agent", "Mozilla/5.0")
                    .timeout(Duration.ofSeconds(5))
                    .GET()
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200 || resp.body() == null) {
                return bars;
            }

            JsonNode result = objectMapper.readTree(resp.body()).path("chart").path("result");
            if (!result.isArray() || result.isEmpty()) {
                return bars;
            }

            JsonNode first = result.get(0);
            JsonNode timestamps = first.path("timestamp");
            JsonNode quotes = first.path("indicators").path("quote");
            if (!timestamps.isArray() || !quotes.isArray() || quotes.isEmpty()) {
                return bars;
            }

            JsonNode q = quotes.get(0);
            JsonNode opens = q.path("open");
            JsonNode highs = q.path("high");
            JsonNode lows = q.path("low");
            JsonNode closes = q.path("close");
            JsonNode volumes = q.path("volume");

            for (int i = 0; i < timestamps.size(); i++) {
                JsonNode t = timestamps.get(i);
                JsonNode o = opens.get(i);
                JsonNode h = highs.get(i);
                JsonNode l = lows.get(i);
                JsonNode c = closes.get(i);
                if (t == null || o == null || h == null || l == null || c == null
                        || t.isNull() || o.isNull() || h.isNull() || l.isNull() || c.isNull()) {
                    continue;
                }
                JsonNode v = volumes.get(i);
                double vol = (v != null && !v.isNull()) ? v.asDouble(0.0) : 0.0;
                bars.add(Candle.builder()
                        .symbol(targetSymbol)
                        .resolution(resolution)
                        .time(t.asLong())
                        .open(round2(o.asDouble()))
                        .high(round2(h.asDouble()))
                        .low(round2(l.asDouble()))
                        .close(round2(c.asDouble()))
                        .volume(vol)
                        .build());
            }
        } catch (Exception ignored) {
            // Fall back cleanly if Yahoo Finance is unreachable
        }
        return bars;
    }

    private List<Candle> fetchBinanceKlines(String querySymbol, String targetSymbol, String resolution) {
        String interval = toBinanceInterval(resolution);
        List<Candle> bars = new ArrayList<>();
        try {
            String url = "https://data-api.binance.vision/api/v3/klines?symbol=" + querySymbol
                    + "&interval=" + interval + "&limit=1000";
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(4))
                    .GET()
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200 || resp.body() == null) {
                return bars;
            }
            JsonNode rows = objectMapper.readTree(resp.body());
            if (!rows.isArray()) {
                return bars;
            }
            for (JsonNode row : rows) {
                if (!row.isArray() || row.size() < 6) continue;
                bars.add(Candle.builder()
                        .symbol(targetSymbol)
                        .resolution(resolution)
                        .time(row.get(0).asLong() / 1000L)
                        .open(Double.parseDouble(row.get(1).asString()))
                        .high(Double.parseDouble(row.get(2).asString()))
                        .low(Double.parseDouble(row.get(3).asString()))
                        .close(Double.parseDouble(row.get(4).asString()))
                        .volume(Double.parseDouble(row.get(5).asString()))
                        .build());
            }
        } catch (Exception ignored) {
            // Fall back cleanly if external feed is unreachable
        }
        return bars;
    }

    private String[] toYahooParams(String resolution) {
        return switch (resolution) {
            case "1" -> new String[]{"1m", "5d"};
            case "5" -> new String[]{"5m", "5d"};
            case "15" -> new String[]{"15m", "1mo"};
            case "30" -> new String[]{"30m", "1mo"};
            case "60" -> new String[]{"60m", "3mo"};
            case "1D", "D" -> new String[]{"1d", "2y"};
            case "1W", "W" -> new String[]{"1wk", "5y"};
            case "1M", "M" -> new String[]{"1mo", "10y"};
            default -> null;
        };
    }

    private String toBinanceInterval(String resolution) {
        return switch (resolution) {
            case "1" -> "1m";
            case "3" -> "3m";
            case "5" -> "5m";
            case "15" -> "15m";
            case "30" -> "30m";
            case "60" -> "1h";
            case "240" -> "4h";
            case "1D", "D" -> "1d";
            case "1W", "W" -> "1w";
            case "1M", "M" -> "1M";
            default -> "5m";
        };
    }

    private double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
