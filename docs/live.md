# MySQL 联动运行指南

[业务规则](业务规则.md) · [账单核对与备份](mysql.md) · [三端验收](integration-v9.md)

Windows 本机联调采用 Spring Boot、MySQL 8、Redis 7。浏览器和小程序只访问 API。顾客 H5 直接复用顾客接口。旧 SQLite 代码已移除，不自动导入历史演示记录。H2 仅用于单独测试。

## 首次安装

安装 Docker Desktop、JDK 21、Maven 3.9、Node.js 22、pnpm 10.30.1 和微信开发者工具。已有仓库只需在保存本地工作后更新 develop。新成员在 CMD 执行下列命令。

~~~bat
git clone --branch develop https://github.com/999Zhangxh999/rising-star-billiards-system.git
cd rising-star-billiards-system
pnpm install --frozen-lockfile
~~~

## 每日启动

1. 打开 Docker Desktop，等待引擎运行。在包含 package.json 和 scripts 的仓库根目录打开 CMD。
2. 执行下列第一条命令。它会按需启动数据库、缓存、API、吧台和顾客 H5，并编译小程序。首次会创建私有配置 .env.local。看到 Shared MySQL backend verified 后可以使用。第二条仅检查，第三条仅在需要停服时用。

~~~bat
scripts\start-all.cmd
scripts\start-all.cmd -CheckOnly
scripts\stop-all.cmd
~~~

PowerShell 中在命令开头加 .\ 。启动器复用已经连接到同一后端的服务，发现端口被其他服务占用会提示退出。已有项目 Taro 监听时复用其输出。停止脚本只停由此启动器拉起且进程信息一致的应用，保留 Docker、数据卷、手工开启的进程和编译监听。更新源代码后请先停服再启动。在有正在提交的订单时不要停服。

| 入口 | 用法 |
|---|---|
| [吧台](http://127.0.0.1:5174/) | staff01 登录，密码为本机 .env.local 中 STAFF_PASSWORD 的初始值。点“上班打卡并开班” |
| [顾客 H5](http://127.0.0.1:8787/) | 切换 1234 或 5678，进入地图，选空闲台，同意规则并模拟付款 |
| 微信开发者工具 | 导入 apps/billiard-miniapp，点击编译。顾客输入 1234 或 5678。老板入口用户名固定为 admin01，初始密码取 ADMIN_PASSWORD |
| [Swagger](http://127.0.0.1:18080/swagger-ui.html) | 调试与查验接口。先登录再用 accessToken 授权，不要向他人分享令牌 |
| [健康检查](http://127.0.0.1:18080/actuator/health) | 正常返回 UP，若失败先查 Docker 的 MySQL 和 Redis |
| [联调检查](http://127.0.0.1:18080/api/v1/dev/integration) | mysql 应为 true。5174、8787 的同路径应与 18080 返回相同 instance。实例重启会更换标识 |
| VS Code 数据库 | MySQL 主机 127.0.0.1，端口取 STAR_MYSQL_PORT，未配置默认 13306。库名和用户均为 rising_star，密码为 DB_PASSWORD |

密码只在创建账号时写入，已有账号以数据库为准。请勿分享 .env.local、令牌、数据库转储或含实名信息的截图。开发工具仅本机调试时允许访问本地 HTTP。微信真机仍需 HTTPS 域名和部署环境。不同电脑各自的 127.0.0.1 不共享数据。

## 验证一笔订单

在测试库记录老板概览初值。在北京时间 10:00–24:00 内由吧台打卡，保持工作台显示「实时同步」，再从顾客 H5 选择 03 号台或其他空闲台，下单后刷新并继续模拟付款。吧台核对尾号，从原预约点“到店开台”，确认常规消费。顾客票根约 5 秒内更新。关台输入 138.50 后，老板刷新同一营业日，常规实收与总实收各增加 138.50。押金退款不增加营收。状态细节以订单接口为准。测试订单也会持久化，请勿在业务库练习。

在 VS Code 运行下方只读查询，可按同一个 booking_id 对齐四张表。未付或未到店时右侧列可为空。

~~~sql
SELECT b.id AS booking_id, b.business_day_id, b.status AS booking_state,
       p.status AS payment_state, r.status AS refund_state,
       o.id AS consumption_id, o.actual_amount, o.ended_at
FROM booking b
LEFT JOIN payment_order p ON p.booking_id = b.id
LEFT JOIN refund_order r ON r.booking_id = b.id
LEFT JOIN consumption_order o ON o.booking_id = b.id
ORDER BY b.created_at DESC LIMIT 20;
~~~

## 开发与排错

- 小程序持续编译可在单独 CMD 先运行 `set "API_ORIGIN=http://127.0.0.1:18080"`，再运行 pnpm dev:weapp。切换服务时重新编译并登录。若只调网页，用 scripts\start-all.cmd -SkipMini。
- 后端首次启动下载依赖较慢，超时可查看 .local\launch 下 backend、counter、customer 的 .log 和 .err 文件。旧沙盒或旧 H5 占用端口时，先停旧进程。
- 数据库端口 bind 失败时，在根目录 .env.local 加一行 STAR_MYSQL_PORT=23306，选择本机未占用且未被 Windows 保留的端口。重启统一脚本，数据库插件也改成同一端口。不要删除数据卷。
- 顾客看到休息中时，先检查是否处于北京时间 10:00–24:00、吧台是否已打卡且显示「实时同步」。关闭最后一个吧台页面会暂停新预约，断网最多约 30 秒后生效。营业日如未手动结束，次日上午 10:00 自动切换，在用订单保持计时并归原营业日。禁止通过拨钟绕过营业时间。切换环境后重新登录。
- 备份可在 PowerShell 运行 .\scripts\backup-mysql.ps1。结果在 .local\backups。冷备、异机保存和定期恢复演练仍需单独安排。
- 本机 H5 只提供静态文件、顾客 API、开发登录、模拟支付和连接检查。无法代替员工开台、清库、拨钟或执行老板操作。MySQL 不可用时拒绝业务请求。真实微信与资金能力尚未上线。
