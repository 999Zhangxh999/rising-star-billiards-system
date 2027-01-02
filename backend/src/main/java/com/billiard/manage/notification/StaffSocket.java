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
    private final Map<String, WebSocketSession> sessions = new ConcurrentHashMap<>();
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
                session.getAttributes().put("account", user);
                sessions.put(session.getId(), new ConcurrentWebSocketSessionDecorator(session, 2000, 65536));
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

    @TransactionalEventListener
    public void notifyStaff(BookingService.Created data) {
        var event = Map.of("eventId", Store.id(), "type", "RESERVATION_CREATED", "occurredAt", store.now(), "data", data);
        sessions.forEach((id, session) -> {
            try {
                var account = (TokenService.User) session.getAttributes().get("account");
                if (!tokens.current(account)) {
                    sessions.remove(id);
                    session.close(CloseStatus.POLICY_VIOLATION);
                    return;
                }
                session.sendMessage(new TextMessage(json.writeValueAsString(event)));
            } catch (IOException | IllegalStateException e) {
                sessions.remove(id);
            }
        });
    }
}
