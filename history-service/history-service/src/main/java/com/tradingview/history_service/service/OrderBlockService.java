package com.tradingview.history_service.service;

import com.tradingview.history_service.model.Candle;
import com.tradingview.history_service.repository.CandleRepository;
import com.tradingview.history_service.response.OrderBlockResponse;
import com.tradingview.history_service.response.OrderBlockScanResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class OrderBlockService {

    private static final Pattern KLINE_ROW_PATTERN = Pattern.compile(
            "\\[(\\d+),\"([^\"]+)\",\"([^\"]+)\",\"([^\"]+)\",\"([^\"]+)\",\"([^\"]+)\""
    );

    private final CandleRepository candleRepository;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .build();

    /**
     * Scans deep historical candles (PostgreSQL first, Binance 1000-bar fallback for crypto)
     * across both 1H ("60") and the requested timeframe to detect previous institutional Order Blocks.
     */
    public OrderBlockScanResponse scanOrderBlocks(String symbol, String resolution) {
        String sym = symbol.trim().toUpperCase();
        String res = resolution.trim();

        BarLoadResult chartLoad = loadDeepBars(sym, res);
        List<Candle> chartBars = chartLoad.bars();
        if (chartBars.size() < 25) {
            return OrderBlockScanResponse.builder()
                    .symbol(sym)
                    .resolution(res)
                    .source(chartLoad.source())
                    .scannedCandles(chartBars.size())
                    .blocks(List.of())
                    .build();
        }

        List<OrderBlockResponse> results = new ArrayList<>();
        int scanned = chartBars.size();

        if (!"60".equals(res)) {
            BarLoadResult htfLoad = loadDeepBars(sym, "60");
            if (htfLoad.bars().size() >= 25) {
                scanned += htfLoad.bars().size();
                results.addAll(detectForTimeframe(htfLoad.bars(), chartBars, "1H"));
            }
            String ltfTag = "5".equals(res) ? "5M" : "CHART";
            results.addAll(detectForTimeframe(chartBars, chartBars, ltfTag));
        } else {
            results.addAll(detectForTimeframe(chartBars, chartBars, "1H"));
            BarLoadResult ltfLoad = loadDeepBars(sym, "5");
            if (ltfLoad.bars().size() >= 25) {
                scanned += ltfLoad.bars().size();
                results.addAll(detectForTimeframe(ltfLoad.bars(), chartBars, "5M"));
            }
        }

        return OrderBlockScanResponse.builder()
                .symbol(sym)
                .resolution(res)
                .source(chartLoad.source())
                .scannedCandles(scanned)
                .blocks(results)
                .build();
    }

    private BarLoadResult loadDeepBars(String symbol, String resolution) {
        List<Candle> dbBars = candleRepository.findBySymbolAndResolutionOrderByTimeAsc(symbol, resolution);
        if (dbBars.size() >= 30) {
            return new BarLoadResult(dbBars, "PostgreSQL");
        }
        if (symbol.endsWith("USDT")) {
            List<Candle> remoteBars = fetchBinanceKlines(symbol, toBinanceInterval(resolution));
            if (!remoteBars.isEmpty()) {
                return new BarLoadResult(remoteBars, "Binance Vision (Backend Deep Scan)");
            }
        }
        return new BarLoadResult(dbBars, "PostgreSQL");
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

    private List<Candle> fetchBinanceKlines(String symbol, String interval) {
        List<Candle> bars = new ArrayList<>();
        try {
            String url = "https://data-api.binance.vision/api/v3/klines?symbol=" + symbol
                    + "&interval=" + interval + "&limit=1000";
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(4))
                    .GET()
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200 || resp.body() == null) {
                return bars;
            }
            Matcher m = KLINE_ROW_PATTERN.matcher(resp.body());
            while (m.find()) {
                bars.add(Candle.builder()
                        .symbol(symbol)
                        .resolution(interval)
                        .time(Long.parseLong(m.group(1)) / 1000L)
                        .open(Double.parseDouble(m.group(2)))
                        .high(Double.parseDouble(m.group(3)))
                        .low(Double.parseDouble(m.group(4)))
                        .close(Double.parseDouble(m.group(5)))
                        .volume(Double.parseDouble(m.group(6)))
                        .build());
            }
        } catch (Exception ignored) {
            // Fall back cleanly if external feed is unreachable
        }
        return bars;
    }

    private List<OrderBlockResponse> detectForTimeframe(
            List<Candle> sourceBars,
            List<Candle> evalBars,
            String timeframeTag
    ) {
        if (sourceBars.size() < 25 || evalBars.isEmpty()) return List.of();

        double[] atr = calcAtr(sourceBars, 14);
        long evalLastTime = evalBars.get(evalBars.size() - 1).getTime();

        List<OrderBlockResponse> bullItems = new ArrayList<>();
        List<OrderBlockResponse> bearItems = new ArrayList<>();

        for (int i = 12; i < sourceBars.size() - 3; i++) {
            Candle ob = sourceBars.get(i);
            Candle c1 = sourceBars.get(i + 1);
            Candle c2 = sourceBars.get(i + 2);
            double localAtr = atr[i] > 0 ? atr[i] : Math.max(ob.getHigh() - ob.getLow(), 0.0001);

            double swingHigh = -Double.MAX_VALUE;
            double swingLow = Double.MAX_VALUE;
            for (int j = i - 10; j < i; j++) {
                swingHigh = Math.max(swingHigh, sourceBars.get(j).getHigh());
                swingLow = Math.min(swingLow, sourceBars.get(j).getLow());
            }

            double bullMoveEnd = Math.max(c1.getClose(), c2.getClose());
            boolean bullBos = bullMoveEnd > swingHigh;
            boolean bullFvg = c2.getLow() > ob.getHigh();
            boolean isBullOb = ob.getClose() < ob.getOpen()
                    && c1.getClose() > c1.getOpen()
                    && (bullMoveEnd - ob.getLow()) >= localAtr * 1.45
                    && (bullBos || bullFvg);

            if (isBullOb) {
                double top = ob.getOpen() > ob.getLow() ? ob.getOpen() : ob.getHigh();
                double bottom = ob.getLow();
                if (top > bottom && !overlaps(bullItems, true, bottom, localAtr)) {
                    bullItems.add(buildOrderBlock(
                            "bull_ob", timeframeTag, ob.getTime(), c2.getTime(),
                            top, bottom, bullBos, evalBars, evalLastTime
                    ));
                }
            }

            double bearMoveEnd = Math.min(c1.getClose(), c2.getClose());
            boolean bearBos = bearMoveEnd < swingLow;
            boolean bearFvg = c2.getHigh() < ob.getLow();
            boolean isBearOb = ob.getClose() > ob.getOpen()
                    && c1.getClose() < c1.getOpen()
                    && (ob.getHigh() - bearMoveEnd) >= localAtr * 1.45
                    && (bearBos || bearFvg);

            if (isBearOb) {
                double top = ob.getHigh();
                double bottom = ob.getHigh() > ob.getOpen() ? ob.getOpen() : ob.getLow();
                if (top > bottom && !overlaps(bearItems, false, top, localAtr)) {
                    bearItems.add(buildOrderBlock(
                            "bear_ob", timeframeTag, ob.getTime(), c2.getTime(),
                            top, bottom, bearBos, evalBars, evalLastTime
                    ));
                }
            }
        }

        List<OrderBlockResponse> kept = new ArrayList<>();
        kept.addAll(keepActiveAndLatestBroken(bullItems));
        kept.addAll(keepActiveAndLatestBroken(bearItems));
        return kept;
    }

    private OrderBlockResponse buildOrderBlock(
            String kind,
            String timeframeTag,
            long originTime,
            long afterTime,
            double top,
            double bottom,
            boolean bosConfirmed,
            List<Candle> evalBars,
            long evalLastTime
    ) {
        boolean isBull = "bull_ob".equals(kind);
        long endTime = evalLastTime;
        boolean active = true;
        boolean leftZone = false;
        int retestCount = 0;
        int lastTouchIdx = -10;

        for (int k = 0; k < evalBars.size() - 1; k++) {
            Candle b = evalBars.get(k);
            if (b.getTime() <= afterTime) continue;

            if (isBull) {
                if (b.getClose() < bottom) {
                    endTime = b.getTime();
                    active = false;
                    break;
                }
                if (!leftZone && b.getLow() > top) {
                    leftZone = true;
                    continue;
                }
                if (leftZone && b.getLow() <= top && b.getClose() >= bottom && k - lastTouchIdx >= 3) {
                    double range = b.getHigh() - b.getLow();
                    double lowerWick = Math.min(b.getOpen(), b.getClose()) - b.getLow();
                    if (b.getClose() > b.getOpen() || (range > 0 && lowerWick / range >= 0.4)) {
                        retestCount++;
                        lastTouchIdx = k;
                        leftZone = false;
                    }
                }
            } else {
                if (b.getClose() > top) {
                    endTime = b.getTime();
                    active = false;
                    break;
                }
                if (!leftZone && b.getHigh() < bottom) {
                    leftZone = true;
                    continue;
                }
                if (leftZone && b.getHigh() >= bottom && b.getClose() <= top && k - lastTouchIdx >= 3) {
                    double range = b.getHigh() - b.getLow();
                    double upperWick = b.getHigh() - Math.max(b.getOpen(), b.getClose());
                    if (b.getClose() < b.getOpen() || (range > 0 && upperWick / range >= 0.4)) {
                        retestCount++;
                        lastTouchIdx = k;
                        leftZone = false;
                    }
                }
            }
        }

        String status = !active ? "broken" : (retestCount > 0 ? "tested" : "fresh");
        double mid = Math.round(((top + bottom) / 2.0) * 10000.0) / 10000.0;

        return OrderBlockResponse.builder()
                .id("be_ob_" + timeframeTag + "_" + kind + "_" + originTime)
                .kind(kind)
                .timeframeTag(timeframeTag)
                .originTime(originTime)
                .startTime(originTime)
                .endTime(endTime)
                .top(top)
                .mid(mid)
                .bottom(bottom)
                .status(status)
                .retestCount(retestCount)
                .bosConfirmed(bosConfirmed)
                .build();
    }

    private boolean overlaps(List<OrderBlockResponse> items, boolean isBull, double level, double atr) {
        for (OrderBlockResponse item : items) {
            double ref = isBull ? item.getBottom() : item.getTop();
            if (Math.abs(ref - level) < atr * 0.55) {
                return true;
            }
        }
        return false;
    }

    private List<OrderBlockResponse> keepActiveAndLatestBroken(List<OrderBlockResponse> items) {
        List<OrderBlockResponse> activeOnes = new ArrayList<>();
        OrderBlockResponse latestBroken = null;
        for (OrderBlockResponse item : items) {
            if ("broken".equals(item.getStatus())) {
                latestBroken = item;
            } else {
                activeOnes.add(item);
            }
        }
        List<OrderBlockResponse> result = new ArrayList<>();
        if (latestBroken != null) {
            result.add(latestBroken);
        }
        int start = Math.max(0, activeOnes.size() - 4);
        result.addAll(activeOnes.subList(start, activeOnes.size()));
        return result;
    }

    private double[] calcAtr(List<Candle> bars, int period) {
        double[] atr = new double[bars.size()];
        if (bars.size() <= period) return atr;
        double trSum = 0.0;
        for (int i = 1; i < bars.size(); i++) {
            Candle b = bars.get(i);
            double prevClose = bars.get(i - 1).getClose();
            double tr = Math.max(
                    b.getHigh() - b.getLow(),
                    Math.max(Math.abs(b.getHigh() - prevClose), Math.abs(b.getLow() - prevClose))
            );
            if (i <= period) {
                trSum += tr;
                if (i == period) atr[i] = trSum / period;
            } else {
                atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
            }
        }
        return atr;
    }

    private record BarLoadResult(List<Candle> bars, String source) {}
}
