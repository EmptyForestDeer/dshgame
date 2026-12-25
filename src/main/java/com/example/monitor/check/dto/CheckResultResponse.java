package com.example.monitor.check.dto;

import com.example.monitor.check.entity.CheckResult;

import java.time.Instant;

/**
 * 单条检查结果响应。
 */
public record CheckResultResponse(
        Long id,
        Instant checkedAt,
        boolean success,
        Integer statusCode,
        int latencyMs,
        String errorType,
        String errorMessage
) {

    public static CheckResultResponse from(CheckResult result) {
        return new CheckResultResponse(
                result.getId(),
                result.getCheckedAt(),
                result.isSuccess(),
                result.getStatusCode(),
                result.getLatencyMs(),
                result.getErrorType() == null ? null : result.getErrorType().name(),
                result.getErrorMessage()
        );
    }
}
