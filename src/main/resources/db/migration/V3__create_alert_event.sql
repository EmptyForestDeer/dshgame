-- V3: 告警事件
CREATE TABLE alert_event (
    id            BIGSERIAL    PRIMARY KEY,
    target_id     BIGINT       NOT NULL,
    triggered_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    resolved_at   TIMESTAMPTZ  NULL,
    failure_count INT          NOT NULL,
    message       TEXT         NULL,
    status        VARCHAR(20)  NOT NULL DEFAULT 'OPEN',
    CONSTRAINT fk_alert_target FOREIGN KEY (target_id)
        REFERENCES monitor_target (id) ON DELETE CASCADE,
    CONSTRAINT ck_alert_status CHECK (status IN ('OPEN', 'RESOLVED'))
);

CREATE INDEX idx_alert_target_time ON alert_event (target_id, triggered_at DESC);

-- 同一目标最多一条未恢复告警：把 7.5 的状态机不变量下沉到数据库
CREATE UNIQUE INDEX uq_alert_open_per_target ON alert_event (target_id) WHERE status = 'OPEN';
