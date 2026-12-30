package com.billiard.manage;

import com.billiard.manage.common.Errors;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

class EnvironmentTest {
    @Test
    void productionExcludesDevelopmentHandlersEvenWithDevEnabled() {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().setActiveProfiles("prod", "dev");
            org.springframework.test.context.support.TestPropertySourceUtils.addInlinedPropertiesToEnvironment(
                    context, "spring.datasource.url=jdbc:h2:mem:isolated");
            var scanner = new org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider(false,
                    context.getEnvironment());
            scanner.addIncludeFilter(new org.springframework.core.type.filter.AnnotationTypeFilter(RestController.class));
            var types = scanner.findCandidateComponents("com.billiard.manage").stream()
                    .map(def -> def.getBeanClassName()).toList();
            assertThat(types).contains("com.billiard.manage.customer.ManagementController")
                    .noneMatch(name -> name.endsWith("PortalDevController") || name.endsWith("MockPaymentController"));
        }
    }

    @org.springframework.context.annotation.Profile("failure-probe")
    @RestController
    static class FailureProbe {
        @GetMapping("/probe")
        public void failure() { throw new RedisConnectionFailureException("test"); }
    }

    @Test
    void returnsRetryableFailureWhenSessionStorageIsDown() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new FailureProbe()).setControllerAdvice(new Errors()).build();
        var response = mvc.perform(get("/probe")).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getContentAsString()).contains("SESSION_UNAVAILABLE");
    }
}
