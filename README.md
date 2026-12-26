# API 健康监控服务（第一周 MVP）

> 另附一个小游戏：**[星野守卫 · 塔防](tower-defense/README.md)**。六张独立地图与无尽模式的零依赖浏览器塔防，用浏览器打开 [`tower-defense/index.html`](tower-defense/index.html) 进入关卡选择页即可游玩。

定时对一个或多个 URL 发起 HTTP 请求，记录可用性、响应耗时与失败原因，连续失败达到阈值时产生告警事件。

单实例、单用户、可演示、可测试、可部署。

- 系统设计：`docs/design.md`
- 第一周 Issue 拆分：`docs/issues/week1.md`

## 技术栈

Java 17 · Spring Boot 3.3 · Spring Data JPA · PostgreSQL 16 · Flyway · Actuator · JUnit 5 + Mockito + MockWebServer

## 快速开始

### 方式一：Docker Compose（推荐）

```bash
docker compose up --build
```

拉起 PostgreSQL(app) 后 Flyway 自动迁移，服务监听 `http://localhost:8080`。

```bash
curl -s http://localhost:8080/actuator/health
# {"status":"UP"}
```

> 注意：Docker 相关文件已就位，但**未在本机实际验证**（开发机未安装 Docker）。首次运行如有问题，优先看 `docker compose logs app`。

### 方式二：本地运行

需要本机已有 PostgreSQL：

```bash
docker run -d --name monitor-pg -p 5432:5432 \
  -e POSTGRES_DB=monitor -e POSTGRES_USER=monitor -e POSTGRES_PASSWORD=monitor \
  postgres:16-alpine

mvn spring-boot:run
```

连接串可用环境变量覆盖：`DB_URL`、`DB_USER`、`DB_PASSWORD`。

## 接口速查

统一响应体：`{"code":0,"message":"ok","data":{},"timestamp":"..."}`。`code=0` 为成功，其余见 `docs/design.md` 6.2。

```bash
# 创建目标
curl -X POST http://localhost:8080/api/v1/targets \
  -H 'Content-Type: application/json' \
  -d '{
        "name": "官网首页",
        "url": "https://example.com",
        "httpMethod": "GET",
        "intervalSeconds": 60,
        "timeoutMs": 5000,
        "expectedStatus": 200,
        "failureThreshold": 3
      }'

# 列表（含最近状态与 24h 统计）
curl -s 'http://localhost:8080/api/v1/targets?page=0&size=20'

# 详情 / 更新 / 删除
curl -s http://localhost:8080/api/v1/targets/1
curl -X PUT http://localhost:8080/api/v1/targets/1 \
  -H 'Content-Type: application/json' \
  -d '{"name":"官网首页","url":"https://example.com","intervalSeconds":30}'
curl -X DELETE http://localhost:8080/api/v1/targets/1

# 手动触发一次检查（同步返回本次结果）
curl -X POST http://localhost:8080/api/v1/targets/1/check

# 最近检查记录
curl -s 'http://localhost:8080/api/v1/targets/1/results?limit=50'

# 统计（窗口支持 30m / 24h / 7d）
curl -s 'http://localhost:8080/api/v1/targets/1/stats?window=24h'
```

错误码：

| code | HTTP | 含义 |
| --- | --- | --- |
| 0 | 200 | 成功 |
| 40001 | 400 | 参数校验失败 |
| 40002 | 400 | URL 不合法或被禁止 |
| 40401 | 404 | 资源不存在 |
| 40901 | 409 | 目标正在检查中，重复触发 |
| 50000 | 500 | 内部错误 |

## 运行时机制

- **调度**：每 10s 扫描一次，用一个 `@Scheduled` 线程从 DB 抢占到期目标（`FOR UPDATE SKIP LOCKED`），再丢进有界线程池（5~10 线程、队列 200、`CallerRunsPolicy`）。
- **占位**：`last_checked_at` 既是「上次检查时间」也是「调度占位」，推进后该目标在间隔内不会被重复选中。
- **手动触发**：用条件 UPDATE 原子抢占，抢不到返回 409，不依赖进程内锁。
- **事务边界**：HTTP 调用永远在事务外；只有「写结果 + 改计数 + 告警」在一短事务内。
- **告警**：连续失败达到阈值创建 `OPEN`；恢复成功置 `RESOLVED`。数据库部分唯一索引保证单目标最多一条 OPEN。

## 配置

```yaml
monitor:
  scheduler:
    scan-interval-ms: 10000   # 扫描周期
    initial-delay-ms: 5000    # 启动后首轮延迟
    batch-size: 50            # 单轮最多占位目标数
  check:
    connect-timeout-ms: 3000  # 实际取 min(该值, timeoutMs)
    default-timeout-ms: 5000
    follow-redirects: true
    max-error-message-length: 500
  security:
    allow-private-address: false  # 打开后允许监控内网地址
  retention:
    days: 30
```

## 目录结构

```
├── pom.xml
├── Dockerfile
├── docker-compose.yml
├── docs/
│   ├── design.md            # 系统设计
│   └── issues/week1.md      # 第一周 Issue 拆分
└── src/
    ├── main/java/com/example/monitor/
    │   ├── common/          # 统一响应、错误码、异常、traceId
    │   ├── config/          # 配置项、线程池、RestClient
    │   ├── target/          # 目标 CRUD 与 URL 校验
    │   ├── check/           # 调度、HTTP 检查、结果、统计
    │   └── alert/           # 告警状态机
    ├── main/resources/db/migration/   # Flyway V1~V3
    └── test/java/...                  # 38 个测试
```

## 测试

```bash
mvn test
```

不依赖公网、不依赖本地数据库：

- `HttpCheckerTest` — 用 MockWebServer 覆盖 200/500/超时/连接拒绝/未知异常
- `AlertServiceTest` — 告警触发、去重、恢复
- `CheckRecordServiceTest` — 失败计数与告警联动
- `CheckServiceTest` — 手动触发、404、已禁用、409
- `UrlValidatorTest` — 协议、内网段、日志脱敏
- `TargetControllerTest` — `@WebMvcTest` 参数校验与错误码

## 已知限制

- **未在真实 PostgreSQL / Docker 上验证**：开发机无 Docker 与 PG。SQL 与迁移脚本按 PostgreSQL 16 语法编写，但未实际执行；`ddl-auto=validate` 若因 `timestamptz` 类型名比对失败，按 `docs/design.md` 附录 B.11 处理。
- **SSRF 防护不完整**：只做 URL 字面量检查，域名解析到内网（DNS rebinding）不覆盖。
- **无认证**：单用户定位，所有接口裸奔。
- **无历史清理**：`check_result` 会持续增长，清理留到第二周。
- **告警只落库不通知**：Webhook 留到第二周。

## 第二周计划

Webhook 通知、历史数据清理、`@DataJpaTest` + Testcontainers、Thymeleaf 列表页、CI。
