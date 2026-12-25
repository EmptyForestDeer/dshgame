package com.example.monitor.check.service;

import com.example.monitor.check.checker.CheckOutcome;
import com.example.monitor.check.checker.HttpChecker;
import com.example.monitor.check.entity.CheckResult;
import com.example.monitor.check.repository.TargetClaimRepository;
import com.example.monitor.common.BizException;
import com.example.monitor.common.ErrorCode;
import com.example.monitor.target.entity.MonitorTarget;
import com.example.monitor.target.repository.TargetRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 手动触发流程（设计文档 7.6 / 9 核心用例 7）。
 */
@ExtendWith(MockitoExtension.class)
class CheckServiceTest {

    @Mock
    private TargetRepository targetRepository;
    @Mock
    private TargetClaimRepository targetClaimRepository;
    @Mock
    private CheckRecordService checkRecordService;
    @Mock
    private HttpChecker httpChecker;

    private CheckService checkService;

    @BeforeEach
    void setUp() {
        checkService = new CheckService(
                targetRepository,
                targetClaimRepository,
                checkRecordService,
                httpChecker,
                new SimpleMeterRegistry()
        );
    }

    private MonitorTarget target(boolean enabled) {
        MonitorTarget target = new MonitorTarget();
        target.setId(1L);
        target.setName("官网首页");
        target.setUrl("https://example.com");
        target.setEnabled(enabled);
        target.setTimeoutMs(5_000);
        return target;
    }

    @Test
    @DisplayName("目标不存在 → 40401")
    void shouldFailWhenTargetMissing() {
        when(targetRepository.findById(1L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> checkService.triggerManualCheck(1L))
                .isInstanceOf(BizException.class)
                .extracting(e -> ((BizException) e).getErrorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);
    }

    @Test
    @DisplayName("目标已禁用 → 40001，且不发起 HTTP 请求")
    void shouldFailWhenTargetDisabled() {
        when(targetRepository.findById(1L)).thenReturn(Optional.of(target(false)));

        assertThatThrownBy(() -> checkService.triggerManualCheck(1L))
                .isInstanceOf(BizException.class)
                .extracting(e -> ((BizException) e).getErrorCode())
                .isEqualTo(ErrorCode.VALIDATION_FAILED);

        verify(httpChecker, never()).check(any());
    }

    @Test
    @DisplayName("抢占失败（上一次检查还在进行）→ 40901")
    void shouldReturnConflictWhenTargetIsBusy() {
        when(targetRepository.findById(1L)).thenReturn(Optional.of(target(true)));
        when(targetClaimRepository.claimForManualCheck(eq(1L), anyLong())).thenReturn(false);

        assertThatThrownBy(() -> checkService.triggerManualCheck(1L))
                .isInstanceOf(BizException.class)
                .extracting(e -> ((BizException) e).getErrorCode())
                .isEqualTo(ErrorCode.CHECK_IN_PROGRESS);

        verify(httpChecker, never()).check(any());
    }

    @Test
    @DisplayName("抢占成功 → 执行检查并落库")
    void shouldRunCheckWhenClaimSucceeds() {
        MonitorTarget target = target(true);
        when(targetRepository.findById(1L)).thenReturn(Optional.of(target));
        when(targetClaimRepository.claimForManualCheck(eq(1L), anyLong())).thenReturn(true);

        CheckOutcome outcome = CheckOutcome.success(200, 88);
        when(httpChecker.check(any())).thenReturn(outcome);

        CheckResult saved = new CheckResult();
        saved.setId(100L);
        saved.setTargetId(1L);
        saved.setSuccess(true);
        saved.setStatusCode(200);
        saved.setLatencyMs(88);
        when(checkRecordService.record(eq(1L), eq(outcome))).thenReturn(saved);

        CheckResult result = checkService.triggerManualCheck(1L);

        assertThat(result.getId()).isEqualTo(100L);
        verify(checkRecordService).record(1L, outcome);
    }
}
