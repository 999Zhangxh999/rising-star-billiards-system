package com.billiard.manage.auth;

import org.apache.ibatis.annotations.*;

@Mapper
interface StaffAccountMapper {
    record Account(String username, String passwordHash, String role, boolean enabled) {}

    @Select("SELECT username,password_hash,role,enabled FROM staff_account WHERE username=#{username}")
    Account find(String username);

    @Insert("""
        INSERT INTO staff_account(username,password_hash,role,enabled)
        VALUES(#{username},#{passwordHash},#{role},#{enabled})
        """)
    void insert(Account account);
}
