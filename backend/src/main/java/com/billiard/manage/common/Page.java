package com.billiard.manage.common;

import java.util.List;
import static com.billiard.manage.common.BusinessError.validate;

public record Page<T>(List<T> items, int total, int page, int size) {
    public static <T> Page<T> of(List<T> entries, int page, int size) {
        validate(page >= 1 && size >= 1 && size <= 100, "INVALID_PAGE", "分页参数有误");
        int start = (int) Math.min(entries.size(), (long) (page - 1) * size);
        return new Page<>(entries.subList(start, Math.min(entries.size(), start + size)), entries.size(), page, size);
    }
}
