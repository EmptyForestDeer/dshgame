package com.example.monitor.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * monitor.* 配置项（对应设计文档 8.1）。
 */
@ConfigurationProperties(prefix = "monitor")
public class MonitorProperties {

    private Scheduler scheduler = new Scheduler();
    private Check check = new Check();
    private Security security = new Security();
    private Retention retention = new Retention();

    public Scheduler getScheduler() {
        return scheduler;
    }

    public void setScheduler(Scheduler scheduler) {
        this.scheduler = scheduler;
    }

    public Check getCheck() {
        return check;
    }

    public void setCheck(Check check) {
        this.check = check;
    }

    public Security getSecurity() {
        return security;
    }

    public void setSecurity(Security security) {
        this.security = security;
    }

    public Retention getRetention() {
        return retention;
    }

    public void setRetention(Retention retention) {
        this.retention = retention;
    }

    public static class Scheduler {
        /** 扫描周期，毫秒 */
        private long scanIntervalMs = 10_000;
        /** 单轮最多占位的目标数 */
        private int batchSize = 50;

        public long getScanIntervalMs() {
            return scanIntervalMs;
        }

        public void setScanIntervalMs(long scanIntervalMs) {
            this.scanIntervalMs = scanIntervalMs;
        }

        public int getBatchSize() {
            return batchSize;
        }

        public void setBatchSize(int batchSize) {
            this.batchSize = batchSize;
        }
    }

    public static class Check {
        /** 连接超时上限，实际取 min(该值, timeoutMs) */
        private int connectTimeoutMs = 3_000;
        /** 新建目标未指定 timeoutMs 时的默认值 */
        private int defaultTimeoutMs = 5_000;
        /** 是否跟随重定向 */
        private boolean followRedirects = true;
        /** error_message 落库的最大长度 */
        private int maxErrorMessageLength = 500;

        public int getConnectTimeoutMs() {
            return connectTimeoutMs;
        }

        public void setConnectTimeoutMs(int connectTimeoutMs) {
            this.connectTimeoutMs = connectTimeoutMs;
        }

        public int getDefaultTimeoutMs() {
            return defaultTimeoutMs;
        }

        public void setDefaultTimeoutMs(int defaultTimeoutMs) {
            this.defaultTimeoutMs = defaultTimeoutMs;
        }

        public boolean isFollowRedirects() {
            return followRedirects;
        }

        public void setFollowRedirects(boolean followRedirects) {
            this.followRedirects = followRedirects;
        }

        public int getMaxErrorMessageLength() {
            return maxErrorMessageLength;
        }

        public void setMaxErrorMessageLength(int maxErrorMessageLength) {
            this.maxErrorMessageLength = maxErrorMessageLength;
        }
    }

    public static class Security {
        /** 是否允许监控内网地址（默认禁止，用于规避 SSRF） */
        private boolean allowPrivateAddress = false;

        public boolean isAllowPrivateAddress() {
            return allowPrivateAddress;
        }

        public void setAllowPrivateAddress(boolean allowPrivateAddress) {
            this.allowPrivateAddress = allowPrivateAddress;
        }
    }

    public static class Retention {
        /** 检查结果保留天数（第二周清理任务使用） */
        private int days = 30;

        public int getDays() {
            return days;
        }

        public void setDays(int days) {
            this.days = days;
        }
    }
}
