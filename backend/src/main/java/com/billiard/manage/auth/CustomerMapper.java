package com.billiard.manage.auth;

import org.apache.ibatis.annotations.*;

@Mapper
interface CustomerMapper {
    @Select("SELECT id,phone,nickname FROM customer WHERE id=#{id}")
    WechatAuthGateway.Customer find(String id);

    @Select("SELECT id,phone,nickname,phone_authorized FROM customer WHERE id=#{id}")
    AuthService.Profile profile(String id);

    @Insert("INSERT INTO customer(id,phone,nickname,phone_authorized) VALUES(#{id},#{phone},#{nickname},TRUE)")
    void add(WechatAuthGateway.Customer customer);

    @Update("UPDATE customer SET phone=#{phone}, phone_authorized=TRUE WHERE id=#{id}")
    void authorizePhone(String id, String phone);

    @Update("UPDATE customer SET nickname=#{nickname} WHERE id=#{id}")
    void nickname(String id, String nickname);
}
