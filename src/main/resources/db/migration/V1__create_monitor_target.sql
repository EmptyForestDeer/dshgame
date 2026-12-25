-- V1: 监控目标
CREATE TABLE monitor_target (
    id                   BIGSERIAL    PRIMARY KEY,
    name                 VARCHAR(100) NOT NULL,
    url                  VARCHAR(2048) NOT NULL,
    http_method          VARCHAR(10)  NOT NULL DEFAULT 'GET',
    interval_seconds     INT          NOT NULL,
    timeout_ms           INT          NOT NULL,
    expected_status      INT          NOT NULL DEFAULT 200,
    enabled              BOOLEAN      NOT NULL DEFAULT TRUE,
    failure_threshold    INT          NOT NULL DEFAULT 3,
    consecutive_failures INT          NOT NULL DEFAULT 0,
    last_checked_at      TIMESTAMPTZ  NULL,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_target_interval CHECK (interval_seconds >= 10),
    CONSTRAINT ck_target_timeout  CHECK (timeout_ms BETWEEN 1000 AND 30000),
    CONSTRAINT ck_target_threshold CHECK (failure_threshold BETWEEN 1 AND 10),
    CONSTRAINT ck_target_expected_status CHECK (expected_status BETWEEN 100 AND 599),
    CONSTRAINT ck_target_method CHECK (http_method IN ('GET', 'HEAD'))
);

-- 调度扫描：按启用 + 上次检查时间过滤（部分索引，只覆盖启用的目标）
CREATE INDEX idx_target_due ON monitor_target (enabled, last_checked_at) WHERE enabled = true;
