package com.example.monitor.check.service;

import com.example.monitor.check.checker.CheckOutcome;
import com.example.monitor.check.checker.HttpChecker;
import com.example.monitor.check.entity.CheckResult;
import com.example.monitor.check.repository.TargetClaimRepository;
import com.example.monitor.common.BizException;
import com.example.monitor.common.ErrorCode;
import com.example.monitor.target.entity.MonitorTarget;
import com.example.monitor.target.repository.TargetRepository;
import com.example.monitor.target.service.UrlValidator;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 检查编排（设计文档 7.6 / 8.2）。
 *
 * 事务边界：HTTP 调用一律在事务外，只有「写结果 + 计数 + 告警」进短事务。
 * 本类不抛业务异常给调度器，单目标失败只影响该目标。
 */
@Service
public class CheckService {

    private static final Logger log = LoggerFactory.getLogger(CheckService.class);

    /** 手动触发的宽限期：超过 timeoutMs 之后再多等 5s，才认为上一次检查已经结束 */
    private static final long MANUAL_GUARD_EXTRA_MS = 5_000L;

    private final TargetRepository targetRepository;
    private final TargetClaimRepository targetClaimRepository;
    private final CheckRecordService checkRecordService;
    private final HttpChecker httpChecker;
    private final MeterRegistry meterRegistry;

    public CheckService(TargetRepository targetRepository,
                        TargetClaimRepository targetClaimRepository,
                        CheckRecordService checkRecordService,
                        HttpChecker httpChecker,
                        MeterRegistry meterRegistry) {
        this.targetRepository = targetRepository;
        this.targetClaimRepository = targetClaimRepository;
        this.checkRecordService = checkRecordService;
        this.httpChecker = httpChecker;
        this.meterRegistry = meterRegistry;
    }

    /**
     * 调度入口：对一个已占位的目标执行检查。任何异常都在这里消化，不中断整轮扫描。
     */
    public void runScheduledCheck(Long targetId) {
        MonitorTarget target = targetRepository.findById(targetId).orElse(null);
        if (target == null) {
            log.warn("调度到的目标已不存在 targetId={}", targetId);
            return;
        }
        if (!target.isEnabled()) {
            log.debug("目标已禁用，跳过 targetId={}", targetId);
            return;
        }
        try {
            CheckOutcome outcome = httpChecker.check(target);
            checkRecordService.record(targetId, outcome);
            recordMetrics(outcome);
            log.info("检查完成 targetId={} url={} success={} statusCode={} latencyMs={} errorType={}",
                    targetId,
                    UrlValidator.toLogSafe(target.getUrl()),
                    outcome.success(),
                    outcome.statusCode(),
                    outcome.latencyMs(),
                    outcome.errorType());
        } catch (Exception e) {
            // 落库失败等异常：记录但不抛出，避免影响同一轮其他目标
            log.error("检查执行失败 targetId={}", targetId, e);
        }
    }

    /**
     * 手动触发（设计文档 7.6）：同步执行一次检查并返回结果。
     *
     * 用条件 UPDATE 原子地抢占目标，抢占失败即视为「正在检查」，返回 409，
     * 不依赖任何进程内锁，多实例下同样成立。
     */
    public CheckResult triggerManualCheck(Long targetId) {
        MonitorTarget target = targetRepository.findById(targetId)
                .orElseThrow(() -> new BizException(ErrorCode.NOT_FOUND, "目标不存在: " + targetId));

        if (!target.isEnabled()) {
            throw new BizException(ErrorCode.VALIDATION_FAILED, "目标已禁用，无法触发检查");
        }

        long guardMillis = target.getTimeoutMs() + MANUAL_GUARD_EXTRA_MS;
        if (!targetClaimRepository.claimForManualCheck(targetId, guardMillis)) {
            throw new BizException(ErrorCode.CHECK_IN_PROGRESS);
        }

        // 抢占成功后重新读取，拿到最新的 last_checked_at
        MonitorTarget claimed = targetRepository.findById(targetId)
                .orElseThrow(() -> new BizException(ErrorCode.NOT_FOUND, "目标不存在: " + targetId));

        CheckOutcome outcome = httpChecker.check(claimed);
        CheckResult result = checkRecordService.record(targetId, outcome);
        recordMetrics(outcome);

        log.info("手动检查完成 targetId={} url={} success={} statusCode={} latencyMs={}",
                targetId,
                UrlValidator.toLogSafe(claimed.getUrl()),
                outcome.success(),
                outcome.statusCode(),
                outcome.latencyMs());
        return result;
    }

    private void recordMetrics(CheckOutcome outcome) {
        String result = outcome.success() ? "success" : "failure";
        meterRegistry.counter("monitor.check.total", "result", result).increment();
        if (!outcome.success()) {
            meterRegistry.counter("monitor.check.failure",
                    "errorType", outcome.errorType() == null ? "UNKNOWN" : outcome.errorType().name()).increment();
        }
    }
}
