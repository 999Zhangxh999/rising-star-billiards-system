package com.billiard.manage.auth;

import org.apache.ibatis.annotations.*;

@Mapper
interface StaffAccountMapper {
    record Account(String username, String passwordHash, String role, boolean enabled, long sessionVersion) {}

    @Select("SELECT username,password_hash,role,enabled,session_version FROM staff_account WHERE username=#{username}")
    Account find(String username);

    @Update("""
        UPDATE staff_account SET session_version=session_version+1,
          password_hash=COALESCE(#{hash},password_hash)
        WHERE username=#{username} AND session_version=#{version} AND enabled=TRUE
        """)
    int rotate(String username, long version, String hash);

    @Insert("""
        INSERT INTO staff_account(username,password_hash,role,enabled)
        VALUES(#{username},#{passwordHash},#{role},#{enabled})
        """)
    void insert(Account account);
}
