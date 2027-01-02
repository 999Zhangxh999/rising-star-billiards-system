# 明日之星台球厅系统 · Rising Star

**开始使用**　[业务规则](docs/业务规则.md) · [MySQL 一键联调](docs/live.md) · [顾客 H5](docs/customer-portal-ui.md)

[ABC 三端联调和接口变更](docs/integration-v9.md) · [MySQL 迁移路径和备份](docs/mysql.md) · 首次升级请先备份，两个 V5/V6 历史均支持。

仓库名为 `rising-star-billiards-system`，当前三端界面与后端门店名统一为「明日之星台球俱乐部」；老板端使用矢量 Canvas 绘制球台图并显示实时台态。

单店台球厅经营系统第一版开发骨架。三端共用一套 REST 接口。吧台用 React Web，顾客与老板使用同一个 Taro 微信小程序的两个独立分包。当前仅供内部联调，所有押金均为模拟交易。

## 四人从哪里开始

新成员先读 [ABC 分工与开发指南](ABC开发指南.md)，包含目录图、VS Code 配置、运行方式、GitHub 协作和 AI 开发示例。

| 负责人 | 开发目录 | 已有入口 |
| --- | --- | --- |
| A · 顾客小程序 | [pkg-customer](apps/billiard-miniapp/src/pkg-customer/README.md) | 选台、姓名、模拟押金、取消、预约状态 |
| B · 营业员吧台 | [billiard-web](apps/billiard-web/README.md) | 登录、打卡、台态、实时预约、开关台、收班 |
| C · 老板小程序 | [pkg-admin](apps/billiard-miniapp/src/pkg-admin/README.md) | 经营概览、最近营业日团购实收、押金设置 |
| 项目发起人 | [后端](backend/README.md) · [共享客户端](packages/api/src/index.ts) · [基础设施](infra/) | 公共小程序入口、接口契约、数据库、部署、测试和其他工作 |

A 和 C 分别维护分包里的 `routes.json`。构建脚本自动合并两份路由。B 的页面路由和组件独立开发。只有发起人需要维护根依赖、公共请求层和迁移文件。参见[协作约定](CONTRIBUTING.md)。

## 在 Windows 上启动

使用 Docker Desktop、JDK 21、Maven 3.9、Node.js 22、pnpm 10.30.1。首次在仓库根目录安装依赖。之后每天打开 Docker Desktop，在 CMD 执行第二条命令即可。

~~~bat
pnpm install --frozen-lockfile
scripts\start-all.cmd
~~~

1. 打开 [吧台](http://127.0.0.1:5174/)，staff01 登录后打卡开班，保持页面「实时同步」。线上预约限北京时间 10:00–24:00，未收班时次日 10:00 自动切换营业日。
2. 打开 [顾客 H5](http://127.0.0.1:8787/) 或微信开发者工具导入 apps/billiard-miniapp，以 1234 或 5678 预约并模拟支付。
3. 从吧台预约单开台，结账手工填实收。小程序选择老板工作台 admin01，刷新原营业日核对账目。初始密码见本机 .env.local 的 STAFF_PASSWORD 和 ADMIN_PASSWORD。
4. 执行 scripts\start-all.cmd -CheckOnly 核对连接，scripts\stop-all.cmd 停止本启动器拉起的应用进程。保留数据库卷。

[Swagger](http://127.0.0.1:18080/swagger-ui.html) · [健康检查](http://127.0.0.1:18080/actuator/health) · [接口说明](docs/api.md) · [联合验收](docs/acceptance.md)

顾客 H5 只通过 Spring Boot 访问 MySQL。数据库默认映射到本机 13306，可在 .env.local 配置 STAR_MYSQL_PORT。H2 沙盒仅作临时测试，手工运行 scripts/start-sandbox.ps1，与以上联调流程分开。

### 全容器模式

Docker Desktop 正常运行后，先停止临时后端，避免 8080 端口冲突。首次启动生成私有环境文件。本机若已存在则直接使用。首次初始化时密码分别取 `STAFF_PASSWORD` 和 `ADMIN_PASSWORD`，后续从数据库读取 BCrypt 密码哈希。

```powershell
if (!(Test-Path -LiteralPath .env.local)) { ./scripts/init-dev.ps1 }
docker compose --env-file .env.local -f infra/compose.yaml up -d --build
docker compose --env-file .env.local -f infra/compose.yaml ps
```

吧台访问 [localhost:8088](http://localhost:8088)，API 仍用 8080。MySQL 8 和 Redis 7 仅在 Docker 内网可见。停止用 `docker compose --env-file .env.local -f infra/compose.yaml down`，保留 MySQL 数据卷。此 Compose 使用 dev 模拟交易，仅绑定本机，不用于公网营业。

## 提交前验证

```powershell
./scripts/verify.ps1
```

对应的独立命令为 `mvn -f backend/pom.xml verify`、`pnpm typecheck`、`pnpm test`、`pnpm build:web`、`pnpm build:weapp`。GitHub Actions 模板在 [check.yml](.github/workflows/check.yml)。团队从 [GitHub develop 分支](https://github.com/999Zhangxh999/rising-star-billiards-system/tree/develop) 拉取工程，功能分支通过 PR 合回 develop。

首版未接入真实微信登录、支付或退款，未接入美团、抖音验券或普通消费自动收款。开发账号和模拟支付路由受环境限制。上线前请先查看[未完成事项](docs/progress.md)。
