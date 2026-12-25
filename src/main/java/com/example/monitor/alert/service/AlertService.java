package com.example.monitor.alert.service;

import com.example.monitor.alert.entity.AlertEvent;
import com.example.monitor.alert.entity.AlertStatus;
import com.example.monitor.alert.repository.AlertEventRepository;
import com.example.monitor.target.entity.MonitorTarget;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

/**
 * 告警状态机（设计文档 7.5）。
 *
 * success=true  : 若存在 OPEN 告警 → 置 RESOLVED，记录 resolved_at
 * success=false : 连续失败数达到阈值且当前没有 OPEN 告警 → 新建 OPEN
 *
 * 本类不关心 HTTP 细节，只依赖「本次是否成功」和「当前连续失败数」。
 * 调用方（CheckService）负责把它放在同一个短事务里执行。
 */
@Service
public class AlertService {

    private static final Logger log = LoggerFactory.getLogger(AlertService.class);

    private final AlertEventRepository alertEventRepository;

    public AlertService(AlertEventRepository alertEventRepository) {
        this.alertEventRepository = alertEventRepository;
    }

    /**
     * 检查成功：关闭未恢复的告警。
     */
    @Transactional
    public void handleSuccess(MonitorTarget target) {
        alertEventRepository.findByTargetIdAndStatus(target.getId(), AlertStatus.OPEN)
                .ifPresent(event -> {
                    event.setStatus(AlertStatus.RESOLVED);
                    event.setResolvedAt(Instant.now());
                    alertEventRepository.save(event);
                    log.info("告警恢复 targetId={} alertId={} 持续失败次数={}",
                            target.getId(), event.getId(), event.getFailureCount());
                });
    }

    /**
     * 检查失败：达到阈值且当前无 OPEN 告警时创建告警。
     *
     * @param failureCount 更新后的连续失败次数
     */
    @Transactional
    public void handleFailure(MonitorTarget target, int failureCount) {
        if (failureCount < target.getFailureThreshold()) {
            return;
        }
        if (alertEventRepository.findByTargetIdAndStatus(target.getId(), AlertStatus.OPEN).isPresent()) {
            return;
        }
        AlertEvent event = new AlertEvent();
        event.setTargetId(target.getId());
        event.setTriggeredAt(Instant.now());
        event.setFailureCount(failureCount);
        event.setStatus(AlertStatus.OPEN);
        event.setMessage(String.format("目标 [%s] 连续 %d 次检查失败（阈值 %d）",
                target.getName(), failureCount, target.getFailureThreshold()));
        alertEventRepository.save(event);
        log.warn("告警触发 targetId={} failureCount={} threshold={}",
                target.getId(), failureCount, target.getFailureThreshold());
    }
}
