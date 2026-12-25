package com.example.monitor.config;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;

/**
 * RestClient 构建器。
 *
 * Spring Boot 3.2+ 的自动配置已经提供 RestClient.Builder，这里用 @ConditionalOnMissingBean
 * 兜底，避免与自动配置冲突；单次检查的超时由 HttpChecker 针对每个目标单独构建。
 */
@Configuration
public class RestClientConfig {

    @Bean
    @ConditionalOnMissingBean(RestClient.Builder.class)
    public RestClient.Builder restClientBuilder() {
        return RestClient.builder();
    }
}
