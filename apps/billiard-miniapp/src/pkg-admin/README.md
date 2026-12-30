# C · 老板工作台

入口为 [pages/home/index.tsx](pages/home/index.tsx)。本目录独立维护页面、样式和 `routes.json`，请求统一走公共请求层 `api.admin`（「预约情况」复用已有 `api.staff.bookings`，ADMIN 具备访问权限），不改 A 顾客分包、公共登录和共享层。

## 页面与能力

共 10 个分包页面，三 Tab「经营 / 球台 / 管理」由分包内 `AdminTabs` 实现（微信原生 tabBar 只能指向主包页面）：

| 页面 | 用途 |
| --- | --- |
| `home` | 营业日选择、本营业收入大数字、团购表面合计/在台数/有效预约数实时指标、收入构成横条、各入口 |
| `ledger` | 账目分页、营业日/球台/渠道筛选、团购实收编辑、已日结错账更正、CSV 导出（跟随筛选） |
| `reservations` | 预约情况明细：营业日/状态筛选、分页、台号、称呼、脱敏手机号、押金与退款状态、支付/到店截止时间 |
| `table-revenue` | 各台收入与单台台费（团购按平台显示价计入台费、与常规消费分列，团购营收按实收）、单台球台账目入口 |
| `deposit` | 新预约押金提示金额配置（默认 20 元） |
| `tables` | 球房平面地图（按 `mapX/mapY` 摆放、四类业务状态+停用图例、点击选中联动）、只读实时台态、用台时长入口 |
| `table-manage` | 球台列表、新增/编辑/整台停用启用、独立暂停线上预约开关 |
| `attendance` | 打卡人数、在岗人数、工时合计 |
| `usage` | 用台时长热区与排行 |
| `corrections` | 日结后错账更正审计记录 |

关键口径：

- 金额与 ID 全程字符串，汇总用整数分工具；`null` 表示团购未确认不计收入，`"0.00"` 表示确认到账零元计入收入；表面金额与实收分列。
- `businessDayId` 透传，零点不自动切日；营业收入只取服务端 `overview` / `reports/channels` / `reports/tables`，禁止前端累加分页账目算收入。单台台费按 PRD 5.4 / R7 / R18 用账目明细拆分「团购平台显示价 + 常规消费」，台费合计与营业收入分列，未确认团购仍按平台显示价计入台费、不计收入。
- 账目页渠道筛选项由服务端 `reports/channels` 动态生成，选中的渠道同步作用于分页、加载更多、CSV 导出与文件名；切换营业日时若该渠道不存在则自动回到「全部渠道」。
- S14 两个开关独立：`reservationPaused` 只拦新线上预约，`enabled` 整台停用且占用中返回 409 `TABLE_NOT_AVAILABLE`；`canReserve` 只读不可反推暂停。
- S21 日结后更正金额归原营业日，审计记实际操作时间；写操作带 UUID `Idempotency-Key`，409 刷新状态，422 修正输入，403 越权不重试。
- 预约情况只读 `/staff/reservations`（`ADMIN` 与 `STAFF` 均有权，顾客 403），状态筛选首项「全部（不含待支付）」与后端默认口径一致；手机号仅展示后端 `maskedPhone`（缺省只露尾号 4 位），不调 `VIEW_PHONE` 获取完整号码；状态枚举沿用 A 端 `WAIT_PAY / PAY_CLOSED / PAY_CONFLICT / ACTIVE / FULFILLED / FULFILLED_LATE / CANCELLED / TIMED_OUT`。

## 本机联调接入

默认接口地址 `http://127.0.0.1:8080`，在 `apps/billiard-miniapp/config/index.ts` 构建时通过 `API_ORIGIN` 注入（已编入 `dist/common.js`）。后端换端口时必须带 `API_ORIGIN` 重新编译小程序。

```powershell
# 仓库根目录，首次启动会生成 .env.local 并打印 staff01 / admin01 密码
./scripts/start-sandbox.ps1 -Port 8080

# 小程序编译（微信开发者工具导入 apps/billiard-miniapp，miniprogramRoot 为 dist/）
pnpm build:weapp

# 吧台网页（Vite 代理 /api 与 /ws 到 127.0.0.1:8080，默认 5173）
pnpm dev:web
```

`.env.local` 不入库，保存 `STAFF_PASSWORD` / `ADMIN_PASSWORD` / `JWT_SECRET` 等本机凭据；B 端用 `staff01`、C 端用 `admin01` 登录。

### 端口切换、内网与持久化

- **端口切换**：后端换到 18080 时，网页设 `API_ORIGIN=http://127.0.0.1:18080`（或运行 `scripts/start-web-mysql.cmd`，网页 5174 + API 18080）；小程序必须带同一 `API_ORIGIN` 重新编译，例如 `$env:API_ORIGIN='http://127.0.0.1:18080'; pnpm build:weapp`。当前 dist 编入 `http://127.0.0.1:8080`，后端保持在 8080 无需重编。
- **局域网 / 真机**：后端绑定 `0.0.0.0` 后同网段可通过 `http://<本机局域网IP>:8080` 访问（本机为 `10.69.87.58` / `192.168.43.5`），小程序用 `API_ORIGIN=http://<本机局域网IP>:8080` 重编即可走局域网。开发者工具本地联调使用 HTTP 并关闭域名校验；微信真机预览仍要求 HTTPS 合法域名，需部署到公网 HTTPS 地址并重编小程序，本机无法绕过。
- **持久化**：Docker 不可用时可绕开内存沙盒，用 H2 文件库 `SPRING_DATASOURCE_URL='jdbc:h2:file:<repo>/.local/h2/rising-star;MODE=MySQL;DATABASE_TO_LOWER=TRUE;AUTO_SERVER=TRUE'` 启动，重启不清空数据；`.local/` 已被 `.gitignore` 忽略。工作区另备一键脚本 `tools/start-persistent-sandbox.ps1`（-Port 8080 -BindAddress 0.0.0.0）。要恢复干净演示数据，先停后端再删 `.local/h2/rising-star.*` 后重启。

## 最近一次验收（2026-12-30 20:45，团队 develop 88bea9a）

- 全仓 `typecheck` 通过；Vitest 8 个文件 35/35 通过（新增 `bookings.test.ts` 6 项，覆盖状态标签/色彩、脱敏手机号、押金与退款口径、关键时间、有效预约数）。
- Taro `build --type weapp` 编译成功（6.95s，16 entries），`dist/pkg-admin/pages` 含 10 页，`dist/common.js` 注入 `http://127.0.0.1:8080`；预约情况页产物含「预约情况 / 手机号仅展示脱敏尾号 / 到店截止 / 扣留 / 预约号」文案。构建须单独前台运行 `CI=true TARO_DISABLE_TELEMETRY=1 ../../node_modules/.bin/taro build --type weapp`，不要接 `&&` 后续命令或管道，否则可能挂起；新页面需先执行 `node scripts/routes.cjs` 由 `routes.json` 生成 `app.config.ts`。
- 后端 `mvn verify` 通过（A 端合入后 23 个测试，`BUILD SUCCESS`）；8080 持久化 H2 已执行 V5/V6 迁移，健康检查 `UP`。
- 契约端到端 `tools/verify-admin-contract.ts` 28/28 通过；三项 PRD 缺口与首页指标专项 `tools/verify-admin-gaps.ts` 20/20 通过；预约情况专项 `tools/verify-admin-reservations.ts` 25/25 通过（ADMIN 读 `/staff/reservations`、脱敏尾号、默认口径、状态/营业日筛选、分页、员工可访问、顾客 403、C 端展示函数一致性）。三套脚本共用持久化库，按 `contract → gaps → reservations` 顺序执行；`reservations` 可复用已有 ACTIVE 预约重复运行。
- 微信开发者工具稳定版 `2.02.2612010` 界面点测通过，共 20 张脱敏截图（`点测截图/`）：首页「预约情况 有效预约 1 笔」入口、明细页 01 号台待到店/脱敏手机号 `100****1234`/押金 ¥20.00 待退回、状态筛选切换与空态均正常。
- H2 文件库持久化实测：重启前后营业日、球台 11 张、更正审计记录完全一致。
