package com.example.monitor.alert;

import com.example.monitor.alert.entity.AlertEvent;
import com.example.monitor.alert.entity.AlertStatus;
import com.example.monitor.alert.repository.AlertEventRepository;
import com.example.monitor.alert.service.AlertService;
import com.example.monitor.target.entity.MonitorTarget;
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
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 告警状态机（设计文档 7.5 / 9 核心用例 4/5）。
 */
@ExtendWith(MockitoExtension.class)
class AlertServiceTest {

    @Mock
    private AlertEventRepository alertEventRepository;

    private AlertService alertService;

    @BeforeEach
    void setUp() {
        alertService = new AlertService(alertEventRepository);
    }

    private MonitorTarget target(int failureThreshold) {
        MonitorTarget target = new MonitorTarget();
        target.setId(1L);
        target.setName("官网首页");
        target.setFailureThreshold(failureThreshold);
        return target;
    }

    @Test
    @DisplayName("连续失败达到阈值且无 OPEN 告警 → 新建 OPEN 告警")
    void shouldOpenAlertWhenThresholdReached() {
        when(alertEventRepository.findByTargetIdAndStatus(1L, AlertStatus.OPEN))
                .thenReturn(Optional.empty());

        alertService.handleFailure(target(3), 3);

        ArgumentCaptor<AlertEvent> captor = ArgumentCaptor.forClass(AlertEvent.class);
        verify(alertEventRepository).save(captor.capture());
        AlertEvent saved = captor.getValue();
        assertThat(saved.getStatus()).isEqualTo(AlertStatus.OPEN);
        assertThat(saved.getFailureCount()).isEqualTo(3);
        assertThat(saved.getTriggeredAt()).isNotNull();
        assertThat(saved.getResolvedAt()).isNull();
    }

    @Test
    @DisplayName("连续失败未达阈值 → 不产生告警")
    void shouldNotOpenAlertBelowThreshold() {
        alertService.handleFailure(target(3), 2);

        verify(alertEventRepository, never()).save(any());
    }

    @Test
    @DisplayName("已有 OPEN 告警 → 不重复创建")
    void shouldNotDuplicateOpenAlert() {
        AlertEvent existing = new AlertEvent();
        existing.setId(9L);
        existing.setStatus(AlertStatus.OPEN);
        when(alertEventRepository.findByTargetIdAndStatus(1L, AlertStatus.OPEN))
                .thenReturn(Optional.of(existing));

        alertService.handleFailure(target(3), 5);

        verify(alertEventRepository, never()).save(any());
    }

    @Test
    @DisplayName("恢复成功且存在 OPEN 告警 → 置 RESOLVED 并写 resolved_at")
    void shouldResolveOpenAlertOnSuccess() {
        AlertEvent existing = new AlertEvent();
        existing.setId(9L);
        existing.setStatus(AlertStatus.OPEN);
        existing.setFailureCount(4);
        when(alertEventRepository.findByTargetIdAndStatus(1L, AlertStatus.OPEN))
                .thenReturn(Optional.of(existing));

        alertService.handleSuccess(target(3));

        verify(alertEventRepository).save(existing);
        assertThat(existing.getStatus()).isEqualTo(AlertStatus.RESOLVED);
        assertThat(existing.getResolvedAt()).isNotNull();
    }

    @Test
    @DisplayName("没有 OPEN 告警时成功 → 不做任何写入")
    void shouldDoNothingWhenNoOpenAlert() {
        when(alertEventRepository.findByTargetIdAndStatus(eq(1L), eq(AlertStatus.OPEN)))
                .thenReturn(Optional.empty());

        alertService.handleSuccess(target(3));

        verify(alertEventRepository, never()).save(any());
    }
}
