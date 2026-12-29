package com.billiard.manage.auth;

import java.time.Duration;

/** Short-lived credentials and rate limits only. No booking facts are cached here. */
public interface SessionCache {
    void put(String key, String value, Duration ttl);
    String consume(String key);
    boolean locked(String key);
    void fail(String key);
    void clear(String key);
}
