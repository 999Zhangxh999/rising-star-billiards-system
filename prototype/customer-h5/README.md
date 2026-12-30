# 明日之星顾客 H5

本目录提供顾客网页与本机 API 转发。业务、权限、定时任务和订单持久化由 Spring Boot 统一处理。SQLite 演示服务已经移除。

- 完整运行见 [MySQL 联动指南](../../docs/live.md)。默认访问 http://127.0.0.1:8787/ 。
- 单独启动时，先运行 MySQL 版后端，在本目录执行 npm start。API_ORIGIN 默认指向 http://127.0.0.1:18080 ，只接受本机回环地址。
- 本目录执行 npm test 验证接口转发、权限边界及后端失联。静态资源在 public，启动入口在 src/index.js。
- 仅供本地联调。查看[业务规则](../../docs/业务规则.md)和[页面说明](../../docs/customer-portal-ui.md)。
