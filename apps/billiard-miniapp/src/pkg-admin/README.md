# C · 老板工作台

入口为 [pages/home/index.tsx](pages/home/index.tsx)。本目录独立维护页面、样式和 `routes.json`，请求统一走公共请求层 `api.admin`，不改 A 顾客分包、公共登录和共享层。

## 页面与能力

共 9 个分包页面，三 Tab「经营 / 球台 / 管理」由分包内 `AdminTabs` 实现（微信原生 tabBar 只能指向主包页面）：

| 页面 | 用途 |
| --- | --- |
| `home` | 营业日选择、本营业收入大数字、团购表面合计/在台数/有效预约数实时指标、收入构成横条、各入口 |
| `ledger` | 账目分页、营业日/球台/渠道筛选、团购实收编辑、已日结错账更正、CSV 导出（跟随筛选） |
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

## 最近一次验收（2026-12-29 21:37）

- 全仓 `typecheck` 通过；Vitest 7 个文件 29/29 通过（新增 `table-fees.test.ts` 3 项、`table-map.test.ts` 2 项、渠道筛选与导出文件名各 1 项）。
- Taro `build --type weapp` 编译成功（8.02s），`dist/pkg-admin/pages` 含 9 页，`dist/common.js` 注入 `http://127.0.0.1:8080`；首页产物含 `groupFace` / `occupiedCount` / `activeBookingCount` 与「团购表面合计 / 在台数 / 有效预约数」文案。构建需带 `TARO_DISABLE_TELEMETRY=1`，否则遥测检查可能挂起。
- 后端 `mvn verify` 14/14 通过（`BUILD SUCCESS`）。
- 共享客户端 `api.admin` 直连 8080 新版沙盒端到端 28/28 通过（S14 暂停/停用/409、S21 未日结拒绝、原日更正、幂等重放、版本冲突、越权 403、渠道与按台汇总一致）。
- 三项 PRD 缺口与首页实时指标专项端到端 20/20 通过：渠道筛选条数合计与全量账目一致、台费合计 = 常规实收 + 团购平台显示价且营业收入取服务端 breakdown、11 张球台坐标 0–100 且互不重叠、四类业务状态与停用图例一一对应、`overview.groupFace` 等于全部团购平台显示价之和、在台数与有效预约数为合法整数且不超过球台总数/在台数、首页源码直接绑定三项字段（验收第 4 步可在首页直接核对表面合计 +55、实收不变、待确认 +1）。
- 吧台网页 `127.0.0.1:5173` 返回 200，`/api/v1/auth/login` 代理到 8080 登录成功；后端 `127.0.0.1:8080` 与内网 `10.69.87.58:8080` 健康检查均 `UP`。
- H2 文件库持久化实测：重启前后营业日、球台 11 张、更正审计记录完全一致。
