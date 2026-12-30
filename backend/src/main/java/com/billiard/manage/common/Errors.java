package com.billiard.manage.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
public class Errors {
    private static final Logger LOG = LoggerFactory.getLogger(Errors.class);

    @ExceptionHandler(BusinessError.class)
    ResponseEntity<Api<Object>> business(BusinessError e) {
        LOG.info("Request rejected: {}", e.code);
        return ResponseEntity.status(e.status).body(Api.failure(e.code, e.getMessage(), e.data));
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<Api<Void>> conflict() {
        return ResponseEntity.status(409).body(Api.error("VERSION_CONFLICT", "数据已变更或编号重复，请刷新"));
    }

    @ExceptionHandler(org.springframework.data.redis.RedisConnectionFailureException.class)
    ResponseEntity<Api<Void>> cacheUnavailable() {
        return ResponseEntity.status(503).body(Api.error("SESSION_UNAVAILABLE", "登录服务暂时不可用，请稍后重试"));
    }

    @ExceptionHandler(org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class)
    ResponseEntity<Api<Void>> invalidFilter() {
        return ResponseEntity.badRequest().body(Api.error("BAD_REQUEST", "请检查筛选值和参数类型"));
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Api<Void>> unexpected(Exception e) {
        if (e instanceof ErrorResponse error) {
            return ResponseEntity.status(error.getStatusCode()).body(Api.error("BAD_REQUEST", "请检查路径和请求参数"));
        }
        if (e instanceof org.springframework.http.converter.HttpMessageNotReadableException) {
            return ResponseEntity.badRequest().body(Api.error("BAD_REQUEST", "请求格式有误"));
        }
        LOG.error("Unhandled request error: {}", e.getClass().getName(), e);
        return ResponseEntity.internalServerError().body(Api.error("INTERNAL_ERROR", "服务异常，请提供追踪号"));
    }
}
