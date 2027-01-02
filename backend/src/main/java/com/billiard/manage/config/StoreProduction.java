package com.billiard.manage.config;

import com.billiard.manage.auth.WechatAuthGateway;
import com.billiard.manage.common.BusinessError;
import com.billiard.manage.payment.PaymentGateway;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.springframework.context.annotation.*;
import org.springframework.core.env.Environment;

@Configuration
@Profile("prod")
class StoreProduction {
    StoreProduction(Environment env) {
        if (env.matchesProfiles("dev", "test", "sandbox")) {
            throw new IllegalStateException("Use prod alone");
        }
    }

    private static BusinessError unavailable() {
        return new BusinessError(503, "WECHAT_UNAVAILABLE", "门店暂未开通微信线上服务");
    }

    @Bean
    WechatAuthGateway offlineWechat() {
        return code -> { throw unavailable(); };
    }

    @Bean
    PaymentGateway offlinePayment() {
        return new PaymentGateway() {
            public LocalDateTime confirm(String no, BigDecimal amount) { throw unavailable(); }
            public String refund(String id, String no, BigDecimal amount) { throw unavailable(); }
        };
    }
}
