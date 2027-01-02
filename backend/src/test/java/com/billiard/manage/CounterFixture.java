package com.billiard.manage;

import com.billiard.manage.common.Store;

final class CounterFixture {
    static org.springframework.web.socket.WebSocketSession connection(String ticket) {
        var session = org.mockito.Mockito.mock(org.springframework.web.socket.WebSocketSession.class);
        org.mockito.Mockito.when(session.getAttributes()).thenReturn(new java.util.HashMap<>());
        org.mockito.Mockito.when(session.getUri()).thenReturn(java.net.URI.create("ws://localhost/ws/staff?ticket=" + ticket));
        org.mockito.Mockito.when(session.getId()).thenReturn(Store.id());
        org.mockito.Mockito.when(session.isOpen()).thenReturn(true);
        return session;
    }
}
