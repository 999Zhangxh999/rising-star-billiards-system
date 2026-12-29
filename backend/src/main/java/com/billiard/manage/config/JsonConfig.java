package com.billiard.manage.config;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.SerializerProvider;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import org.springframework.boot.autoconfigure.jackson.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.*;

@Configuration
class JsonConfig {
    @Bean
    Jackson2ObjectMapperBuilderCustomizer formats() {
        return builder -> {
            builder.serializerByType(BigDecimal.class, new JsonSerializer<BigDecimal>() {
                @Override
                public void serialize(BigDecimal amount, JsonGenerator gen, SerializerProvider provider) throws IOException {
                    gen.writeString(amount.toPlainString());
                }
            });
            builder.serializerByType(LocalDateTime.class, new JsonSerializer<LocalDateTime>() {
                @Override
                public void serialize(LocalDateTime time, JsonGenerator gen, SerializerProvider provider) throws IOException {
                    gen.writeString(time.atZone(ZoneId.of("Asia/Shanghai")).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME));
                }
            });
        };
    }
}
