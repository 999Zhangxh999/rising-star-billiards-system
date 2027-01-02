package com.billiard.manage.config;

import com.billiard.manage.auth.TokenService;
import com.billiard.manage.common.Api;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
class SecurityConfig {
    private final TokenService tokens;
    private final ObjectMapper json;

    public SecurityConfig(TokenService tokens, ObjectMapper json) {
        this.tokens = tokens;
        this.json = json;
    }

    @Bean
    SecurityFilterChain api(HttpSecurity http) throws Exception {
        return http.csrf(c -> c.disable())
                .sessionManagement(c -> c.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(c -> c
                        .requestMatchers("/actuator/health", "/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**",
                                "/ws/staff", "/api/v1/auth/login", "/api/v1/auth/wx-login", "/api/v1/auth/refresh").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/dev/integration").permitAll()
                        .requestMatchers("/api/v1/auth/ws-ticket").hasRole("STAFF")
                        .requestMatchers("/api/v1/auth/accounts/**").hasAnyRole("STAFF", "ADMIN")
                        .requestMatchers("/api/v1/auth/**").authenticated()
                        .requestMatchers("/api/v1/customer/**", "/api/v1/dev/**").hasRole("CUSTOMER")
                        .requestMatchers(HttpMethod.GET, "/api/v1/staff/tables", "/api/v1/staff/reservations")
                            .hasAnyRole("ADMIN", "STAFF")
                        .requestMatchers("/api/v1/staff/**").hasRole("STAFF")
                        .requestMatchers("/api/v1/admin/**").hasRole("ADMIN")
                        .anyRequest().denyAll())
                .exceptionHandling(c -> c
                        .authenticationEntryPoint((req, res, e) -> reject(res, 401, "AUTH_TOKEN_INVALID", "请重新登录"))
                        .accessDeniedHandler((req, res, e) -> reject(res, 403, "FORBIDDEN", "无操作权限")))
                .addFilterBefore(new OncePerRequestFilter() {
                    @Override
                    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                                    FilterChain chain) throws ServletException, IOException {
                        try (var trace = MDC.putCloseable("traceId", UUID.randomUUID().toString())) {
                            try {
                                authenticate(request.getHeader("Authorization"));
                            } catch (org.springframework.dao.DataAccessException unavailable) {
                                reject(response, 503, "ACCOUNT_UNAVAILABLE", "账号服务暂时不可用，请稍后重试");
                                return;
                            }
                            chain.doFilter(request, response);
                        }
                    }
                }, UsernamePasswordAuthenticationFilter.class).build();
    }

    private void authenticate(String bearer) {
        if (bearer == null || !bearer.startsWith("Bearer ")) return;
        try {
            var user = tokens.verify(bearer.substring(7));
            var role = new SimpleGrantedAuthority("ROLE_" + user.role());
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(user, null, List.of(role)));
        } catch (JwtException | IllegalArgumentException invalid) {
            SecurityContextHolder.clearContext();
        }
    }

    private void reject(HttpServletResponse response, int status, String code, String message) throws IOException {
        response.setContentType("application/json;charset=UTF-8");
        response.setStatus(status);
        json.writeValue(response.getOutputStream(), Api.error(code, message));
    }
}
