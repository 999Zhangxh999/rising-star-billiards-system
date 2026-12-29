package com.billiard.manage.auth;

import java.time.Duration;
import org.springframework.context.annotation.Profile;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

@Component
@Profile("!sandbox & !test")
class RedisSessionCache implements SessionCache {
    private final StringRedisTemplate redis;

    public RedisSessionCache(StringRedisTemplate redis) {
        this.redis = redis;
    }

    public void put(String key, String value, Duration ttl) {
        redis.opsForValue().set(key, value, ttl);
    }

    public String consume(String key) {
        return redis.opsForValue().getAndDelete(key);
    }

    public boolean locked(String key) {
        var count = redis.opsForValue().get(key);
        return count != null && Long.parseLong(count) >= 5;
    }

    public void fail(String key) {
        if (Long.valueOf(1).equals(redis.opsForValue().increment(key))) {
            redis.expire(key, Duration.ofMinutes(10));
        }
    }

    public void clear(String key) {
        redis.delete(key);
    }
}
