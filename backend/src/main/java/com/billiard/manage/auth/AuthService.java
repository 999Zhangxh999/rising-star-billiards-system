package com.billiard.manage.auth;

import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import com.billiard.manage.common.BusinessError;
import com.billiard.manage.auth.TokenService.User;

@Service
public class AuthService {
    private final Map<String, String> accounts;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    private final SessionCache cache;
    private final CustomerMapper customers;
    private final WechatAuthGateway wechat;

    public AuthService(@Value("${app.staff-password}") String staff, @Value("${app.admin-password}") String admin,
                       SessionCache cache, CustomerMapper customers, WechatAuthGateway wechat) {
        if (staff.isBlank() || admin.isBlank() || staff.equals(admin)) {
            throw new IllegalArgumentException("请为营业员和老板设置不同的非空密码");
        }
        accounts = Map.of("staff01", encoder.encode(staff), "admin01", encoder.encode(admin));
        this.cache = cache;
        this.customers = customers;
        this.wechat = wechat;
    }

    User password(String username, String password) {
        String key = "star:login:fail:" + username;
        if (cache.locked(key)) {
            throw new BusinessError(429, "RATE_LIMITED", "登录失败次数过多，请稍后重试");
        }
        if (!encoder.matches(password, accounts.getOrDefault(username, accounts.get("staff01")))
                || !accounts.containsKey(username)) {
            cache.fail(key);
            throw new BusinessError(401, "AUTH_INVALID_CREDENTIALS", "账号或密码错误");
        }
        cache.clear(key);
        return new User(username, username.equals("staff01") ? "STAFF" : "ADMIN");
    }

    User wechat(String code) {
        var identity = wechat.authorize(code);
        if (customers.find(identity.id()) == null) {
            try {
                customers.add(identity);
            } catch (DuplicateKeyException e) {
                if (customers.find(identity.id()) == null) throw e;
            }
        }
        return new User(identity.id(), "CUSTOMER");
    }

    public WechatAuthGateway.Customer customer(String id) {
        return BusinessError.found(customers.find(id), "CUSTOMER_NOT_FOUND", "找不到顾客");
    }
}
