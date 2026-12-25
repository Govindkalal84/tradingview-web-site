package com.tradingview.gold_ingestion_service;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class GoldIngestionServiceApplication {

    public static void main(String[] args) {
        SpringApplication.run(GoldIngestionServiceApplication.class, args);
    }
}
