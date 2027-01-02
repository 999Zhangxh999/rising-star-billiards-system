package com.billiard.manage.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

@Component
@Profile("(dev | test) & !prod")
class DemoAccountInitializer implements ApplicationRunner {
    private final StaffAccountMapper staff;
    private final CustomerMapper customers;
    private final WechatAuthGateway wechat;
    private final String staffPassword;
    private final String adminPassword;

    DemoAccountInitializer(StaffAccountMapper staff, CustomerMapper customers, WechatAuthGateway wechat,
                            @Value("${app.staff-password}") String staffPassword,
                            @Value("${app.admin-password}") String adminPassword) {
        this.staff = staff;
        this.customers = customers;
        this.wechat = wechat;
        this.staffPassword = staffPassword;
        this.adminPassword = adminPassword;
    }

    @Override
    public void run(ApplicationArguments args) {
        seedStaff("staff01", "STAFF", staffPassword);
        seedStaff("admin01", "ADMIN", adminPassword);
        seedCustomer("1234");
        seedCustomer("5678");
    }

    private void seedStaff(String username, String role, String password) {
        if (staff.find(username) != null) return;
        if (password.isBlank()) throw new IllegalArgumentException("请设置测试账号的初始密码");
        var hash = new BCryptPasswordEncoder().encode(password);
        try {
            staff.insert(new StaffAccountMapper.Account(username, hash, role, true, 0));
        } catch (DuplicateKeyException e) {
            if (staff.find(username) == null) throw e;
        }
    }

    private void seedCustomer(String code) {
        var identity = wechat.authorize(code);
        if (customers.find(identity.id()) != null) return;
        try {
            customers.add(identity);
        } catch (DuplicateKeyException e) {
            if (customers.find(identity.id()) == null) throw e;
        }
    }
}
