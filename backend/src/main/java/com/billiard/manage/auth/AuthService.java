package com.billiard.manage.auth;

import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import com.billiard.manage.common.BusinessError;
import com.billiard.manage.common.Store;
import com.billiard.manage.auth.TokenService.User;
import static com.billiard.manage.common.BusinessError.validate;

@Service
public class AuthService {
    /** 顾客档案：phoneAuthorized 表示是否已在顾客端完成微信手机号授权。 */
    public record Profile(String id, String phone, String nickname, boolean phoneAuthorized) {}

    private final StaffAccountMapper accounts;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    private final String dummyHash = encoder.encode(UUID.randomUUID().toString());
    private final SessionCache cache;
    private final CustomerMapper customers;
    private final WechatAuthGateway wechat;
    private final Store store;

    public AuthService(StaffAccountMapper accounts, SessionCache cache,
                       CustomerMapper customers, WechatAuthGateway wechat, Store store) {
        this.accounts = accounts;
        this.cache = cache;
        this.customers = customers;
        this.wechat = wechat;
        this.store = store;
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

    public Profile profile(String id) {
        return BusinessError.found(customers.profile(id), "CUSTOMER_NOT_FOUND", "找不到顾客");
    }

    public static String maskPhone(String phone) {
        if (phone == null || phone.isEmpty()) return null;
        if (phone.length() < 7) return "****";
        return phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4);
    }

    /**
     * 微信手机号授权（模拟）：code 可以是 11 位手机号，也可以是 4 位模拟账号（经模拟网关换出手机号）。
     * 只把脱敏号码写进审计，不向顾客端回传完整手机号。
     */
    public Profile authorizePhone(String actor, String input) {
        String code = input == null ? "" : input.trim();
        validate(code.matches("1[3-9][0-9]{9}") || code.matches("[0-9]{4}"),
                "PHONE_CODE_INVALID", "手机号授权失败，请重试");
        String phone = code.length() == 4 ? wechat.authorize(code).phone() : code;
        var before = profile(actor);
        customers.authorizePhone(actor, phone);
        store.audit(actor, "PHONE_AUTHORIZED", actor, before.phoneAuthorized() ? "AUTHORIZED" : "NONE",
                maskPhone(phone), null);
        return profile(actor);
    }

    public Profile updateNickname(String actor, String input) {
        String nickname = input == null ? "" : input.trim();
        validate(nickname.length() >= 1 && nickname.length() <= 20, "NICKNAME_INVALID", "微信名需为 1-20 个字");
        profile(actor);
        customers.nickname(actor, nickname);
        return profile(actor);
    }
}
