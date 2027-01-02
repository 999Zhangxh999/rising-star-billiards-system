package com.billiard.manage.auth;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import com.billiard.manage.common.Api;
import com.billiard.manage.auth.TokenService.*;
import com.billiard.manage.businessday.DayService;

@RestController
@RequestMapping("/api/v1/auth")
class AuthController {
    record Login(@NotBlank @Size(max=64) String username, @NotBlank @Size(max=72) String password) {}
    record Wx(String code) {}
    record Refresh(String refreshToken) {}
    private final AuthService auth;
    private final TokenService tokens;
    private final DayService days;

    public AuthController(AuthService auth, TokenService tokens, DayService days) {
        this.auth = auth;
        this.tokens = tokens;
        this.days = days;
    }

    record Credentials(@NotBlank @Size(max=72) String currentPassword,
                       @Size(max=72) String newPassword) {}

    @PostMapping("/accounts/{username}/credentials")
    Api<Boolean> changeCredentials(@AuthenticationPrincipal User user, @PathVariable String username,
                                   @Valid @RequestBody Credentials input) {
        auth.rotate(user, username, input.currentPassword(), input.newPassword());
        return Api.ok(true);
    }

    @PostMapping("/login")
    Api<Session> login(@Valid @RequestBody Login input, HttpServletResponse response) {
        return session(auth.password(input.username(), input.password()), response);
    }

    @PostMapping("/wx-login")
    Api<Session> wx(@RequestBody Wx input, HttpServletResponse response) {
        return session(auth.wechat(input.code()), response);
    }

    @PostMapping("/refresh")
    Api<Session> refresh(@CookieValue(required=false) String starRefresh,
                         @RequestBody(required=false) Refresh body, HttpServletResponse response) {
        return session(tokens.consume("refresh", body != null && body.refreshToken() != null
                ? body.refreshToken() : starRefresh), response);
    }

    @PostMapping("/logout")
    Api<Boolean> logout(@CookieValue(required=false) String starRefresh,
                        @RequestBody(required=false) Refresh body, HttpServletResponse response) {
        String token = body != null && body.refreshToken() != null ? body.refreshToken() : starRefresh;
        cookie(response, "", Duration.ZERO);
        if (token != null) tokens.consume("refresh", token);
        return Api.ok(true);
    }

    @GetMapping("/me")
    Api<?> me(@AuthenticationPrincipal User user) {
        return Api.ok(Map.of("user", user, "onDuty", days.onDuty(user.id())));
    }

    @PostMapping("/ws-ticket")
    Api<?> ticket(@AuthenticationPrincipal User user) {
        String ticket = UUID.randomUUID().toString();
        tokens.cache("ticket", ticket, user, Duration.ofSeconds(60));
        return Api.ok(Map.of("ticket", ticket));
    }

    private Api<Session> session(User user, HttpServletResponse response) {
        Session session = tokens.issue(user);
        if (!"STAFF".equals(user.role())) return Api.ok(session);
        cookie(response, session.refreshToken(), Duration.ofDays(7));
        return Api.ok(new Session(session.accessToken(), null, user));
    }

    @org.springframework.beans.factory.annotation.Value("${app.secure-cookie:false}")
    private boolean secureCookie;

    private void cookie(HttpServletResponse response, String value, Duration ttl) {
        response.addHeader("Set-Cookie", ResponseCookie.from("starRefresh", value)
                .path("/api/v1/auth").httpOnly(true).secure(secureCookie).sameSite("Lax").maxAge(ttl).build().toString());
    }
}
