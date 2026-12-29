package com.billiard.manage;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:context;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1")
@ActiveProfiles("test")
class ContextTest {
    @org.springframework.beans.factory.annotation.Autowired
    org.springframework.jdbc.core.JdbcTemplate db;

    @org.springframework.beans.factory.annotation.Autowired
    org.springframework.context.ApplicationContext context;

    @Test void loadsStore() {}

    @Test
    void repeatedInitializationKeepsAccountsAndPasswordHashes() throws Exception {
        var before = db.queryForList("SELECT username,password_hash FROM staff_account ORDER BY username");
        org.assertj.core.api.Assertions.assertThat(before).hasSize(2);
        org.assertj.core.api.Assertions.assertThat(db.queryForObject(
                "SELECT COUNT(*) FROM customer WHERE id IN ('wx-1234','wx-5678')", Integer.class)).isEqualTo(2);

        context.getBean("demoAccountInitializer", org.springframework.boot.ApplicationRunner.class)
                .run(new org.springframework.boot.DefaultApplicationArguments(new String[0]));

        org.assertj.core.api.Assertions.assertThat(
                db.queryForList("SELECT username,password_hash FROM staff_account ORDER BY username")).isEqualTo(before);
    }
}
