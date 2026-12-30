package com.billiard.manage.config;

import com.billiard.manage.common.Api;
import io.swagger.v3.oas.annotations.Hidden;
import java.sql.SQLException;
import java.util.UUID;
import javax.sql.DataSource;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Local launchers compare process IDs across proxies without exposing credentials or JDBC URLs. */
@Hidden
@RestController
@Profile("dev & !sandbox & !prod & !test")
class IntegrationController {
    private final DataSource source;
    private final UUID instance = UUID.randomUUID();

    IntegrationController(DataSource source) {
        this.source = source;
    }

    record Integration(UUID instance, boolean mysql) {}

    @GetMapping("/api/v1/dev/integration")
    Api<Integration> integration() throws SQLException {
        try (var connection = source.getConnection()) {
            boolean mysql = "MySQL".equals(connection.getMetaData().getDatabaseProductName())
                    && connection.isValid(2);
            return Api.ok(new Integration(instance, mysql));
        }
    }
}
