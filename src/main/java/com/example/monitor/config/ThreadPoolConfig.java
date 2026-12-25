package com.example.monitor.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

import java.util.concurrent.ThreadPoolExecutor;

/**
 * 调度开关与检查线程池（对应设计文档 7.2）。
 *
 * 有界队列 + CallerRunsPolicy：队列满时由调度线程自己执行，形成背压而不是丢任务；
 * 代价是极端情况下会拖慢当前扫描轮次，因此需要监控队列长度。
 */
@Configuration
@EnableScheduling
public class ThreadPoolConfig {

    public static final String CHECK_EXECUTOR = "checkExecutor";

    @Bean(name = CHECK_EXECUTOR)
    public org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor checkExecutor() {
        var executor = new org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor();
        executor.setCorePoolSize(5);
        executor.setMaxPoolSize(10);
        executor.setQueueCapacity(200);
        executor.setThreadNamePrefix("check-worker-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(30);
        executor.initialize();
        return executor;
    }
}
