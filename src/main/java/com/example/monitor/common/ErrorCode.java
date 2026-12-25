package com.example.monitor.common;

/**
 * 业务错误码。code 为对外暴露的业务码，httpStatus 为对应的 HTTP 状态。
 */
public enum ErrorCode {

    OK(0, 200, "ok"),
    VALIDATION_FAILED(40001, 400, "参数校验失败"),
    INVALID_URL(40002, 400, "URL 不合法或被禁止"),
    NOT_FOUND(40401, 404, "资源不存在"),
    CHECK_IN_PROGRESS(40901, 409, "目标正在检查中，重复触发"),
    INTERNAL_ERROR(50000, 500, "内部错误");

    private final int code;
    private final int httpStatus;
    private final String message;

    ErrorCode(int code, int httpStatus, String message) {
        this.code = code;
        this.httpStatus = httpStatus;
        this.message = message;
    }

    public int getCode() {
        return code;
    }

    public int getHttpStatus() {
        return httpStatus;
    }

    public String getMessage() {
        return message;
    }
}
