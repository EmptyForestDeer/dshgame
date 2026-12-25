package com.example.monitor.check.entity;

/**
 * 检查失败分类（对应设计文档 7.4）。
 */
public enum ErrorType {
    /** 连接或读取超时 */
    TIMEOUT,
    /** 连接被拒绝、DNS 失败、TLS 握手失败等 */
    CONNECTION,
    /** 返回码与期望不一致 */
    HTTP_ERROR,
    /** 其他未分类异常 */
    UNKNOWN
}
