# 明日之星台球厅系统 · Rising Star

[ABC 三端联调和接口变更](docs/integration-v9.md) · [MySQL 迁移路径和备份](docs/mysql.md) · 首次升级请先备份，两个 V5/V6 历史均支持。

仓库名为 `rising-star-billiards-system`，当前三端界面与后端门店名统一为「明日之星台球俱乐部」；老板端实时台态页的球房平面布置图与经理提供的 `台球厅平面布置图.svg` 完全一致。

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

工具基线为 JDK 21、Maven 3.9、Node 22、pnpm 10.30.1。已在本机 JDK 25 的 Java 21 编译目标及 Node 24 下验证。所有命令在仓库根目录运行。

```powershell
pnpm install --frozen-lockfile
```

**终端一，启动本地临时后端。** 不需要 Docker 或已有数据库。使用 H2 内存库和测试缓存，停止进程后数据清空。开发账号 `staff01`、`admin01` 的初始密码取自 .env.local，沙盒启动时显示。重启沙盒仍使用同一组密码。遇到 Maven 镜像问题可在命令后加 `-Settings infra/maven-central.xml` 使用 Maven Central。

```powershell
./scripts/start-sandbox.ps1
```

**终端二，启动吧台网页。** 打开 Vite 输出的本机地址，通常为 [localhost:5173](http://localhost:5173)。用 `staff01` 登录，点击“上班打卡并开班”。

```powershell
pnpm dev:web
```

**终端三，启动微信小程序编译。** 在微信开发者工具导入 `apps/billiard-miniapp`，开发配置指向 `dist/`。使用测试 AppID 或游客模式，开发者工具本地联调使用 HTTP，实际真机不能通过手机自己的 127.0.0.1 访问电脑。A 选任意四位模拟账号，C 用 `admin01` 登录。切换角色时返回登录页重新登录。

```powershell
pnpm dev:weapp
```

- 默认接口地址为 `http://127.0.0.1:8080`。可在运行各端构建前设置环境变量 `API_ORIGIN`。Web 通过 Vite 代理，小程序在构建时注入。
- [接口文档](http://127.0.0.1:8080/swagger-ui.html) · [健康检查](http://127.0.0.1:8080/actuator/health) · [请求示例与接口边界](docs/api.md)
- [五分钟验收步骤](docs/acceptance.md) · [实现进度](docs/progress.md) · [技术取舍与暂定规则](docs/decisions.md)

## MySQL 持久化联调

本机开发可在 CMD 运行 `scripts\start-mysql.cmd`。脚本启动 Docker 中的 MySQL 8 和 Redis 7，在本机运行 Spring Boot，自动执行 Flyway。数据库连接使用 127.0.0.1 的 13306 端口，库名和用户均为 `rising_star`，密码取自本地 .env.local 的 DB_PASSWORD。备份、恢复、表关系和核账 SQL 见 [MySQL 数据库方案](docs/mysql.md)。

默认端口 8080 已被沙盒占用时，可用 `scripts\start-mysql.cmd -Port 18080`。在新的 CMD 终端执行 `set "API_ORIGIN=http://127.0.0.1:18080"` 后再启动前端。切换环境后重新登录。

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
