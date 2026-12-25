package com.tradingview.gold_ingestion_service.service;

import com.tradingview.gold_ingestion_service.model.CandleUpdateEvent;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;

/**
 * Polls Swissquote's spot XAU/USD BBO feed every second, aggregates ticks into
 * 1-minute OHLC candles, and forwards updates to market-streaming-service.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GoldFeedPoller {

    private final ObjectMapper objectMapper;
    private final WebClient webClient = WebClient.create();

    @Value("${ingestion.gold.feed-url}")
    private String goldFeedUrl;

    @Value("${ingestion.streaming-service-url}")
    private String streamingServiceUrl;

    private Long currentMinuteBucket = null;
    private double open;
    private double high;
    private double low;
    private double close;
    private double tickVolume = 0;

    /**
     * Fetches the latest spot XAU/USD quote once per second and emits a 1m CandleUpdateEvent.
     */
    @Scheduled(fixedRate = 1000)
    public void pollEverySecond() {
        webClient.get()
                .uri(goldFeedUrl)
                .header("User-Agent", "Mozilla/5.0")
                .header("Accept", "application/json")
                .retrieve()
                .bodyToMono(String.class)
                .timeout(Duration.ofSeconds(3))
                .subscribe(
                        this::handleGoldPayload,
                        err -> log.warn("Gold feed fetch failed: {}", err.getMessage())
                );
    }

    private synchronized void handleGoldPayload(String json) {
        try {
            JsonNode root = objectMapper.readTree(json);
            if (!root.isArray() || root.isEmpty()) {
                return;
            }

            JsonNode entry = root.get(0);
            JsonNode profiles = entry.path("spreadProfilePrices");
            if (!profiles.isArray() || profiles.isEmpty()) {
                return;
            }

            JsonNode chosen = profiles.get(0);
            for (JsonNode p : profiles) {
                if ("Prime".equalsIgnoreCase(p.path("spreadProfile").asString())) {
                    chosen = p;
                    break;
                }
            }

            double bid = chosen.path("bid").asDouble();
            double ask = chosen.path("ask").asDouble();
            if (bid <= 0 || ask <= 0) {
                return;
            }

            double midPrice = BigDecimal.valueOf((bid + ask) / 2.0)
                    .setScale(2, RoundingMode.HALF_UP)
                    .doubleValue();

            long tsMs = entry.path("ts").asLong(System.currentTimeMillis());
            long nowSec = tsMs > 0 ? (tsMs / 1000L) : (System.currentTimeMillis() / 1000L);
            long minuteBucket = nowSec - (nowSec % 60L);

            if (currentMinuteBucket == null || minuteBucket > currentMinuteBucket) {
                currentMinuteBucket = minuteBucket;
                open = midPrice;
                high = midPrice;
                low = midPrice;
                close = midPrice;
                tickVolume = 1;
            } else {
                high = Math.max(high, midPrice);
                low = Math.min(low, midPrice);
                close = midPrice;
                tickVolume += 1;
            }

            CandleUpdateEvent event = CandleUpdateEvent.builder()
                    .symbol("XAUUSD")
                    .resolution("1")
                    .time(currentMinuteBucket)
                    .open(open)
                    .high(high)
                    .low(low)
                    .close(close)
                    .volume(tickVolume)
                    .build();

            log.info("Live Gold Tick: XAUUSD [1] close={} bid={} ask={}", close, bid, ask);

            webClient.post()
                    .uri(streamingServiceUrl)
                    .bodyValue(event)
                    .retrieve()
                    .toBodilessEntity()
                    .subscribe(
                            ok -> {},
                            err -> log.debug("Streaming service unavailable ({}): {}", streamingServiceUrl, err.getMessage())
                    );
        } catch (Exception e) {
            log.warn("Failed to parse Gold payload: {}", e.getMessage());
        }
    }
}
