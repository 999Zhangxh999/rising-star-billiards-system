package com.billiard.manage.notification;

import com.billiard.manage.auth.TokenService;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.*;
import org.springframework.web.util.UriComponentsBuilder;

@Configuration
@EnableWebSocket
public class StaffSocket extends TextWebSocketHandler implements WebSocketConfigurer {
    private static final long TIMEOUT = java.time.Duration.ofSeconds(30).toNanos();

    private static final class Connection {
        final WebSocketSession socket;
        final TokenService.User account;
        volatile long lastPong = System.nanoTime();

        Connection(WebSocketSession raw, TokenService.User account) {
            socket = new ConcurrentWebSocketSessionDecorator(raw, 2000, 65536);
            this.account = account;
        }

        boolean alive() {
            return socket.isOpen() && System.nanoTime() - lastPong < TIMEOUT;
        }
    }

    private final Map<String, Connection> sessions = new ConcurrentHashMap<>();
    private final TokenService tokens;
    private final ObjectMapper json;
    private final Store store;

    public StaffSocket(TokenService tokens, ObjectMapper json, Store store) {
        this.tokens = tokens;
        this.json = json;
        this.store = store;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(this, "/ws/staff");
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws IOException {
        String ticket = UriComponentsBuilder.fromUri(session.getUri()).build().getQueryParams().getFirst("ticket");
        try {
            var user = tokens.consume("ticket", ticket);
            if ("STAFF".equals(user.role())) {
                sessions.put(session.getId(), new Connection(session, user));
                return;
            }
        } catch (org.springframework.data.redis.RedisConnectionFailureException unavailable) {
            session.close(CloseStatus.SERVER_ERROR);
            return;
        } catch (BusinessError invalid) {
            // Expired and previously consumed tickets are both rejected.
        }
        session.close(CloseStatus.POLICY_VIOLATION);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        sessions.remove(session.getId());
    }

    // Only authenticated counter connections count. A stale login or an API poll is insufficient.
    public boolean online() {
        return sessions.values().stream().anyMatch(c -> c.alive() && tokens.current(c.account));
    }

    @Override
    protected void handlePongMessage(WebSocketSession session, PongMessage message) {
        var connection = sessions.get(session.getId());
        if (connection != null) connection.lastPong = System.nanoTime();
    }

    public void heartbeat() {
        broadcast(new PingMessage());
    }

    @TransactionalEventListener
    public void notifyStaff(BookingService.Created data) {
        var event = Map.of("eventId", Store.id(), "type", "RESERVATION_CREATED", "occurredAt", store.now(), "data", data);
        try {
            broadcast(new TextMessage(json.writeValueAsString(event)));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private void broadcast(WebSocketMessage<?> message) {
        sessions.forEach((id, c) -> {
            try {
                if (c.alive() && tokens.current(c.account)) {
                    c.socket.sendMessage(message);
                    return;
                }
            } catch (IOException | IllegalStateException ignored) {
                // Drop the failed connection and let the browser reconnect with a fresh ticket.
            }
            sessions.remove(id, c);
            try {
                c.socket.close(CloseStatus.POLICY_VIOLATION);
            } catch (IOException | IllegalStateException ignored) {
                // Already disconnected.
            }
        });
    }
}
