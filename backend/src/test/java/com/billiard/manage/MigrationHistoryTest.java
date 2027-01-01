package com.billiard.manage;

import com.billiard.manage.config.MigrationHistory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import static org.assertj.core.api.Assertions.assertThat;

class MigrationHistoryTest {
    @ParameterizedTest
    @CsvSource({"counter,5", "counter,6", "portal,5", "portal,6"})
    void keepsOriginalChecksumsAndUpgradesBothHistories(String lineage, int version) {
        var source = new DriverManagerDataSource("jdbc:h2:mem:" + lineage + version
                + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1", "sa", "");
        // Optional local harness creates four empty schemas on a disposable MySQL instance.
        String password = System.getenv("STAR_EPHEMERAL_MYSQL_PASSWORD");
        if (password != null && !password.isBlank()) {
            source = new DriverManagerDataSource("jdbc:mysql://127.0.0.1:23586/rising_star_ephemeral_"
                    + lineage + version + "?allowPublicKeyRetrieval=true&sslMode=DISABLED", "root", password);
        }
        var db = new JdbcTemplate(source);
        String path = "classpath:db/" + lineage;
        Flyway.configure().dataSource(source).locations("classpath:db/migration","classpath:db/demo",
                path + "/migration", path + "/demo").target(String.valueOf(version)).load().migrate();
        db.update("UPDATE store_config SET deposit_amount=37.50");
        db.update("INSERT INTO business_day(id,business_date,opened_by,opened_at) VALUES('old','2026-12-20','staff01','2026-12-20 10:00:00')");
        for (String id : new String[]{"b","a"}) {
            db.update("INSERT INTO consumption_order(id,business_day_id,table_id,type,channel,started_at,opened_by,ended_at,actual_amount) "
                    + "VALUES(?,'old','1','REGULAR','REGULAR','2026-12-20 11:00:00','staff01','2026-12-20 11:40:00',30)", id);
        }
        var config = Flyway.configure().dataSource(source).locations("classpath:db/migration","classpath:db/demo");
        new MigrationHistory().customize(config);
        var flyway = config.load();
        flyway.migrate();
        flyway.validate();
        assertThat(db.queryForList("SELECT daily_no FROM consumption_order WHERE business_day_id='old' ORDER BY id", Integer.class))
                .containsExactly(1, 2);
        assertThat(flyway.migrate().migrationsExecuted).isZero();
        assertThat(db.queryForObject("SELECT deposit_amount FROM store_config", Double.class)).isEqualTo(37.5);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM billiard_table WHERE type='普台'", Integer.class)).isEqualTo(3);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM billiard_table", Integer.class)).isEqualTo(12);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM billiard_table WHERE code='MJ' AND type='麻将室' "
                + "AND map_x < 20 AND map_y < 20", Integer.class)).isOne();
        for (String table : new String[]{"booking_appeal", "table_transfer"}) {
            assertThat(db.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class)).isZero();
        }
    }
}
