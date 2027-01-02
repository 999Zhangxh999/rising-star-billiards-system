package com.billiard.manage.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

@Component
@Profile("prod & !dev & !test & !sandbox")
class StoreAccounts {
    StoreAccounts(StaffAccountMapper accounts, @Value("${app.staff-password}") String staff,
                  @Value("${app.admin-password}") String admin) {
        if (staff.equals(admin) || !valid(staff) || !valid(admin)) {
            throw new IllegalStateException("Set distinct store credentials (12 characters to 72 UTF-8 bytes)");
        }
        create(accounts, "admin01", "ADMIN", admin);
        create(accounts, "staff01", "STAFF", staff);
    }

    private boolean valid(String value) {
        return !value.isBlank() && value.length() >= 12
                && value.getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 72;
    }

    private void create(StaffAccountMapper accounts, String name, String role, String password) {
        if (accounts.find(name) != null) return;
        String hash = new BCryptPasswordEncoder().encode(password);
        accounts.insert(new StaffAccountMapper.Account(name, hash, role, true, 0));
    }
}
