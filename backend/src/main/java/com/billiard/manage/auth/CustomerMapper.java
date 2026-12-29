package com.billiard.manage.auth;

import org.apache.ibatis.annotations.*;

@Mapper
interface CustomerMapper {
    @Select("SELECT id,phone,nickname FROM customer WHERE id=#{id}")
    WechatAuthGateway.Customer find(String id);

    @Insert("INSERT INTO customer VALUES(#{id},#{phone},#{nickname})")
    void add(WechatAuthGateway.Customer customer);
}
