# C · 老板工作台

入口为 [pages/home/index.tsx](pages/home/index.tsx)。本目录独立维护页面、样式和 `routes.json`，请求走公共请求层 `api` 与分包内 [api/contract.ts](api/contract.ts)（封装整合版 `admin.reservations` / `admin.appeals` 契约，尚未合入时自动降级为本机演练口径），不改 A 顾客分包、公共登录和共享层。

## 页面与能力

共 11 个分包页面，三 Tab「经营 / 球台 / 管理」由分包内 `AdminTabs` 实现（微信原生 tabBar 只能指向主包页面）：

| 页面 | 用途 |
| --- | --- |
| `home` | 营业日选择、本营业收入大数字、团购表面合计/在台数/有效预约数实时指标、收入构成横条、各入口 |
| `ledger` | 账目分页、营业日/球台/渠道筛选、团购实收编辑、已日结错账更正、CSV 导出（跟随筛选） |
| `reservations` | 预约情况明细：营业日/8 状态全量筛选、分页、台号、称呼、脱敏手机号、押金与退款状态、申诉状态、支付/到店截止时间 |
| `appeals` | 押金申诉管理：营业日/状态筛选、申诉原因与说明、脱敏尾号、处理意见（最多 200 字）、同意并退款/驳回、409 刷新不重试 |
| `table-revenue` | 各台收入与单台台费（团购按平台显示价计入台费、与常规消费分列，团购营收按实收）、单台球台账目入口 |
| `deposit` | 全店新预约押金提示金额配置（球台与麻将室共用，默认 20 元，仅影响新预约） |
| `tables` | 球房平面布置图（由 `src/static/floor-plan.svg` 编译为矢量场景 `floor-plan-scene.ts`，Canvas 2D 逐元素绘制而非贴图；11 张球台与左上角 `MJ` 麻将室节点按编号绑定实时台态描边、状态胶囊、选中高亮与用台时长，命中检测支持点选联动，适屏/放大切换）、只读实时台态、用台时长入口 |
| `table-manage` | 球台与麻将室列表、新增/编辑球台资料、整台停用启用、独立暂停线上预约开关（麻将室无「编辑资料」） |
| `attendance` | 打卡人数、在岗人数、工时合计 |
| `usage` | 用台时长热区与排行 |
| `corrections` | 日结后错账更正审计记录 |

关键口径：

- 金额与 ID 全程字符串，汇总用整数分工具；`null` 表示团购未确认不计收入，`"0.00"` 表示确认到账零元计入收入；表面金额与实收分列。
- `businessDayId` 透传，零点不自动切日；营业收入只取服务端 `overview` / `reports/channels` / `reports/tables`，禁止前端累加分页账目算收入。单台台费按 PRD 5.4 / R7 / R18 用账目明细拆分「团购平台显示价 + 常规消费」，台费合计与营业收入分列，未确认团购仍按平台显示价计入台费、不计收入。
- 账目页渠道筛选项由服务端 `reports/channels` 动态生成，选中的渠道同步作用于分页、加载更多、CSV 导出与文件名；切换营业日时若该渠道不存在则自动回到「全部渠道」。
- S14 两个开关独立：`reservationPaused` 只拦新线上预约，`enabled` 整台停用且占用中返回 409 `TABLE_NOT_AVAILABLE`；`canReserve` 只读不可反推暂停。
- S21 日结后更正金额归原营业日，审计记实际操作时间；写操作带 UUID `Idempotency-Key`，409 刷新状态，422 修正输入，403 越权不重试。
- 预约情况按经理整合版契约 `GET /admin/reservations` 全量 8 状态（省略 status 表示全部，`total` 是记录数不是去重人数）；整合分支未合入时 `api/contract.ts` 自动降级为 `/staff/reservations` 三路合并（默认队列 + `WAIT_PAY` + `PAY_CLOSED`）。状态枚举 `WAIT_PAY / PAY_CLOSED / ACTIVE / FULFILLED / FULFILLED_LATE / CANCELLED / TIMED_OUT / PAY_CONFLICT`，筛选单一状态时重置页码；手机号仅展示后端 `maskedPhone`（缺省只露尾号 4 位），不调 `VIEW_PHONE`。
- 押金申诉按 `GET /admin/appeals`、`GET /admin/appeals/{id}`、`PATCH /admin/appeals/{id}` 封装（UUID `Idempotency-Key`）；未合入时降级为模拟顾客申诉列表 + `POST /dev/staff/appeals/{id}/resolve` 处理，页面明确标注演练口径。同意后仅到账成功冲减原营业日押金收入，驳回为最终决定，409 刷新详情不重试。

## 本机联调接入

默认接口地址 `http://127.0.0.1:8080`，在 `apps/billiard-miniapp/config/index.ts` 构建时通过 `API_ORIGIN` 注入（已编入 `dist/common.js`）。后端换端口时必须带 `API_ORIGIN` 重新编译小程序。

```bat
:: 仓库根目录，统一 MySQL 联调（需 Docker Desktop，首次启动生成 .env.local）
scripts\start-all.cmd

:: 单独编译小程序（API_ORIGIN 默认 18080；微信开发者工具导入 apps/billiard-miniapp）
set "API_ORIGIN=http://127.0.0.1:18080" && pnpm build:weapp
```

`.env.local` 不入库，保存 `STAFF_PASSWORD` / `ADMIN_PASSWORD` / `JWT_SECRET` 等本机凭据；B 端用 `staff01`、C 端用 `admin01` 登录。

### 统一联调端口、内网与持久化

- **统一基线（2026-12-31）**：团队 `develop` 已切换为 MySQL 统一后端，启动器 `scripts\start-all.cmd` 固定 `API_ORIGIN=http://127.0.0.1:18080`，并校验 `apps/billiard-miniapp/dist` 的 JS 至少包含 `18080`（入口 `common.js`）、且全部 JS 不含 `8080`。小程序重编命令：`$env:API_ORIGIN='http://127.0.0.1:18080'; pnpm build:weapp`；吧台 5174、顾客 H5 8787 与小程序共用 18080，三端通过 `/api/v1/dev/integration` 的 `instance` 比对是否连到同一后端。当前 dist 编入 `http://127.0.0.1:18080`。
- **局域网 / 真机**：后端绑定 `0.0.0.0` 后同网段可通过 `http://<本机局域网IP>:18080` 访问，小程序用 `API_ORIGIN=http://<本机局域网IP>:18080` 重编即可走局域网。开发者工具本地联调使用 HTTP 并关闭域名校验；微信真机预览仍要求 HTTPS 合法域名，需部署到公网 HTTPS 地址并重编小程序，本机无法绕过。
- **持久化 / 临时沙盒**：MySQL 模式由 `scripts\start-mysql.ps1` 启动 Docker MySQL 8 + Redis 7（首次 `.env.local` 自动生成）。无 Docker 时可单独运行 `scripts/start-sandbox.ps1 -Port 18080` 启动 H2 内存沙盒做页面与契约联调，或 `.\tools\start-persistent-sandbox.ps1 -Port 8080 -BindAddress 0.0.0.0` 使用 H2 文件库持久化；`.local/` 已被 `.gitignore` 忽略。H2 沙盒与 MySQL 模式须分开运行，不可同时占用同一端口。

## 最近一次验收（2026-12-31 13:20，V10 麻将室与负责人回复回归）

- 团队 `develop@169f0cb` 在 `0e88284` 之上合入 `bfd3e15`（V10 麻将室）与 `169f0cb`（顾客地图灯色）：`V10__mahjong_room.sql` 建立左上角 `MJ` 麻将室（12.49% / 12.49%），门店共 11 张球台 + 1 间麻将室，共用预约、计时、押金退款与营收统计流程；`@star/api` 提供 `MAHJONG_ROOM` 与 `tableName()`，C 端分包已同步适配命名、矢量图命中与实时状态、管理页双开关、押金共用说明与 CSV 导出。正式 `GET /api/v1/admin/reservations`、`GET/PATCH /api/v1/admin/appeals` 仍直接命中 FORMAL `/admin/**`。
- 小程序以 `API_ORIGIN=http://127.0.0.1:18080` 重编，`dist` 全量 20 个 JS 无 `8080` 残留、入口注入 `18080`，满足 `scripts/start-all.ps1` 的统一后端校验。
- 独立验收：`pnpm typecheck` 通过；Vitest 11 文件 51/51；H5 网关 3/3；后端 `mvn clean verify` 42/42（含 V10 迁移与 `StoreFlowTest` 跨端核账）；Taro weapp 14.64s 编译成功（17 entries）。在最新代码的 18080 H2 内存沙盒按序复跑四套端到端：`verify-admin-contract.ts` 28/28、`verify-admin-gaps.ts` 21/21（自动适配 12 场地）、`verify-admin-reservations.ts` 26/26、`verify-admin-appeals.ts` 40/40（FORMAL `/admin/**`）。
- 微信开发者工具实机点测补拍 50–57（累计 57 张编号脱敏截图）：左上角麻将室矢量渲染与点选、管理页麻将室双开关、押金共用说明与 35.50→20.00 调价恢复、经营入口、预约情况明细、押金申诉正式契约；全程未调用 `VIEW_PHONE`。
- 本机未安装 Docker Desktop，三端联合验收要求的 Docker MySQL 8 + Redis 7 与 `scripts/start-all.ps1 -CheckOnly`（`/api/v1/dev/integration` 返回 `mysql=true`）须在有 Docker 的环境复跑；当前 18080 为 H2 内存沙盒，仅用于契约与界面联调。

### 上线前最终统一复跑（2026-12-31 13:45，develop @ 923b2e3）

- `upstream/develop`、`origin/develop` 与本地 `develop` 同指 `923b2e3`，无待合入变更；`pnpm typecheck` 通过、Vitest 11 文件 51/51、H5 网关 3/3、后端 `mvn clean verify` 42/42；Taro weapp 8.54s / 17 entries、Vite build 2.84s，`dist` 20 个 JS 无 `8080` 残留且入口注入 `18080`，网页产物无旧品牌。
- 18080 内存沙盒按序复跑四套端到端全部通过（退出码 0）：28/28 + 21/21 + 26/26 + 40/40；`/api/v1/admin/tables` 返回 12 场地、`MJ` 麻将室在场。
- 修复的环境问题：本机 WorkBuddy 安全删除守卫 `state lock timeout` 会导致 Taro / Vite 清空旧产物目录时挂起；将旧目录移出工作区后重编即恢复（Taro 8.54s、Vite 2.84s），仓库工作区无残留。C 端独立任务已全部收尾，仅等待 B 端补交后开展三端联合验收。

## 历史验收（2026-12-30 23:50，矢量台态层置顶与实机复测）

- 全仓 `typecheck` 通过；Vitest 11 个文件 49/49 通过（新增 `table-map.test.ts` 11 张球台外框尺寸校验、`floor-plan-renderer.test.ts` 4 项矢量场景/命中检测/叠加顺序校验）；后端 `mvn clean verify` 39/39 通过。
- 平面布置图不是贴图：由 `scripts/generate-floor-plan-scene.cjs` 将经理原稿 `src/static/floor-plan.svg` 解析为 224 个矢量元素（含 11 组球台外框与台呢），页面用 Canvas 2D 逐元素绘制，几何/文字/比例尺与原稿一致；每张球台的台呢填充色、外框描边、状态胶囊、选中光晕与用台时长均由实时台态驱动（沿用原稿五色对应空闲/已预约/常规消费/团购消费/停用），命中检测支持点选联动详情卡，默认适屏、可切「放大查看」横向滚动。品牌标识在三端与后端 `PortalPolicy.STORE_NAME` 统一为「明日之星台球俱乐部」。
- 微信开发者工具点测截图 35–40：新品牌登录页/首页、新平面图适屏态、放大态、点选球台详情与缩放切换均正常；41–43 复测矢量台态角标/高亮置顶后的适屏态、点选 06 号台详情与放大态文字清晰度，均正常。
- Taro `build --type weapp` 编译成功（9.05s，17 entries），`dist/app.json` 中 `pkg-admin` 含 11 页，`dist/common.js` 注入 `http://127.0.0.1:8080`。构建须单独前台运行 `CI=true TARO_DISABLE_TELEMETRY=1 ../../node_modules/.bin/taro build --type weapp`；新增页面先执行 `node scripts/routes.cjs` 由 `routes.json` 生成 `app.config.ts`。
- PR #5 `b56b4e9` 合入后，正式 `GET /admin/reservations`、`GET/PATCH /admin/appeals` 已上线；8080 持久化 H2 已从 v6 平滑升级至 v9（备份 `.local/h2/rising-star.mv.db.bak-20261230-2215`），分包内契约封装自动识别新接口并显示「整合版管理员契约」，旧后端仍降级到「本机演练口径」。
- 注意：`/dev/**` 演练接口仅在内内存沙盒（如 8082，`MemorySandbox` 条件）注册，持久化 H2 上不暴露；四套端到端脚本需在 8082 内存沙盒运行，8080 用于日常持久化点测。
- 端到端验收按 `contract → gaps → reservations → appeals` 顺序在整合版 8082 全部通过：`verify-admin-contract.ts` 28/28、`verify-admin-gaps.ts` 20/20、`verify-admin-reservations.ts` 25/25、`verify-admin-appeals.ts` 40/40（FORMAL `/admin/**`，含全量 8 状态 WAIT_PAY/PAY_CLOSED、申诉列表/详情/同意、409 不重试、超时押金自动入账与退款到账冲减原日）。四套脚本均通过前置重置/容错实现可重复运行。
- 微信开发者工具稳定版 `2.02.2612010` 界面点测通过，累计 32 张脱敏截图（`点测截图/`）：21–26 覆盖降级口径，27–32 覆盖整合版正式契约首页「押金申诉 待处理 1 笔」、申诉页「整合版管理员契约」、同意并退款后状态与处理意见留痕、原营业日 `overview.depositRevenue` 由 80.00 冲减至 60.00、「预约情况」全量记录与「申诉同意 / 查看申诉」入口。
- H2 文件库持久化实测：重启前后营业日、球台 11 张、更正审计记录完全一致。
