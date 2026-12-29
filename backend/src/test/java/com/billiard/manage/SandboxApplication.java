package com.billiard.manage;

import java.util.Map;
import java.util.UUID;
import org.springframework.boot.SpringApplication;

/** Test classpath only. No external DB, Redis, merchant account or real customer data. */
public class SandboxApplication {
    public static void main(String[] args) {
        var app = new SpringApplication(BilliardApplication.class);
        app.setAdditionalProfiles("dev", "sandbox");
        app.setDefaultProperties(Map.of("JWT_SECRET", UUID.randomUUID().toString()));
        app.run(args);
    }
}
