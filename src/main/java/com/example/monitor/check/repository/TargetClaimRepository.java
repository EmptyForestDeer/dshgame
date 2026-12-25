package com.example.monitor.check.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 调度占位（设计文档 7.1）。
 *
 * 用一条 SQL 完成「选出到期目标 + 加行锁跳过已被占用的行 + 推进 last_checked_at + 返回占位成功的 id」。
 * 先 SELECT ... FOR UPDATE SKIP LOCKED 再 UPDATE 保证多实例或重叠轮次不会重复取同一条。
 *
 * 实现说明：Spring Data JPA 的 @Modifying 按「影响行数」处理，无法回读 RETURNING 的结果集，
 * 因此这里直接用 JdbcTemplate。单条语句本身是原子的，不需要额外事务包裹。
 */
@Repository
public class TargetClaimRepository {

    private static final String CLAIM_SQL = """
            WITH due AS (
                SELECT id
                FROM monitor_target
                WHERE enabled = true
                  AND (last_checked_at IS NULL
                       OR last_checked_at + (interval_seconds * interval '1 second') <= now())
                ORDER BY last_checked_at NULLS FIRST
                LIMIT ?
                FOR UPDATE SKIP LOCKED
            )
            UPDATE monitor_target t
            SET last_checked_at = now()
            FROM due
            WHERE t.id = due.id
            RETURNING t.id
            """;

    /**
     * 手动触发的占位：只有「距上次检查已超过 timeoutMs + guardMs」的目标才能抢到，
     * 抢不到说明上一次检查大概率还在进行中。
     */
    private static final String CLAIM_ONE_SQL = """
            UPDATE monitor_target
            SET last_checked_at = now()
            WHERE id = ?
              AND enabled = true
              AND (last_checked_at IS NULL
                   OR last_checked_at <= now() - (? * interval '1 millisecond'))
            """;

    private final JdbcTemplate jdbcTemplate;

    public TargetClaimRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /**
     * 占位并返回本轮要检查的目标 id。
     */
    public List<Long> claimDueTargets(int batchSize) {
        return jdbcTemplate.queryForList(CLAIM_SQL, Long.class, batchSize);
    }

    /**
     * 为手动触发占有目标。
     *
     * @return true 表示占到（可以执行检查），false 表示近期已检查/正在检查
     */
    public boolean claimForManualCheck(long targetId, long guardMillis) {
        int updated = jdbcTemplate.update(CLAIM_ONE_SQL, targetId, guardMillis);
        return updated > 0;
    }
}
