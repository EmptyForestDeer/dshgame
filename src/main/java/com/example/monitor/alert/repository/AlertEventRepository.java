package com.example.monitor.alert.repository;

import com.example.monitor.alert.entity.AlertEvent;
import com.example.monitor.alert.entity.AlertStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface AlertEventRepository extends JpaRepository<AlertEvent, Long> {

    /**
     * 查询目标的未恢复告警。数据库有部分唯一索引保证最多一条。
     */
    Optional<AlertEvent> findByTargetIdAndStatus(Long targetId, AlertStatus status);

    long countByTargetIdAndStatus(Long targetId, AlertStatus status);
}
