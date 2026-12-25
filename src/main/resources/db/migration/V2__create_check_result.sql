-- V2: 检查结果
CREATE TABLE check_result (
    id            BIGSERIAL   PRIMARY KEY,
    target_id     BIGINT      NOT NULL,
    checked_at    TIMESTAMPTZ NOT NULL,
    success       BOOLEAN     NOT NULL,
    status_code   INT         NULL,
    latency_ms    INT         NOT NULL,
    error_type    VARCHAR(30) NULL,
    error_message TEXT        NULL,
    CONSTRAINT fk_result_target FOREIGN KEY (target_id)
        REFERENCES monitor_target (id) ON DELETE CASCADE,
    CONSTRAINT ck_result_error_type
        CHECK (error_type IS NULL OR error_type IN ('TIMEOUT', 'CONNECTION', 'HTTP_ERROR', 'UNKNOWN'))
);

-- 详情查询：按目标 + 时间倒序
CREATE INDEX idx_result_target_time ON check_result (target_id, checked_at DESC);

-- 保留期清理：按时间扫描
CREATE INDEX idx_result_checked_at ON check_result (checked_at);
