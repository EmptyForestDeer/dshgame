# API 健康监控服务 —— 系统设计文档

- **版本**：v1.0（第一周 MVP）
- **技术栈**：Java 17 + Spring Boot 3 + PostgreSQL + Flyway
- **定位**：单实例、单用户、可演示、可测试、可部署

---

## 1. 背景与目标

### 1.1 背景

需要一个轻量服务，定时对指定 URL 发起 HTTP 请求，记录可用性、响应耗时和失败原因，并能在连续失败时触发告警。项目同时作为入职半年的工程练习载体，重点练习分层设计、数据库迁移、定时任务、HTTP 客户端、异常处理、测试和部署。

### 1.2 目标

- 支持监控目标的增删改查
- 按目标配置的间隔自动检查
- 记录每次检查结果，提供成功率、平均延迟统计
- 支持手动触发检查
- 连续失败达到阈值后产生告警事件（第二周实现通知）
- 单机部署，`docker compose up` 可启动

### 1.3 非目标（本期不做）

- 多用户与权限体系
- 分布式调度与多实例高可用
- 复杂告警规则引擎
- 前端可视化（第二周用 Thymeleaf + Chart.js 补）
- 历史数据长期存储与冷热分离

---

## 2. 需求范围

### 2.1 功能需求

| 编号 | 功能 | 优先级 |
| --- | --- | --- |
| F1 | 监控目标 CRUD | P0 |
| F2 | 按间隔自动检查 | P0 |
| F3 | 检查结果记录与查询 | P0 |
| F4 | 手动触发检查 | P1 |
| F5 | 成功率、平均延迟统计 | P1 |
| F6 | 连续失败计数与告警事件 | P1 |
| F7 | 告警通知（Webhook） | P2，第二周 |
| F8 | 历史数据清理 | P2，第二周 |

### 2.2 非功能需求

| 维度 | 要求 |
| --- | --- |
| 性能 | 支持 100 个目标，最小间隔 10s，单轮扫描不阻塞 |
| 可用性 | 单实例，重启后自动恢复调度 |
| 数据一致性 | 同一目标同一时刻不允许并发检查 |
| 可观测性 | 结构化日志、Actuator 健康检查、关键指标日志 |
| 可测试性 | 核心检查逻辑可脱离真实网络单测 |
| 安全 | URL 仅允许 http/https；禁止内网地址（可配置开关） |

---

## 3. 总体架构

### 3.1 逻辑分层

```
┌─────────────────────────────────────────┐
│  Controller 层（REST API / 参数校验）      │
├─────────────────────────────────────────┤
│  Service 层（业务编排、事务边界）           │
├─────────────────────────────────────────┤
│  Scheduler 层（定时扫描、任务分发）         │
├─────────────────────────────────────────┤
│  Checker 层（HTTP 执行、结果分类）          │
├─────────────────────────────────────────┤
│  Repository 层（JPA/MyBatis）             │
├─────────────────────────────────────────┤
│  PostgreSQL                              │
└─────────────────────────────────────────┘
```

### 3.2 运行视图

```
                 ┌──────────────┐
   HTTP Client → │  Spring Boot │
                 │  ┌────────┐  │
                 │  │Scheduler│──┼──→ 目标 URL（外部）
                 │  └────────┘  │
                 │  ┌────────┐  │
                 │  │ThreadPool│ │
                 │  └────────┘  │
                 └──────┬───────┘
                        │
                   ┌────▼────┐
                   │PostgreSQL│
                   └─────────┘
```

### 3.3 关键设计取舍

| 决策点 | 方案 | 理由 |
| --- | --- | --- |
| 调度方式 | 单 `@Scheduled` 扫描 DB，而非每目标一个定时任务 | 避免线程爆炸，目标动态增删无需重建任务 |
| 检查执行 | 有界线程池异步执行 | 慢请求不阻塞扫描轮次 |
| 并发控制 | DB 占位更新（`FOR UPDATE SKIP LOCKED`） | 简单可靠，天然支持后续多实例 |
| HTTP 客户端 | Spring `RestClient` | 与 Spring Boot 3 原生集成，超时配置简单 |
| 事务边界 | HTTP 调用在事务外 | 避免长事务占用连接 |
| 表结构管理 | Flyway | 版本化、可回滚、CI 可校验 |

---

## 4. 模块设计

### 4.1 包结构

```
com.example.monitor
├── MonitorApplication.java
├── common
│   ├── ApiResponse.java
│   ├── ErrorCode.java
│   ├── BizException.java
│   └── GlobalExceptionHandler.java
├── target
│   ├── controller/TargetController.java
│   ├── service/TargetService.java
│   ├── repository/TargetRepository.java
│   ├── entity/MonitorTarget.java
│   └── dto/...
├── check
│   ├── scheduler/CheckScheduler.java
│   ├── service/CheckService.java
│   ├── checker/HttpChecker.java
│   ├── repository/CheckResultRepository.java
│   └── entity/CheckResult.java
├── alert
│   ├── service/AlertService.java
│   └── entity/AlertEvent.java
└── config
    ├── ThreadPoolConfig.java
    ├── RestClientConfig.java
    └── MonitorProperties.java
```

### 4.2 模块职责

| 模块 | 职责 | 不做什么 |
| --- | --- | --- |
| target | 目标 CRUD、参数校验、URL 合法性 | 不执行检查 |
| check | 调度扫描、HTTP 执行、结果落库、失败计数 | 不决定告警是否发送 |
| alert | 根据失败计数生成/关闭告警事件 | 不关心 HTTP 细节 |
| common | 统一响应、错误码、异常处理 | 不含业务逻辑 |

---

## 5. 数据库设计

### 5.1 ER 关系

```
monitor_target 1 ──── N check_result
monitor_target 1 ──── N alert_event
```

### 5.2 表结构

**monitor_target**

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGSERIAL | PK | |
| name | VARCHAR(100) | NOT NULL | |
| url | VARCHAR(2048) | NOT NULL | |
| http_method | VARCHAR(10) | NOT NULL DEFAULT 'GET' | |
| interval_seconds | INT | NOT NULL, CHECK >= 10 | |
| timeout_ms | INT | NOT NULL, CHECK 1000~30000 | |
| expected_status | INT | NOT NULL DEFAULT 200 | |
| enabled | BOOLEAN | NOT NULL DEFAULT true | |
| failure_threshold | INT | NOT NULL DEFAULT 3 | |
| consecutive_failures | INT | NOT NULL DEFAULT 0 | |
| last_checked_at | TIMESTAMPTZ | NULL | 占位时间 |
| created_at | TIMESTAMPTZ | NOT NULL | |
| updated_at | TIMESTAMPTZ | NOT NULL | |

**check_result**

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGSERIAL | PK | |
| target_id | BIGINT | NOT NULL, FK | |
| checked_at | TIMESTAMPTZ | NOT NULL | |
| success | BOOLEAN | NOT NULL | |
| status_code | INT | NULL | 超时为 NULL |
| latency_ms | INT | NOT NULL | |
| error_type | VARCHAR(30) | NULL | TIMEOUT / CONNECTION / HTTP_ERROR / UNKNOWN |
| error_message | TEXT | NULL | 截断至 500 字符 |

**alert_event**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | BIGSERIAL | PK |
| target_id | BIGINT | FK |
| triggered_at | TIMESTAMPTZ | 触发时间 |
| resolved_at | TIMESTAMPTZ | 恢复时间，NULL 表示未恢复 |
| failure_count | INT | 触发时连续失败数 |
| message | TEXT | 摘要 |
| status | VARCHAR(20) | OPEN / RESOLVED |

### 5.3 索引

```sql
-- 调度扫描：按启用 + 上次检查时间过滤
CREATE INDEX idx_target_due
ON monitor_target (enabled, last_checked_at)
WHERE enabled = true;

-- 详情查询：按目标 + 时间倒序
CREATE INDEX idx_result_target_time
ON check_result (target_id, checked_at DESC);
```

### 5.4 迁移脚本

```
src/main/resources/db/migration
├── V1__create_monitor_target.sql
├── V2__create_check_result.sql
└── V3__create_alert_event.sql
```

---

## 6. 接口设计

### 6.1 统一约定

- 前缀：`/api/v1`
- 请求/响应：JSON
- 时间：ISO-8601，带时区
- 统一响应体：

```json
{
  "code": 0,
  "message": "ok",
  "data": {},
  "timestamp": "2025-01-01T10:00:00Z"
}
```

### 6.2 错误码

| code | HTTP | 含义 |
| --- | --- | --- |
| 0 | 200 | 成功 |
| 40001 | 400 | 参数校验失败 |
| 40002 | 400 | URL 不合法或被禁止 |
| 40401 | 404 | 资源不存在 |
| 40901 | 409 | 目标正在检查中，重复触发 |
| 50000 | 500 | 内部错误 |

### 6.3 接口列表

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/targets` | 创建目标 |
| GET | `/targets?page=0&size=20` | 分页列表（含最近状态、24h 统计） |
| GET | `/targets/{id}` | 目标详情 |
| PUT | `/targets/{id}` | 更新目标 |
| DELETE | `/targets/{id}` | 删除目标（级联删结果） |
| POST | `/targets/{id}/check` | 手动触发一次检查 |
| GET | `/targets/{id}/results?limit=50` | 最近检查记录 |
| GET | `/targets/{id}/stats?window=24h` | 成功率、平均延迟、P95 |

### 6.4 关键请求示例

**创建目标**

```http
POST /api/v1/targets
{
  "name": "官网首页",
  "url": "https://example.com",
  "httpMethod": "GET",
  "intervalSeconds": 60,
  "timeoutMs": 5000,
  "expectedStatus": 200,
  "failureThreshold": 3
}
```

**列表响应（含统计）**

```json
{
  "code": 0,
  "data": {
    "items": [{
      "id": 1,
      "name": "官网首页",
      "url": "https://example.com",
      "enabled": true,
      "lastStatus": "UP",
      "lastCheckedAt": "2025-01-01T10:00:00Z",
      "successRate24h": 0.998,
      "avgLatencyMs": 120
    }],
    "total": 1
  }
}
```

### 6.5 校验规则

| 字段 | 规则 |
| --- | --- |
| name | 非空，≤100 |
| url | 非空，http/https，禁止 localhost、127.0.0.1、10.、192.168.、169.254.（可配置开关） |
| intervalSeconds | ≥10 |
| timeoutMs | 1000~30000 |
| failureThreshold | 1~10 |

---

## 7. 核心流程设计

### 7.1 自动检查流程

```
每 10s 触发 Scheduler
  → 查询到期目标（最多 N=50 条）
  → 逐条执行占位更新（短事务）
      UPDATE monitor_target
      SET last_checked_at = now()
      WHERE id IN (...)
        AND (last_checked_at IS NULL
             OR last_checked_at + interval_seconds * interval '1 second' <= now())
      RETURNING id;
  → 占位成功的目标提交到线程池
  → 线程池执行 HTTP 检查
  → 写 check_result + 更新 consecutive_failures（短事务）
  → 判断是否生成/关闭告警事件
```

**调度 SQL（PostgreSQL）**

```sql
SELECT id
FROM monitor_target
WHERE enabled = true
  AND (last_checked_at IS NULL
       OR last_checked_at + interval_seconds * interval '1 second' <= now())
ORDER BY last_checked_at NULLS FIRST
LIMIT 50
FOR UPDATE SKIP LOCKED;
```

`SKIP LOCKED` 保证多实例或重叠轮次时不会重复取同一条。

### 7.2 线程池设计

| 参数 | 值 | 理由 |
| --- | --- | --- |
| corePoolSize | 5 | 常规并发 |
| maxPoolSize | 10 | 峰值保护 |
| queueCapacity | 200 | 有界队列防 OOM |
| 拒绝策略 | CallerRunsPolicy | 背压，不丢任务 |
| 线程名 | check-worker- | 日志可读 |

### 7.3 单目标并发控制

- **占位机制**：调度先更新 `last_checked_at`，同一目标在间隔内不会被再次选中。
- **手动触发**：检查 `last_checked_at` 是否在 `timeoutMs + 5s` 内，若是则返回 40901，避免与自动检查并发。
- **不引入内存锁**，避免多实例失效。

### 7.4 HTTP 检查与结果分类

```
执行 GET
├─ 连接/读取超时        → TIMEOUT, success=false
├─ 连接拒绝/DNS 失败     → CONNECTION, success=false
├─ 返回码 != expected   → HTTP_ERROR, success=false, 记录 statusCode
├─ 返回码 == expected   → success=true
└─ 其他异常             → UNKNOWN, success=false
```

- 超时：`connectTimeout = min(3000, timeoutMs)`，`readTimeout = timeoutMs`
- 不跟随重定向可配置，默认跟随
- 响应体不落库，避免存储膨胀

### 7.5 失败计数与告警状态机

```
success=true:
  consecutive_failures = 0
  若存在 OPEN 告警 → 置 RESOLVED，resolved_at=now

success=false:
  consecutive_failures += 1
  若 consecutive_failures >= failure_threshold 且无 OPEN 告警
    → 创建 alert_event(OPEN)
```

以上更新在同一个短事务内完成，使用行级更新保证原子性。

### 7.6 手动触发流程

```
POST /targets/{id}/check
  → 校验目标存在且启用
  → 检查是否近期已检查（防重复）
  → 同步执行一次 HTTP 检查（不走线程池，直接返回结果）
  → 写结果、更新计数
  → 返回本次检查结果
```

### 7.7 历史数据清理（第二周）

- 每天凌晨 3 点执行
- 删除 `checked_at < now() - 30 days` 的 check_result
- 分批删除，每批 1000 条，避免长事务

---

## 8. 关键技术设计

### 8.1 配置项

```yaml
monitor:
  scheduler:
    scan-interval-ms: 10000
    batch-size: 50
  check:
    connect-timeout-ms: 3000
    default-timeout-ms: 5000
    max-body-log-bytes: 0
  security:
    allow-private-address: false
  retention:
    days: 30
```

### 8.2 事务边界

| 操作 | 事务 |
| --- | --- |
| 调度占位 | 短事务，只更新 `last_checked_at` |
| HTTP 调用 | 无事务 |
| 写结果 + 更新计数 + 告警 | 短事务 |
| 手动触发 | HTTP 调用在事务外，结果写入短事务 |

### 8.3 异常处理策略

| 层 | 处理方式 |
| --- | --- |
| Controller | 参数校验由 `@Valid` 处理，统一异常处理器转错误码 |
| Service | 业务异常抛 `BizException(ErrorCode)` |
| Checker | 捕获所有异常，转换为结果对象，不向上抛 |
| Scheduler | 单个目标失败只记日志，不中断整轮扫描 |
| 全局 | `@RestControllerAdvice` 兜底 500，日志带 traceId |

### 8.4 日志规范

- 格式：JSON 或 key=value，含 traceId、targetId、url、latencyMs、errorType
- 关键日志点：
  - 调度开始/结束：本次扫描数、提交数
  - 单次检查完成：targetId、成功与否、耗时
  - 告警触发/恢复：targetId、failureCount
- 禁止打印完整响应体和敏感 query 参数

### 8.5 可观测性

- `/actuator/health`：DB 连通性
- `/actuator/metrics`：自定义指标 `monitor.check.total`、`monitor.check.failure`
- 线程池指标：活跃线程数、队列长度

---

## 9. 测试策略

| 层级 | 范围 | 工具 |
| --- | --- | --- |
| 单元测试 | HTTP 结果分类、失败计数、告警状态机 | JUnit 5 + Mockito |
| 集成测试 | Repository 查询、Flyway 迁移 | `@DataJpaTest` + Testcontainers |
| Web 测试 | Controller 参数校验、错误码 | `@WebMvcTest` + MockMvc |
| HTTP 模拟 | 超时、非期望状态码 | MockWebServer / WireMock |
| 端到端（可选） | 启动后真实调用本地 mock server | `@SpringBootTest` |

**核心测试用例：**

1. 返回 200 且期望 200 → success
2. 返回 500 且期望 200 → HTTP_ERROR
3. 读取超时 → TIMEOUT
4. 连续失败达到阈值 → 生成 OPEN 告警
5. 恢复成功 → 告警 RESOLVED、计数归零
6. 非法 URL、间隔 <10 → 400
7. 手动触发时目标正在检查 → 409

---

## 10. 部署与运维

### 10.1 部署形态

```
docker-compose.yml
├── app（Spring Boot，端口 8080）
└── postgres（端口 5432，volume 持久化）
```

### 10.2 启动流程

1. 拉起 PostgreSQL
2. 应用启动时 Flyway 自动迁移
3. Scheduler 启动，首轮扫描 `last_checked_at IS NULL` 的目标
4. Actuator 健康检查通过

### 10.3 运维要点

- 日志挂载到宿主机
- 数据库每日备份（`pg_dump`）
- 目标数量增长到千级时，调整 `batch-size` 和线程池
- 单实例部署，重启期间检查暂停，属预期行为

---

## 11. 风险与限制

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 慢目标拖慢线程池 | 其他目标延迟 | 有界队列 + 超时 + 监控队列长度 |
| 单实例宕机 | 检查中断 | 本期接受；后续加多实例 + SKIP LOCKED |
| 内网 SSRF | 安全风险 | URL 黑名单 + 可配置开关 |
| 数据膨胀 | 查询变慢 | 30 天保留 + 索引 + 分批清理 |
| 时钟漂移 | 调度偏差 | 以 DB `now()` 为准，不用应用时钟 |

---

## 12. 迭代规划

| 阶段 | 内容 |
| --- | --- |
| 第一周 | 目标 CRUD、调度、检查、结果查询、统计、测试、Docker |
| 第二周 | 告警事件、Webhook 通知、数据清理、Thymeleaf 列表页、CI |
| 后续 | 多实例、指标面板、分组与标签、SLA 报表 |

---

## 13. 附录：核心代码骨架

**调度占位（Repository）**

```java
@Modifying
@Query(value = """
    UPDATE monitor_target
    SET last_checked_at = now()
    WHERE id IN (
      SELECT id FROM monitor_target
      WHERE enabled = true
        AND (last_checked_at IS NULL
             OR last_checked_at + interval_seconds * interval '1 second' <= now())
      ORDER BY last_checked_at NULLS FIRST
      LIMIT :batchSize
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id
    """, nativeQuery = true)
List<Long> claimDueTargets(@Param("batchSize") int batchSize);
```

**检查结果分类**

```java
public CheckOutcome check(MonitorTarget target) {
    long start = System.nanoTime();
    try {
        var response = restClient.get()
            .uri(target.getUrl())
            .retrieve()
            .toEntity(String.class);
        int latency = (int) ((System.nanoTime() - start) / 1_000_000);
        boolean ok = response.getStatusCode().value() == target.getExpectedStatus();
        return ok
            ? CheckOutcome.success(response.getStatusCode().value(), latency)
            : CheckOutcome.httpError(response.getStatusCode().value(), latency);
    } catch (ResourceAccessException e) {
        int latency = (int) ((System.nanoTime() - start) / 1_000_000);
        return isTimeout(e) ? CheckOutcome.timeout(latency) : CheckOutcome.connectionError(latency);
    } catch (Exception e) {
        return CheckOutcome.unknown((int) ((System.nanoTime() - start) / 1_000_000), e);
    }
}
```

**失败计数更新（原子）**

```sql
UPDATE monitor_target
SET consecutive_failures = CASE WHEN :success THEN 0 ELSE consecutive_failures + 1 END,
    updated_at = now()
WHERE id = :targetId
RETURNING consecutive_failures;
```

---

## 附录 A：第一周落地范围

本文档描述的是完整设计。第一周 MVP 实际交付的是 **7.1 ~ 7.6 全部流程**，加上目标 CRUD、结果查询、统计、测试与 Docker 部署。明确留到第二周的是：

- F7 告警通知（Webhook）
- F8 历史数据清理（7.7）
- `@DataJpaTest` + Testcontainers 的 Repository 集成测试
- Thymeleaf 页面

Issue 拆分见 `docs/issues/week1.md`。

---

## 附录 B：实现备注（与本文档的差异）

实现过程中有若干与原文不同的处理，均已在代码注释中标注。记录在此，避免文档与代码漂移。

### B.1 环境差异

| 项 | 文档假设 | 实际环境 |
| --- | --- | --- |
| JDK | Java 17 | 本机 Java 19，以 `release 17` 编译，产物仍是 17 字节码 |
| Docker | `docker compose up` 可验证 | 本机未安装 Docker，`Dockerfile` 与 `docker-compose.yml` 已写好但**未在本机实际运行验证** |
| 数据库 | PostgreSQL | 同上，本机无 PostgreSQL 实例；启动期 `ddl-auto=validate` 尚未在真实库上跑过 |

### B.2 按目标配置超时的实现

文档 7.4 要求 `connectTimeout = min(3000, timeoutMs)`、`readTimeout = timeoutMs`，这两个值随目标变化。而 `RestClient` 的超时属于**请求工厂**级别，无法在单次请求上设置。

实现：`HttpChecker` 按 `timeoutMs` 缓存 `RestClient` 实例（`ConcurrentHashMap`），相同超时的目标复用同一份，超时不同的目标各自持有。`JdkClientHttpRequestFactory` 的 read timeout 承载 `timeoutMs`，`HttpClient.connectTimeout` 承载 `min(3000, timeoutMs)`。

### B.3 4xx/5xx 不抛异常

`RestClient.retrieve()` 默认把 4xx/5xx 转成 `RestClientResponseException`，会丢失状态码分类。实现上用 `onStatus(status -> true, ...)` 抑制默认行为，再按 `expectedStatus` 自行判断，并改用 `toBodilessEntity()` 不读响应体（原文用 `toEntity(String.class)`，只为拿状态码却把 body 拉回内存）。

### B.4 调度占位用 CTE 而非子查询

原文附录的 `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED) RETURNING id` 在 JPA 里不可行：`@Modifying` 按影响行数处理，无法回读 `RETURNING` 结果集。

实现改为等价的 CTE 写法，并通过 `JdbcTemplate` 执行：

```sql
WITH due AS (
    SELECT id FROM monitor_target
    WHERE enabled = true
      AND (last_checked_at IS NULL
           OR last_checked_at + (interval_seconds * interval '1 second') <= now())
    ORDER BY last_checked_at NULLS FIRST
    LIMIT ?
    FOR UPDATE SKIP LOCKED
)
UPDATE monitor_target t
SET last_checked_at = now()
FROM due
WHERE t.id = due.id
RETURNING t.id
```

### B.5 失败计数用行锁而非原子 UPDATE

原文附录的 `CASE WHEN ... RETURNING consecutive_failures` 同样存在 RETURNING 回读问题。

实现改为在短事务内 `SELECT ... FOR UPDATE`（`TargetRepository.findByIdForUpdate`）锁定目标行，再改实体字段、由 dirty checking 写回。语义等价：两者都在同一事务内保证「计数递增」与「告警判定」的原子性。副作用是少一次往返，且不需要手写 SQL。

### B.6 手动触发防并发：条件 UPDATE 抢占

文档 7.3 的做法是「读 `last_checked_at`，判断是否在窗口内」，这在读与写之间存在 TOCTOU 窗口。

实现改为一条条件 UPDATE 原子抢占：

```sql
UPDATE monitor_target
SET last_checked_at = now()
WHERE id = ?
  AND enabled = true
  AND (last_checked_at IS NULL
       OR last_checked_at <= now() - (? * interval '1 millisecond'))
```

影响行数为 0 即视为「正在检查」，返回 40901。同样不依赖进程内锁，多实例下成立。

### B.7 告警唯一性下沉到数据库

文档只说「无 OPEN 告警才创建」。并发下两个检查可能同时通过判断。

实现增加了部分唯一索引兜底，把不变量交给数据库：

```sql
CREATE UNIQUE INDEX uq_alert_open_per_target
ON alert_event (target_id) WHERE status = 'OPEN';
```

### B.8 URL 内网判定范围扩大

文档 6.5 列出 `localhost、127.0.0.1、10.、192.168.、169.254.`。实现补齐了同属私网/保留段的：

- `172.16.0.0/12`（172.16 ~ 172.31）
- `100.64.0.0/10`（运营商级 NAT）
- IPv6 回环 `::1`、链路本地 `fe80::/10`、唯一本地地址 `fc00::/7`
- `*.localhost`

**仍不覆盖**：域名解析到内网（DNS rebinding）。静态字面量检查无法防御，需要在出站链路上做网络策略，本期不做，已在「风险与限制」中保留。

### B.9 新增的错误码映射

文档错误码表没有覆盖「对已禁用目标触发手动检查」。实现返回 `40001`（参数校验失败）并给出明确 message，不新增业务码，避免客户端需要适配新码。

### B.10 时间戳来源

- **调度判定**全部用数据库 `now()`（原文要求，避免应用时钟漂移）
- `check_result.checked_at` 用应用时钟 `Instant.now()`。原因是它由 JPA 写入，取数据库时间需要额外一次查询。误差在毫秒级，且该字段只用于展示与统计，不参与调度判定。

### B.11 Schema 校验

`spring.jpa.hibernate.ddl-auto=validate`：启动时校验实体映射与真实表结构。若在真实 PostgreSQL 上因 `timestamptz` 类型名比对失败而启动报错，可临时改为 `none`（表结构仍由 Flyway 保证正确），并把校验挪到测试阶段。该项**未在真实库上验证**，因为本机没有 Docker/PostgreSQL。

### B.12 本地 Maven 仓库位置

`.mvn/maven.config` 把本地仓库指到 `E:/DeepSeek/cache/maven`（本机磁盘约定：缓存不进 C 盘）。换机器时可改为相对路径 `.mvn/repository`，或直接用默认的 `~/.m2`。
