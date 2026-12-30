package com.billiard.manage.customer;

import org.springframework.context.annotation.Condition;
import org.springframework.context.annotation.ConditionContext;
import org.springframework.core.env.Profiles;
import org.springframework.core.type.AnnotatedTypeMetadata;

final class MemorySandbox implements Condition {
    public boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata) {
        var env = context.getEnvironment();
        return env.acceptsProfiles(Profiles.of("(dev | test) & !prod"))
                && env.getProperty("spring.datasource.url", "").startsWith("jdbc:h2:mem:");
    }
}
