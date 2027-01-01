package com.billiard.manage.consumption;

import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface PackageMapper {
    @Select("SELECT * FROM group_package WHERE enabled=TRUE OR #{includeDisabled}=TRUE ORDER BY id")
    List<PackageService.Offer> list(boolean includeDisabled);

    @Select("SELECT * FROM group_package WHERE id=#{id}")
    PackageService.Offer find(String id);

    @Select("SELECT COUNT(*) FROM billiard_table WHERE type=#{type}")
    int typeCount(String type);

    @Insert("""
        INSERT INTO group_package(id,name,channel,minutes,face_amount,enabled,applicable_type)
        VALUES(#{id},#{name},#{channel},#{minutes},#{faceAmount},#{enabled},#{applicableType})
        """)
    void insert(PackageService.Offer offer);

    @Update("""
        UPDATE group_package SET name=#{name},channel=#{channel},minutes=#{minutes},
            face_amount=#{faceAmount},enabled=#{enabled},applicable_type=#{applicableType} WHERE id=#{id}
        """)
    void update(PackageService.Offer offer);
}
