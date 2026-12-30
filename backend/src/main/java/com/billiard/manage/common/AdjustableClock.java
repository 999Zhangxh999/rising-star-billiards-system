package com.billiard.manage.common;

import java.time.LocalDateTime;

/** 允许运行期调整的时钟（演示/联调时用于验证 15 分钟支付截止与 30 分钟保留边界）。 */
public interface AdjustableClock {
    /** 把时钟固定在指定时刻（东八区本地时间）。 */
    void setTime(LocalDateTime time);

    void advance(java.time.Duration duration);

    /** 恢复为跟随系统时间。 */
    void reset();

    long offsetSeconds();
}
