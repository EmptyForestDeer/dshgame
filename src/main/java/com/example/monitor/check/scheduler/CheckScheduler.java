package com.example.monitor.check.scheduler;

import com.example.monitor.check.repository.TargetClaimRepository;
import com.example.monitor.check.service.CheckService;
import com.example.monitor.config.MonitorProperties;
import com.example.monitor.config.ThreadPoolConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 定时扫描调度器（设计文档 3.3 / 7.1）。
 *
 * 单实例、单 @Scheduled 线程：每轮从 DB 里「抢占」到期目标，然后丢给线程池并发执行。
 * 用 fixedDelay 而不是 fixedRate，保证上一轮结束后再等一个周期，天然避免轮次重叠。
 *
 * 调度本身不阻塞在 HTTP 上：占位是短 SQL，真正的请求由线程池里的 check-worker 执行。
 */
@Component
public class CheckScheduler {

    private static final Logger log = LoggerFactory.getLogger(CheckScheduler.class);

    private final TargetClaimRepository targetClaimRepository;
    private final CheckService checkService;
    private final MonitorProperties properties;
    private final TaskExecutor checkExecutor;

    public CheckScheduler(TargetClaimRepository targetClaimRepository,
                          CheckService checkService,
                          MonitorProperties properties,
                          @Qualifier(ThreadPoolConfig.CHECK_EXECUTOR) TaskExecutor checkExecutor) {
        this.targetClaimRepository = targetClaimRepository;
        this.checkService = checkService;
        this.properties = properties;
        this.checkExecutor = checkExecutor;
    }

    @Scheduled(
            fixedDelayString = "${monitor.scheduler.scan-interval-ms:10000}",
            initialDelayString = "${monitor.scheduler.initial-delay-ms:5000}"
    )
    public void scanDueTargets() {
        long start = System.currentTimeMillis();
        int batchSize = properties.getScheduler().getBatchSize();

        List<Long> claimed;
        try {
            claimed = targetClaimRepository.claimDueTargets(batchSize);
        } catch (Exception e) {
            // 数据库暂时不可用时，本轮跳过，下一轮重试；不要把异常抛给调度框架
            log.error("调度扫描失败，本轮跳过", e);
            return;
        }

        if (claimed.isEmpty()) {
            log.debug("本轮扫描结束，无到期目标");
            return;
        }

        for (Long targetId : claimed) {
            checkExecutor.execute(() -> checkService.runScheduledCheck(targetId));
        }

        log.info("本轮扫描完成 claimed={} batchSize={} elapsedMs={}",
                claimed.size(), batchSize, System.currentTimeMillis() - start);
    }
}
