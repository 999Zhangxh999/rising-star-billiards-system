package com.billiard.manage.config;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import javax.sql.DataSource;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.springframework.boot.autoconfigure.flyway.FlywayConfigurationCustomizer;
import org.springframework.stereotype.Component;

/** The two released V5/V6 sequences must keep their original scripts and checksums. */
@Component
public class MigrationHistory implements FlywayConfigurationCustomizer {
    @Override
    public void customize(FluentConfiguration config) {
        var locations = new ArrayList<>(Arrays.stream(config.getLocations())
                .map(location -> location.getDescriptor()).toList());
        var prefix = "classpath:db/" + lineage(config.getDataSource());
        locations.add(prefix + "/migration");
        if (locations.contains("classpath:db/demo")) locations.add(prefix + "/demo");
        config.locations(locations.toArray(String[]::new));
    }

    private String lineage(DataSource source) {
        try (var connection = source.getConnection();
             var tables = connection.getMetaData().getTables(connection.getCatalog(), null, "flyway_schema_history", null)) {
            if (!tables.next()) return "portal";
            try (var statement = connection.createStatement();
                 var row = statement.executeQuery("SELECT script FROM flyway_schema_history WHERE version='5'")) {
                if (!row.next()) return "portal";
                return switch (row.getString(1)) {
                    case "V5__session_operations.sql" -> "counter";
                    case "V5__customer_portal.sql" -> "portal";
                    default -> throw new IllegalStateException("Unknown V5 migration. Verify database before upgrade.");
                };
            }
        } catch (SQLException e) {
            throw new IllegalStateException("Cannot determine Flyway migration history", e);
        }
    }
}
