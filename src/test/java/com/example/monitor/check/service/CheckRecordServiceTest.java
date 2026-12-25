package com.example.monitor.check.service;

import com.example.monitor.alert.service.AlertService;
import com.example.monitor.check.checker.CheckOutcome;
import com.example.monitor.check.entity.CheckResult;
import com.example.monitor.check.repository.CheckResultRepository;
import com.example.monitor.target.entity.MonitorTarget;
import com.example.monitor.target.repository.TargetRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 失败计数与告警联动（设计文档 7.5 / 9 核心用例 4/5）。
 */
@ExtendWith(MockitoExtension.class)
class CheckRecordServiceTest {

    @Mock
    private TargetRepository targetRepository;
    @Mock
    private CheckResultRepository checkResultRepository;
    @Mock
    private AlertService alertService;

    private CheckRecordService checkRecordService;

    @BeforeEach
    void setUp() {
        checkRecordService = new CheckRecordService(
                targetRepository, checkResultRepository, alertService);
    }

    private MonitorTarget targetWithFailures(int failures) {
        MonitorTarget target = new MonitorTarget();
        target.setId(1L);
        target.setName("官网首页");
        target.setFailureThreshold(3);
        target.setConsecutiveFailures(failures);
        return target;
    }

    @Test
    @DisplayName("失败一次：计数 +1 并委托告警判定")
    void shouldIncrementFailureCount() {
        MonitorTarget target = targetWithFailures(2);
        when(targetRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(target));

        checkRecordService.record(1L, CheckOutcome.httpError(500, 120));

        assertThat(target.getConsecutiveFailures()).isEqualTo(3);
        verify(alertService).handleFailure(target, 3);
        verify(checkResultRepository).save(any(CheckResult.class));
    }

    @Test
    @DisplayName("成功一次：计数归零并关闭告警")
    void shouldResetFailureCountOnSuccess() {
        MonitorTarget target = targetWithFailures(5);
        when(targetRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(target));

        checkRecordService.record(1L, CheckOutcome.success(200, 90));

        assertThat(target.getConsecutiveFailures()).isZero();
        verify(alertService).handleSuccess(target);
    }

    @Test
    @DisplayName("落库的检查结果保留分类与消息")
    void shouldPersistOutcomeDetails() {
        MonitorTarget target = targetWithFailures(0);
        when(targetRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(target));

        ArgumentCaptor<CheckResult> captor = ArgumentCaptor.forClass(CheckResult.class);
        checkRecordService.record(1L, CheckOutcome.timeout(1_000, "请求超时（1000ms）"));

        verify(checkResultRepository).save(captor.capture());
        CheckResult saved = captor.getValue();
        assertThat(saved.isSuccess()).isFalse();
        assertThat(saved.getLatencyMs()).isEqualTo(1_000);
        assertThat(saved.getErrorType()).isNotNull();
        assertThat(saved.getErrorMessage()).contains("超时");
        assertThat(saved.getCheckedAt()).isNotNull();
    }
}
