package com.billiard.manage.consumption;

import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface PackageMapper {
    @Select("SELECT * FROM group_package WHERE enabled=TRUE OR #{includeDisabled}=TRUE ORDER BY id")
    List<PackageService.Offer> list(boolean includeDisabled);

    @Select("SELECT * FROM group_package WHERE id=#{id}")
    PackageService.Offer find(String id);

    @Insert("""
        INSERT INTO group_package(id,name,channel,minutes,face_amount,enabled)
        VALUES(#{id},#{name},#{channel},#{minutes},#{faceAmount},#{enabled})
        """)
    void insert(PackageService.Offer offer);

    @Update("""
        UPDATE group_package SET name=#{name},channel=#{channel},minutes=#{minutes},
            face_amount=#{faceAmount},enabled=#{enabled} WHERE id=#{id}
        """)
    void update(PackageService.Offer offer);
}
