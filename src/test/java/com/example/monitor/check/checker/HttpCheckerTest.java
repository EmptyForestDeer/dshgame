package com.example.monitor.check.checker;

import com.example.monitor.check.entity.ErrorType;
import com.example.monitor.config.MonitorProperties;
import com.example.monitor.target.entity.MonitorTarget;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * HTTP 结果分类（设计文档 9 核心用例 1/2/3）。
 */
class HttpCheckerTest {

    private MockWebServer server;
    private HttpChecker checker;

    @BeforeEach
    void setUp() throws IOException {
        server = new MockWebServer();
        server.start();
        MonitorProperties properties = new MonitorProperties();
        checker = new HttpChecker(properties, RestClient.builder());
    }

    @AfterEach
    void tearDown() throws IOException {
        server.shutdown();
    }

    private MonitorTarget target(int expectedStatus, int timeoutMs) {
        MonitorTarget target = new MonitorTarget();
        target.setName("测试目标");
        target.setUrl(server.url("/health").toString());
        target.setHttpMethod("GET");
        target.setExpectedStatus(expectedStatus);
        target.setTimeoutMs(timeoutMs);
        return target;
    }

    @Test
    @DisplayName("返回 200 且期望 200 → success")
    void shouldMarkSuccessWhenStatusMatches() {
        server.enqueue(new MockResponse().setResponseCode(200));

        CheckOutcome outcome = checker.check(target(200, 2_000));

        assertThat(outcome.success()).isTrue();
        assertThat(outcome.statusCode()).isEqualTo(200);
        assertThat(outcome.errorType()).isNull();
        assertThat(outcome.latencyMs()).isGreaterThanOrEqualTo(0);
    }

    @Test
    @DisplayName("返回 500 且期望 200 → HTTP_ERROR 并记录状态码")
    void shouldMarkHttpErrorWhenStatusDiffers() {
        server.enqueue(new MockResponse().setResponseCode(500));

        CheckOutcome outcome = checker.check(target(200, 2_000));

        assertThat(outcome.success()).isFalse();
        assertThat(outcome.statusCode()).isEqualTo(500);
        assertThat(outcome.errorType()).isEqualTo(ErrorType.HTTP_ERROR);
    }

    @Test
    @DisplayName("读取超时 → TIMEOUT")
    void shouldMarkTimeoutWhenResponseIsTooSlow() {
        // 用 header 延迟而不是 body 延迟：检查器不读响应体，body 延迟不会触发超时
        server.enqueue(new MockResponse()
                .setResponseCode(200)
                .setHeadersDelay(3, TimeUnit.SECONDS));

        CheckOutcome outcome = checker.check(target(200, 1_000));

        assertThat(outcome.success()).isFalse();
        assertThat(outcome.errorType()).isEqualTo(ErrorType.TIMEOUT);
        assertThat(outcome.statusCode()).isNull();
    }

    @Test
    @DisplayName("连接被拒绝 → CONNECTION")
    void shouldMarkConnectionErrorWhenPortIsClosed() throws IOException {
        String url = server.url("/health").toString();
        // 关掉服务器，端口不再接受连接
        server.shutdown();

        MonitorTarget target = new MonitorTarget();
        target.setUrl(url);
        target.setHttpMethod("GET");
        target.setExpectedStatus(200);
        target.setTimeoutMs(1_000);

        CheckOutcome outcome = checker.check(target);

        assertThat(outcome.success()).isFalse();
        assertThat(outcome.errorType()).isEqualTo(ErrorType.CONNECTION);
        assertThat(outcome.errorMessage()).isNotBlank();
    }

    @Test
    @DisplayName("非法 URI → UNKNOWN，且不抛异常")
    void shouldMarkUnknownForMalformedUri() {
        MonitorTarget target = target(200, 1_000);
        target.setUrl(null);

        CheckOutcome outcome = checker.check(target);

        assertThat(outcome.success()).isFalse();
        assertThat(outcome.errorType()).isEqualTo(ErrorType.UNKNOWN);
    }
}
