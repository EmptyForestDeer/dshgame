package com.example.monitor.check.service;

import com.example.monitor.alert.service.AlertService;
import com.example.monitor.check.checker.CheckOutcome;
import com.example.monitor.check.entity.CheckResult;
import com.example.monitor.check.repository.CheckResultRepository;
import com.example.monitor.target.entity.MonitorTarget;
import com.example.monitor.target.repository.TargetRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

/**
 * 「写结果 + 更新失败计数 + 生成/关闭告警」这一组必须原子完成的操作（设计文档 7.5 与 8.2）。
 *
 * 单独成类的原因：Spring 的 @Transactional 走代理，同类内部方法调用不会开启事务。
 * 把事务边界放在独立 Bean 上，调用方（CheckService）的 HTTP 调用才能确定在事务之外。
 */
@Service
public class CheckRecordService {

    private final TargetRepository targetRepository;
    private final CheckResultRepository checkResultRepository;
    private final AlertService alertService;

    public CheckRecordService(TargetRepository targetRepository,
                              CheckResultRepository checkResultRepository,
                              AlertService alertService) {
        this.targetRepository = targetRepository;
        this.checkResultRepository = checkResultRepository;
        this.alertService = alertService;
    }

    /**
     * 在一个短事务内完成：写检查结果 → 更新连续失败计数 → 维护告警状态。
     *
     * 用 SELECT ... FOR UPDATE 锁定目标行，保证计数与告警判定的原子性，
     * 效果等价于设计文档附录里的原子 UPDATE。
     *
     * @return 已落库的检查结果
     */
    @Transactional
    public CheckResult record(Long targetId, CheckOutcome outcome) {
        MonitorTarget target = targetRepository.findByIdForUpdate(targetId)
                .orElseThrow(() -> new IllegalStateException("目标不存在: " + targetId));

        CheckResult result = new CheckResult();
        result.setTargetId(targetId);
        result.setCheckedAt(Instant.now());
        result.setSuccess(outcome.success());
        result.setStatusCode(outcome.statusCode());
        result.setLatencyMs(outcome.latencyMs());
        result.setErrorType(outcome.errorType());
        result.setErrorMessage(outcome.errorMessage());
        checkResultRepository.save(result);

        int failureCount = outcome.success() ? 0 : target.getConsecutiveFailures() + 1;
        // target 是受管实体，字段变更由 dirty checking 在事务提交时写回，避免整行覆盖
        target.setConsecutiveFailures(failureCount);

        if (outcome.success()) {
            alertService.handleSuccess(target);
        } else {
            alertService.handleFailure(target, failureCount);
        }
        return result;
    }
}
