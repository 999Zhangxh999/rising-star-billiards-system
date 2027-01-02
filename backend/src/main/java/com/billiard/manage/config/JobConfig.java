package com.billiard.manage.config;

import org.springframework.context.annotation.*;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

@Configuration
@Profile("!test")
class JobConfig {
    @Bean
    @Primary
    ThreadPoolTaskScheduler taskScheduler() {
        return new ThreadPoolTaskScheduler();
    }

    @Bean
    ThreadPoolTaskScheduler refundScheduler() {
        return new ThreadPoolTaskScheduler();
    }
}
