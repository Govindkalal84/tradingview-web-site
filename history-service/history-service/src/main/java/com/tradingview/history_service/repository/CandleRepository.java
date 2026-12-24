package com.tradingview.history_service.repository;

import com.tradingview.history_service.model.Candle;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface CandleRepository extends JpaRepository<Candle, Long> {

    @Query("""
        SELECT c FROM Candle c
        WHERE c.symbol = :symbol
          AND c.resolution = :resolution
          AND c.time >= :from
          AND c.time <= :to
        ORDER BY c.time ASC
    """)
    List<Candle> findBars(
            @Param("symbol") String symbol,
            @Param("resolution") String resolution,
            @Param("from") Long from,
            @Param("to") Long to
    );

    List<Candle> findBySymbolAndResolutionOrderByTimeAsc(String symbol, String resolution);
}