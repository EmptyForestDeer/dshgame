package com.example.monitor.check.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 检查结果的聚合统计（设计文档 6.3 的 stats 与列表内嵌统计）。
 *
 * 用 PostgreSQL 的 FILTER 与 percentile_cont 一次算出成功率、平均延迟与 P95，
 * 避免把全量明细拉回应用层再计算。
 */
@Repository
public class CheckStatsQueryRepository {

    /**
     * 单个窗口内的统计。
     *
     * @param total        检查次数
     * @param successCount 成功次数
     * @param avgLatencyMs 平均延迟，无数据时为 null
     * @param p95LatencyMs P95 延迟，无数据时为 null
     */
    public record Stats(long total, long successCount, Double avgLatencyMs, Integer p95LatencyMs) {

        public static final Stats EMPTY = new Stats(0, 0, null, null);

        public double successRate() {
            return total == 0 ? 0d : (double) successCount / total;
        }
    }

    private static final String SINGLE_SQL = """
            SELECT count(*)                                        AS total,
                   count(*) FILTER (WHERE success)                  AS success_count,
                   avg(latency_ms)                                  AS avg_latency,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95
            FROM check_result
            WHERE target_id = ?
              AND checked_at >= now() - (? * interval '1 second')
            """;

    private static final String BATCH_SQL_TEMPLATE = """
            SELECT target_id,
                   count(*)                                        AS total,
                   count(*) FILTER (WHERE success)                  AS success_count,
                   avg(latency_ms)                                  AS avg_latency
            FROM check_result
            WHERE target_id IN (%s)
              AND checked_at >= now() - (? * interval '1 second')
            GROUP BY target_id
            """;

    private final JdbcTemplate jdbcTemplate;

    public CheckStatsQueryRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Stats statsForTarget(long targetId, long windowSeconds) {
        List<Stats> results = jdbcTemplate.query(
                SINGLE_SQL,
                (rs, rowNum) -> new Stats(
                        rs.getLong("total"),
                        rs.getLong("success_count"),
                        toDouble(rs.getObject("avg_latency")),
                        toInteger(rs.getObject("p95"))
                ),
                targetId, windowSeconds
        );
        return results.isEmpty() ? Stats.EMPTY : withEmptyHandled(results.get(0));
    }

    /**
     * 批量统计，供列表页一次性取回当前页所有目标的 24h 数据，避免 N+1。
     */
    public Map<Long, Stats> statsForTargets(Collection<Long> targetIds, long windowSeconds) {
        if (targetIds == null || targetIds.isEmpty()) {
            return Collections.emptyMap();
        }
        String placeholders = String.join(",", Collections.nCopies(targetIds.size(), "?"));
        String sql = String.format(BATCH_SQL_TEMPLATE, placeholders);

        Object[] args = new Object[targetIds.size() + 1];
        int index = 0;
        for (Long id : targetIds) {
            args[index++] = id;
        }
        args[index] = windowSeconds;

        Map<Long, Stats> stats = new HashMap<>();
        jdbcTemplate.query(sql, rs -> {
            long targetId = rs.getLong("target_id");
            stats.put(targetId, new Stats(
                    rs.getLong("total"),
                    rs.getLong("success_count"),
                    toDouble(rs.getObject("avg_latency")),
                    null
            ));
        }, args);
        return stats;
    }

    private Stats withEmptyHandled(Stats raw) {
        return raw.total() == 0 ? Stats.EMPTY : raw;
    }

    private static Double toDouble(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.doubleValue();
        }
        return null;
    }

    private static Integer toInteger(Object value) {
        Double asDouble = toDouble(value);
        return asDouble == null ? null : (int) Math.round(asDouble);
    }
}
