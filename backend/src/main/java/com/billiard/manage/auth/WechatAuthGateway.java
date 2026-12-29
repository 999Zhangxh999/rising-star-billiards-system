package com.billiard.manage.auth;

public interface WechatAuthGateway {
    record Customer(String id, String phone, String nickname) {}
    Customer authorize(String code);
}
