package com.billiard.manage.common;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * 默认真实时钟；dev 环境可通过 /api/v1/dev/clock 固定或快进时间。
 * 测试环境用 @Primary TestClock 覆盖，不影响生产代码路径。
 */
public class MutableClock extends Clock implements AdjustableClock {
    private final ZoneId zone;
    private volatile Long fixedEpochMs;
    private volatile long offsetMs;

    public MutableClock(ZoneId zone) {
        this.zone = zone;
    }

    @Override
    public ZoneId getZone() {
        return zone;
    }

    @Override
    public Clock withZone(ZoneId other) {
        return Clock.fixed(instant(), other);
    }

    @Override
    public Instant instant() {
        Long fixed = fixedEpochMs;
        return fixed != null ? Instant.ofEpochMilli(fixed) : Instant.now().plusMillis(offsetMs);
    }

    @Override
    public void setTime(LocalDateTime time) {
        this.fixedEpochMs = time.atZone(zone).toInstant().toEpochMilli();
        this.offsetMs = 0;
    }

    @Override
    public void advance(Duration duration) {
        Long fixed = fixedEpochMs;
        if (fixed != null) fixedEpochMs = fixed + duration.toMillis();
        else offsetMs += duration.toMillis();
    }

    @Override
    public void reset() {
        fixedEpochMs = null;
        offsetMs = 0;
    }

    @Override
    public long offsetSeconds() {
        Long fixed = fixedEpochMs;
        long offset = fixed != null ? fixed - System.currentTimeMillis() : offsetMs;
        return Math.round(offset / 1000.0);
    }
}
