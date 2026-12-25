package com.example.monitor.check.dto;

import com.example.monitor.check.repository.CheckStatsQueryRepository;

/**
 * 统计响应（设计文档 6.3 的 GET /targets/{id}/stats）。
 *
 * @param window      统计窗口，例如 24h
 * @param total       窗口内检查次数
 * @param successCount 成功次数
 * @param successRate 成功率 0~1，无数据时为 0
 * @param avgLatencyMs 平均延迟，无数据时为 null
 * @param p95LatencyMs P95 延迟，无数据时为 null
 */
public record StatsResponse(
        String window,
        long total,
        long successCount,
        double successRate,
        Double avgLatencyMs,
        Integer p95LatencyMs
) {

    public static StatsResponse of(String window, CheckStatsQueryRepository.Stats stats) {
        return new StatsResponse(
                window,
                stats.total(),
                stats.successCount(),
                stats.successRate(),
                stats.avgLatencyMs(),
                stats.p95LatencyMs()
        );
    }
}
