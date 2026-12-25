package com.example.monitor.check.checker;

import com.example.monitor.config.MonitorProperties;
import com.example.monitor.target.entity.MonitorTarget;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.net.SocketTimeoutException;
import java.net.http.HttpClient;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeoutException;

/**
 * HTTP 检查器（设计文档 7.4）。
 *
 * 关键点：
 * 1. 超时是「按目标」配置的，而 RestClient 的超时是请求工厂级别的，
 *    所以按 timeoutMs 缓存 RestClient 实例（相同超时的目标复用同一份）。
 * 2. 4xx/5xx 不抛异常，而是记录状态码 —— 用 onStatus 抑制默认的抛错行为。
 * 3. 不读取响应体，避免无用内存与存储开销。
 * 4. 所有异常都在这里转换为 CheckOutcome，绝不向上抛（设计文档 8.3）。
 */
@Component
public class HttpChecker {

    private static final Logger log = LoggerFactory.getLogger(HttpChecker.class);

    private final MonitorProperties properties;
    private final RestClient.Builder restClientBuilder;
    private final Map<Integer, RestClient> clientCache = new ConcurrentHashMap<>();

    public HttpChecker(MonitorProperties properties, RestClient.Builder restClientBuilder) {
        this.properties = properties;
        this.restClientBuilder = restClientBuilder;
    }

    /**
     * 对目标执行一次检查。任何情况下都返回结果对象。
     */
    public CheckOutcome check(MonitorTarget target) {
        long startNanos = System.nanoTime();
        try {
            RestClient client = clientFor(target.getTimeoutMs());
            HttpMethod method = HttpMethod.valueOf(target.getHttpMethod());

            ResponseEntity<Void> response = client.method(method)
                    .uri(target.getUrl())
                    .retrieve()
                    // 不把 4xx/5xx 当异常，交给后续按 expectedStatus 判断
                    .onStatus(status -> true, (request, result) -> {
                    })
                    .toBodilessEntity();

            int latencyMs = elapsedMillis(startNanos);
            int statusCode = response.getStatusCode().value();
            if (statusCode == target.getExpectedStatus()) {
                return CheckOutcome.success(statusCode, latencyMs);
            }
            return CheckOutcome.httpError(statusCode, latencyMs);

        } catch (ResourceAccessException e) {
            int latencyMs = elapsedMillis(startNanos);
            if (isTimeout(e)) {
                return CheckOutcome.timeout(latencyMs, "请求超时（" + target.getTimeoutMs() + "ms）");
            }
            return CheckOutcome.connectionError(latencyMs, describe(e));
        } catch (IllegalArgumentException e) {
            // 例如非法 HTTP 方法、非法 URI
            int latencyMs = elapsedMillis(startNanos);
            return CheckOutcome.unknown(latencyMs, describe(e));
        } catch (Exception e) {
            int latencyMs = elapsedMillis(startNanos);
            return CheckOutcome.unknown(latencyMs, describe(e));
        }
    }

    private RestClient clientFor(int timeoutMs) {
        return clientCache.computeIfAbsent(timeoutMs, timeout -> {
            int connectTimeout = Math.min(properties.getCheck().getConnectTimeoutMs(), timeout);
            HttpClient httpClient = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofMillis(connectTimeout))
                    .followRedirects(properties.getCheck().isFollowRedirects()
                            ? HttpClient.Redirect.NORMAL
                            : HttpClient.Redirect.NEVER)
                    .build();
            JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
            factory.setReadTimeout(Duration.ofMillis(timeout));
            return restClientBuilder.clone().requestFactory(factory).build();
        });
    }

    /**
     * 沿 cause 链判断是否属于超时类异常。
     */
    static boolean isTimeout(Throwable throwable) {
        Throwable cause = throwable;
        while (cause != null) {
            if (cause instanceof SocketTimeoutException
                    || cause instanceof HttpTimeoutException
                    || cause instanceof TimeoutException) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }

    private int elapsedMillis(long startNanos) {
        return (int) ((System.nanoTime() - startNanos) / 1_000_000L);
    }

    private String describe(Exception e) {
        String message = e.getMessage();
        if (message == null || message.isBlank()) {
            message = e.getClass().getSimpleName();
        }
        int max = properties.getCheck().getMaxErrorMessageLength();
        return message.length() > max ? message.substring(0, max) : message;
    }
}
