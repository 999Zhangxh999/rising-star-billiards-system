# C · 老板工作台

入口为 [pages/home/index.tsx](pages/home/index.tsx)。本目录独立维护页面、样式和 `routes.json`，请求统一走公共请求层 `api.admin`，不改 A 顾客分包、公共登录和共享层。

## 页面与能力

共 9 个分包页面，三 Tab「经营 / 球台 / 管理」由分包内 `AdminTabs` 实现（微信原生 tabBar 只能指向主包页面）：

| 页面 | 用途 |
| --- | --- |
| `home` | 营业日选择、本营业收入大数字、收入构成横条、各入口 |
| `ledger` | 账目分页、营业日/球台筛选、团购实收编辑、已日结错账更正、CSV 导出 |
| `table-revenue` | 各台收入与单台球台账目入口 |
| `deposit` | 新预约押金提示金额配置（默认 20 元） |
| `tables` | 只读实时台态、用台时长入口 |
| `table-manage` | 球台列表、新增/编辑/整台停用启用、独立暂停线上预约开关 |
| `attendance` | 打卡人数、在岗人数、工时合计 |
| `usage` | 用台时长热区与排行 |
| `corrections` | 日结后错账更正审计记录 |

关键口径：

- 金额与 ID 全程字符串，汇总用整数分工具；`null` 表示团购未确认不计收入，`"0.00"` 表示确认到账零元计入收入；表面金额与实收分列。
- `businessDayId` 透传，零点不自动切日；统计只取服务端 `overview` / `reports/channels` / `reports/tables`，禁止前端累加分页账目算收入。
- S14 两个开关独立：`reservationPaused` 只拦新线上预约，`enabled` 整台停用且占用中返回 409 `TABLE_NOT_AVAILABLE`；`canReserve` 只读不可反推暂停。
- S21 日结后更正金额归原营业日，审计记实际操作时间；写操作带 UUID `Idempotency-Key`，409 刷新状态，422 修正输入，403 越权不重试。

## 本机联调接入

默认接口地址 `http://127.0.0.1:8080`，在 `apps/billiard-miniapp/config/index.ts` 构建时通过 `API_ORIGIN` 注入（已编入 `dist/common.js`）。后端换端口时必须带 `API_ORIGIN` 重新编译小程序。

```powershell
# 仓库根目录，首次启动会生成 .env.local 并打印 staff01 / admin01 密码
./scripts/start-sandbox.ps1 -Port 8080

# 小程序编译（微信开发者工具导入 apps/billiard-miniapp，miniprogramRoot 为 dist/）
pnpm build:weapp

# 吧台网页（Vite 代理 /api 与 /ws 到 127.0.0.1:8080）
pnpm dev:web
```

`.env.local` 不入库，保存 `STAFF_PASSWORD` / `ADMIN_PASSWORD` / `JWT_SECRET` 等本机凭据；B 端用 `staff01`、C 端用 `admin01` 登录。开发者工具本地联调使用 HTTP 且关闭域名校验；真机无法访问电脑回环地址，需另行部署并改用 HTTPS 合法域名。

## 最近一次验收（2026-12-29）

- 全仓 `typecheck` 通过；Vitest 5 个文件 23/23 通过（含 `corrections.test.ts` 8 项）。
- Taro `build --type weapp` 编译成功（7.18s），`dist/pkg-admin/pages` 含 9 页。
- 后端 `mvn verify` 14/14 通过（`BUILD SUCCESS`）。
- 共享客户端 `api.admin` 直连 8080 新版沙盒端到端 28/28 通过（S14 暂停/停用/409、S21 未日结拒绝、原日更正、幂等重放、版本冲突、越权 403、渠道与按台汇总一致）。
- 吧台网页 `127.0.0.1:5173` 返回 200，`/api/v1/auth/login` 代理到 8080 登录成功。
