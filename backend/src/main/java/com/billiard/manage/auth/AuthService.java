package com.billiard.manage.auth;

import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import com.billiard.manage.common.BusinessError;
import com.billiard.manage.auth.TokenService.User;

@Service
public class AuthService {
    private final StaffAccountMapper accounts;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    private final String dummyHash = encoder.encode(UUID.randomUUID().toString());
    private final SessionCache cache;
    private final CustomerMapper customers;
    private final WechatAuthGateway wechat;

    public AuthService(StaffAccountMapper accounts, SessionCache cache,
                       CustomerMapper customers, WechatAuthGateway wechat) {
        this.accounts = accounts;
        this.cache = cache;
        this.customers = customers;
        this.wechat = wechat;
    }

    User password(String username, String password) {
        String key = "star:login:fail:" + username;
        if (cache.locked(key)) {
            throw new BusinessError(429, "RATE_LIMITED", "登录失败次数过多，请稍后重试");
        }
        var account = accounts.find(username);
        if (!encoder.matches(password, account == null ? dummyHash : account.passwordHash())
                || account == null || !account.enabled()) {
            cache.fail(key);
            throw new BusinessError(401, "AUTH_INVALID_CREDENTIALS", "账号或密码错误");
        }
        cache.clear(key);
        return new User(account.username(), account.role());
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
