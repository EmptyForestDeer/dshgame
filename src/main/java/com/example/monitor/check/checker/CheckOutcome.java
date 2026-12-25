package com.example.monitor.check.checker;

import com.example.monitor.check.entity.ErrorType;

/**
 * 单次检查的结果对象。Checker 层只负责产出它，不做落库、不做告警判断。
 *
 * @param success     是否达成期望
 * @param statusCode  HTTP 状态码；连接/超时类失败为 null
 * @param latencyMs   总耗时（毫秒）
 * @param errorType   失败分类；成功时为 null
 * @param errorMessage 失败原因摘要；成功时为 null
 */
public record CheckOutcome(
        boolean success,
        Integer statusCode,
        int latencyMs,
        ErrorType errorType,
        String errorMessage
) {

    public static CheckOutcome success(int statusCode, int latencyMs) {
        return new CheckOutcome(true, statusCode, latencyMs, null, null);
    }

    public static CheckOutcome httpError(int statusCode, int latencyMs) {
        return new CheckOutcome(false, statusCode, latencyMs, ErrorType.HTTP_ERROR,
                "期望状态码不匹配，实际返回 " + statusCode);
    }

    public static CheckOutcome timeout(int latencyMs, String message) {
        return new CheckOutcome(false, null, latencyMs, ErrorType.TIMEOUT, message);
    }

    public static CheckOutcome connectionError(int latencyMs, String message) {
        return new CheckOutcome(false, null, latencyMs, ErrorType.CONNECTION, message);
    }

    public static CheckOutcome unknown(int latencyMs, String message) {
        return new CheckOutcome(false, null, latencyMs, ErrorType.UNKNOWN, message);
    }
}
