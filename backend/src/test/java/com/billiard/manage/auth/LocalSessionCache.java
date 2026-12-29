package com.billiard.manage.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

@Component
@Profile("test | sandbox")
class LocalSessionCache implements SessionCache {
    private record Entry(String value, Instant expires) {
        boolean valid() { return Instant.now().isBefore(expires); }
    }
    private final ConcurrentMap<String, Entry> values = new ConcurrentHashMap<>();

    public void put(String key, String value, Duration ttl) {
        values.entrySet().removeIf(e -> !e.getValue().valid());
        values.put(key, new Entry(value, Instant.now().plus(ttl)));
    }

    public String consume(String key) {
        Entry entry = values.remove(key);
        return entry != null && entry.valid() ? entry.value : null;
    }

    public boolean locked(String key) {
        Entry entry = values.get(key);
        return entry != null && entry.valid() && Integer.parseInt(entry.value) >= 5;
    }

    public void fail(String key) {
        values.compute(key, (k, v) -> v == null || !v.valid()
                ? new Entry("1", Instant.now().plusSeconds(600))
                : new Entry(String.valueOf(Integer.parseInt(v.value) + 1), v.expires));
    }

    public void clear(String key) {
        values.remove(key);
    }
}
