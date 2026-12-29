package com.billiard.manage.auth;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import static com.billiard.manage.common.BusinessError.validate;

@Component
@Profile("(dev | test) & !prod")
class MockWechatAuthGateway implements WechatAuthGateway {
    @Override
    public Customer authorize(String code) {
        validate(code != null && code.matches("[0-9]{4}"), "MOCK_CODE_INVALID", "请输入四位模拟账号");
        return new Customer("wx-" + code, "1000000" + code, "球友" + code);
    }
}
