# 后端开发入口

Java 21、Spring Boot 3.5、Spring Security、JJWT、MyBatis-Plus、Flyway、MySQL 8、Redis 7。单店模块化单体，源码根包为 `com.billiard.manage`。SQL 通过 MyBatis 的注解 Mapper 显式声明。

| 模块 | 责任 |
| --- | --- |
| common / config | 响应格式、异常、金额、北京时间、事务、审计、请求幂等、安全规则 |
| auth | 开发账户、模拟微信身份、JWT、刷新凭据、登录限流 |
| businessday | 打卡、开班、收班三项确认、考勤 |
| table | 台态、坐标、预约开关、占用与释放 |
| booking / payment | 待支付、支付结果、预约状态迁移、押金与退款 |
| consumption | 现场开关台、团购倒计时、金额更正 |
| statistics | 营业日总账、渠道与球台实收、使用时长 |
| job / notification | 过期扫描、事务提交后 WebSocket 通知 |

## 开发约束

1. Controller 接收请求并通过 `Store.write` 进入事务。跨模块调用服务，Mapper 限包内访问。任务通过 `Store.maintenance` 使用相同的门店行锁。生产网络支付不能放进此锁内。
2. 所有业务时刻从 `Store.now()` 取。预约日窗口和营业日归属分别计算。请勿在页面或定时任务里按当前日期推断消费归属。
3. 金额以字符串传输，后端 `BigDecimal`，SQL `DECIMAL(8,2)`。团购实收为空表示未确认，明确的 0 是有效金额。更正写 `audit_log`。
4. 每项状态变更补正常、拒绝、重复提交及失败回滚测试。重点参考 [StoreFlowTest](src/test/java/com/billiard/manage/StoreFlowTest.java)。
5. 正常开发用 `dev` 与独立 MySQL/Redis。`SandboxApplication`、H2 和临时缓存仅在测试类路径下可用。生产配置缺真实网关时启动将失败。

## 测试

默认 `mvn -f backend/pom.xml verify` 在内存库中执行。若需 MySQL 对照验证，只允许为测试单独创建空库 `rising_star_ephemeral_test`，设置进程级 `SPRING_DATASOURCE_URL`、`SPRING_DATASOURCE_USERNAME`、`SPRING_DATASOURCE_PASSWORD` 后运行 `mvn -f backend/pom.xml test -Dtest=StoreFlowTest`。每项测试都会清空该测试库中的业务记录，请勿指向任何共享库。
