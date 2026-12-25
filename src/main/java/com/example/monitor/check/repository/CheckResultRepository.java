package com.example.monitor.check.repository;

import com.example.monitor.check.entity.CheckResult;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CheckResultRepository extends JpaRepository<CheckResult, Long> {

    List<CheckResult> findByTargetIdOrderByCheckedAtDesc(Long targetId, Pageable pageable);
}
