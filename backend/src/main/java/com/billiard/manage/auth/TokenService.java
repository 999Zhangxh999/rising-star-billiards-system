package com.billiard.manage.auth;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.billiard.manage.common.BusinessError;

@Service
public class TokenService {
    public record User(String id, String role) implements java.security.Principal {
        @Override
        public String getName() {
            return id;
        }
    }
    public record Session(String accessToken, String refreshToken, User user) {}
    private final SecretKey key;
    private final SessionCache sessions;

    public TokenService(@Value("${app.jwt-secret}") String secret, SessionCache sessions) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.sessions = sessions;
    }

    public User verify(String token) {
        var claims = Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload();
        return new User(claims.getSubject(), claims.get("role", String.class));
    }

    Session issue(User user) {
        var now = Instant.now();
        var access = Jwts.builder().subject(user.id()).claim("role", user.role())
                .id(UUID.randomUUID().toString()).issuedAt(Date.from(now)).expiration(Date.from(now.plusSeconds(1800)))
                .signWith(key, Jwts.SIG.HS256).compact();
        String refresh = UUID.randomUUID().toString() + UUID.randomUUID();
        cache("refresh", refresh, user, Duration.ofDays(7));
        return new Session(access, refresh, user);
    }

    public void cache(String kind, String token, User user, Duration ttl) {
        sessions.put("star:" + kind + ":" + token, user.role() + ":" + user.id(), ttl);
    }

    public User consume(String kind, String token) {
        var data = token == null ? null : sessions.consume("star:" + kind + ":" + token);
        if (data == null) throw new BusinessError(401, "AUTH_TOKEN_INVALID", "凭证已失效，请重新登录");
        String[] parts = data.split(":", 2);
        return new User(parts[1], parts[0]);
    }
}
