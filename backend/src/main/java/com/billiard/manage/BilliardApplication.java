package com.billiard.manage;

import java.time.Clock;
import java.time.ZoneId;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.EnableScheduling;

@EnableScheduling
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
public class BilliardApplication {
    public static void main(String[] args) {
        SpringApplication.run(BilliardApplication.class, args);
    }

    @Bean
    Clock storeClock() {
        return new com.billiard.manage.common.MutableClock(ZoneId.of("Asia/Shanghai"));
    }
}
