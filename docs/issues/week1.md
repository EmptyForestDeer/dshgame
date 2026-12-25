# 第一周 Issue 拆分

依据 `docs/design.md` 第 7 节流程与第 12 节迭代规划拆分。每个 Issue 独立可验收，按依赖顺序推进。

## 依赖关系

```
I1 基础设施
 ├─→ I2 目标 CRUD
 │    └─→ I3 调度与占位 ──→ I4 HTTP 检查与结果落库 ──→ I6 失败计数与告警
 │                                                      └─→ I7 统计
 │         └─→ I5 手动触发
 └─→ I8 测试补齐 ──→ I9 部署与文档
```

---

## I1 · 项目骨架、迁移脚本与统一响应

**目标**：项目能编译、能启动（连上 PG）、有统一的出入参约定。

**范围**
- Maven 骨架：Java 17 + Spring Boot 3 + JPA + Flyway + Actuator
- `V1__create_monitor_target.sql` / `V2__create_check_result.sql` / `V3__create_alert_event.sql`
- `common`：`ApiResponse`、`ErrorCode`、`BizException`、`GlobalExceptionHandler`、`RequestIdFilter`
- `config`：`MonitorProperties`、`ThreadPoolConfig`、`RestClientConfig`
- `application.yml`

**验收**
- [ ] `mvn compile` 通过
- [ ] Flyway 在空库上执行三条迁移成功，`\d monitor_target` 与文档 5.2 一致
- [ ] 任意接口异常返回统一响应体，`code` 与 HTTP 状态对应文档 6.2
- [ ] `GET /actuator/health` 返回 `{"status":"UP"}`

**依赖**：无

---

## I2 · 监控目标 CRUD 与 URL 校验（F1）

**目标**：目标的增删改查可用，非法 URL 与非法参数被挡住。

**范围**
- `MonitorTarget` 实体 + `TargetRepository`
- `CreateTargetRequest` / `UpdateTargetRequest` / `TargetResponse`
- `UrlValidator`：仅 http/https；默认拒绝内网段；`allow-private-address` 开关
- `TargetService` + `TargetController`（`POST/GET/PUT/DELETE /api/v1/targets`）
- 分页列表（暂不含 24h 统计，I7 再补）

**验收**
- [ ] 创建 / 查询 / 更新 / 删除均返回 `code=0`
- [ ] `intervalSeconds < 10`、`timeoutMs` 越界、`failureThreshold` 越界 → `40001`
- [ ] `http://10.0.0.1`、`localhost`、`ftp://...` → `40002`
- [ ] 删除目标后 `check_result`、`alert_event` 被级联清理
- [ ] 不存在的 id → `40401`

**依赖**：I1

---

## I3 · 调度扫描与 DB 占位（7.1 / 7.3）

**目标**：每到期的目标被自动选中且不会被重复选中。

**范围**
- `TargetClaimRepository`：CTE + `FOR UPDATE SKIP LOCKED` + `RETURNING`
- `CheckScheduler`：`@Scheduled(fixedDelay)`，单轮限 `batch-size`
- `ThreadPoolConfig`：core 5 / max 10 / queue 200 / CallerRunsPolicy / `check-worker-`
- 手动触发的条件 UPDATE 抢占（供 I5 使用）

**验收**
- [ ] 新建目标在下一轮扫描中被占位，`last_checked_at` 被推进
- [ ] 未到间隔的目标不会被重复取走
- [ ] 两个并发扫描轮次不产生重复 id（`SKIP LOCKED` 生效）
- [ ] 线程池队列满时由调用线程兜底执行，不丢任务、不抛 `RejectedExecutionException`
- [ ] 扫描日志包含本轮 `claimed` 数与耗时

**依赖**：I2

---

## I4 · HTTP 检查与结果分类（7.4 / F3）

**目标**：单次检查能稳定产出「成功/失败 + 分类 + 耗时」，且不抛异常。

**范围**
- `CheckOutcome`、`ErrorType`
- `HttpChecker`：按 `timeoutMs` 缓存 `RestClient`；`onStatus` 抑制 4xx/5xx 抛错；`toBodilessEntity` 不读 body
- `CheckResult` 实体 + `CheckResultRepository`
- `CheckService.runScheduledCheck`：HTTP 在事务外，落库在短事务内
- `GET /targets/{id}/results?limit=50`

**验收**
- [ ] 期望 200 返回 200 → `success=true`
- [ ] 期望 200 返回 500 → `HTTP_ERROR` 且记录 `status_code=500`
- [ ] 超时 → `TIMEOUT`，`status_code=null`
- [ ] 连接拒绝 → `CONNECTION`
- [ ] 其他异常 → `UNKNOWN`
- [ ] 单目标检查抛异常不影响同轮其他目标
- [ ] `error_message` 最长 500 字符

**依赖**：I3

---

## I5 · 手动触发检查（7.6 / F4）

**目标**：可同步触发一次检查并拿到结果；并发触发被挡住。

**范围**
- `POST /targets/{id}/check`
- 抢占窗口 = `timeoutMs + 5s`，抢不到 → `40901`
- 目标不存在 → `40401`；已禁用 → `40001`

**验收**
- [ ] 正常触发返回本次检查结果
- [ ] 一次检查进行中再次触发 → `409`
- [ ] 检查走同步路径，不进入线程池
- [ ] 手动触发同样会更新 `consecutive_failures` 与告警状态

**依赖**：I3、I4

---

## I6 · 失败计数与告警事件（7.5 / F6）

**目标**：连续失败达到阈值产生告警，恢复后关闭。

**范围**
- `AlertEvent` / `AlertStatus` / `AlertEventRepository`
- `AlertService`：`handleSuccess` / `handleFailure`
- `CheckRecordService`：`SELECT ... FOR UPDATE` → 写结果 → 改计数 → 调告警，同一短事务
- 部分唯一索引保证单目标最多一条 OPEN

**验收**
- [ ] 连续失败数达到阈值 → 新建 `OPEN` 告警，`failure_count` 正确
- [ ] 未达阈值 → 不产生告警
- [ ] 已有 OPEN 时不重复创建
- [ ] 成功一次 → 计数归零，OPEN 告警置 `RESOLVED` 且 `resolved_at` 非空
- [ ] 同一目标不可能出现两条 OPEN（数据库约束拒绝）

**依赖**：I4

---

## I7 · 统计接口与列表内嵌统计（F5）

**目标**：能回答「这个目标最近 24h 成功率多少、平均多慢」。

**范围**
- `CheckStatsQueryRepository`：`count(*) FILTER`、`avg`、`percentile_cont(0.95)`
- `GET /targets/{id}/stats?window=24h`（支持 `30m/24h/7d`）
- 列表接口批量聚合（`IN (...)` + `GROUP BY`），避免 N+1

**验收**
- [ ] 无数据时 `total=0`、`successRate=0`、`avgLatencyMs=null`
- [ ] 有数据时成功率、平均延迟、P95 与手算一致
- [ ] `window` 非法 → `40001`
- [ ] 列表 20 条目标的统计只发 1 条额外 SQL

**依赖**：I4

---

## I8 · 测试补齐（第 9 节全部核心用例）

**目标**：核心逻辑脱离真实网络与数据库可测。

**范围**
- `HttpCheckerTest`（MockWebServer）：用例 1/2/3 + 连接拒绝 + 未知异常
- `AlertServiceTest`：用例 4/5 + 不重复告警
- `CheckRecordServiceTest`：计数递增/归零与告警联动
- `CheckServiceTest`：用例 7 + 目标不存在/已禁用
- `UrlValidatorTest`：用例 6 的 URL 部分 + 内网段
- `TargetControllerTest`（`@WebMvcTest`）：用例 6 的 400/40001
- （第二周）`@DataJpaTest` + Testcontainers 验证原生 SQL

**验收**
- [ ] `mvn test` 全绿
- [ ] 每个核心用例能对应到一个测试方法，命名可追溯
- [ ] 测试不依赖公网、不依赖本地 PG

**依赖**：I2 ~ I7

---

## I9 · 部署与文档

**目标**：新同学 clone 下来能跑起来。

**范围**
- `Dockerfile`（多阶段构建）
- `docker-compose.yml`（app + postgres + healthcheck + volume）
- `README.md`：启动方式、接口示例、配置说明、限制
- `docs/design.md`

**验收**
- [ ] `docker compose up --build` 后 `GET /actuator/health` 为 UP
- [ ] 重启后已存在目标继续被调度（`last_checked_at IS NULL` 的首轮扫描）
- [ ] README 里的 curl 示例可直接复制执行
- [ ] 日志落盘并可读

**依赖**：I1 ~ I8

---

## 第二周 backlog（不排期）

- F7 Webhook 通知：告警触发/恢复时 POST 到配置的地址，带重试与超时
- F8 历史数据清理：`@Scheduled(cron = "0 0 3 * * *")`，每批 1000 条
- `@DataJpaTest` + Testcontainers 覆盖原生 SQL
- Thymeleaf 列表页 + Chart.js 延迟曲线
- CI：`mvn verify` + Flyway 校验 + 镜像构建
