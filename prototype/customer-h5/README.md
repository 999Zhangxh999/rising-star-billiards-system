# 明日之星台球俱乐部 · 顾客端后端（Node 22 可运行参考实现）

按 `F:\明月之梦\明日之星台球俱乐部-顾客端与管理员端.pdf` 的 **84 屏原型** + 团队 `docs/decisions.md` 口径实现的顾客端后端与算法。
同一套口径已用 Spring Boot 同步进 `rising-star-billiards-system/backend`（见 `docs/customer-portal.md`）；本目录是**不依赖任何外部服务、可直接运行/测试**的等价实现，用于验证算法与对照验收。

- 运行时：Node >= 22.5（使用内置 `node:sqlite`、`node:test`，**零第三方依赖**，无需 npm install）
- 启动：`cd server && npm start` → 浏览器打开 `http://127.0.0.1:8787/` 是**顾客端 1:1 复刻页面**（按 PDF 84 屏逐屏还原：原图底图 + 文字坐标重绘 + 透明热区，全部调用真实接口；页面底部有演示工具条：切换 4 个演示账号、拨钟、模拟验券、占台演示、重置数据）。旧版**联调台**保留在 `http://127.0.0.1:8787/console`（左侧手机模拟界面 + 右侧吧台/演示控制面板 + 请求日志）。数据文件 `server/var/data.sqlite`，把 `DB_PATH` 指向新文件可重置数据。
- 演示：`cd server && npm run demo` → 进程内起服务，按原型黄金路径跑一遍真实接口并打印结果
- 测试：`cd server && npm test` → 30 项自动化测试（`test/time.test.js`、`booking-flow.test.js`、`edge-cases.test.js`、`http.test.js`）

## 目录

| 文件 | 职责 |
| --- | --- |
| `src/policy.js` | 业务口径常量：保留 30 分钟 / 待支付 15 分钟 / 申诉 7 天、台型与文案、状态与冲突文案、须知、预约规则 |
| `src/time.js` | 固定 +08:00 的时间工具：`iso/hhmm/localDate/endOfLocalDay/cap/remainingSeconds/durationLabel/parseTime` |
| `src/db.js` | `node:sqlite` 连接、表结构（含部分唯一索引）、同步事务 `tx()` |
| `src/clock.js` | 可拨动的服务端时钟（`clock_offset_ms`），倒计时与过期一律按服务端时钟 |
| `src/seed.js` | 演示数据：11 张台、占用/预约/暂停/空闲分布、小林 3 张历史票根 |
| `src/core.js` | 领域核心：营业日窗口、占用/释放、押金退款（`refund_mode`）、过期扫描、审计、统一票根查询 `BOOKING_SELECT` |
| `src/auth.js` | 微信模拟登录、刷新轮换、手机号授权（只回传脱敏）、昵称修改 |
| `src/booking.js` | 预约状态机：下单(待支付不占台)、支付成功判定、取消支付、取消、票根列表、吧台按尾号验券、迟到通融 |
| `src/appeals.js` | 押金申诉：可申诉原因推导、创建、受理补退、驳回 |
| `src/catalog.js` | 首页 / 门店 / 2.5D 选台地图 / 球台详情：由当前事实实时推导台态、可预约性与动作 |
| `src/dev.js` | 演示接口：拨钟、开班收班、现场开台/关台、暂停/恢复、退款模式、押金配置、重置演示数据 |
| `src/http.js` | 极简路由与统一响应包 `{code,message,data,traceId}`、`Idempotency-Key` 幂等回执、CORS、`x-server-time` 头；静态资源托管（`/`、`/app.js`、`/app.css`、`/assets/**`、`/console`） |
| `public/index.html`、`public/app.js`、`public/app.css` | **1:1 复刻页面**（390×844 舞台）：按后端状态选模板、重绘文字/倒计时/票面/印章/票根卡片、热区交互；演示工具条 |
| `public/assets/bg/*.jpg`、`public/assets/layout/*.json` | 41 个屏幕模板：擦除文字后的干净底图 + 每行文字坐标/字号/颜色/角度（设计坐标 390×844） |
| `public/console.html` | 旧版联调台单文件页面（保留，`/console`） |
| `src/views.js` | 票根统一视图 `ticketView`、押金状态机 `depositStateOf`、可申诉原因 `availableAppealReasons` |
| `src/app.js` | 组装服务 + 全部路由；`src/index.js` 为常驻进程入口（每 2 秒过期扫描） |

## 核心算法（与 Java 版一一对应）

### 1. 预约状态机

```
WAIT_PAY ──支付成功且全部校验通过──▶ ACTIVE ──到店验券──▶ FULFILLED（释放球台，押金原路退回）
   │                                  ├─有效期内取消──▶ CANCELLED（释放球台，押金原路退回）
   ├─15 分钟未支付 / 收银台取消支付──▶ PAY_CLOSED（不占台）
   │                                  └─到保留截止未到──▶ TIMED_OUT（释放球台，押金扣留，7 天内可申诉）
   └─支付时任一校验失败──▶ PAY_CONFLICT（不占台，押金全额原路退回）
```

- 待支付截止 `payDeadline = min(下单时刻 + 15 分钟, 当日 24:00)`；不占台。
- 支付成功：先一次性判定全部失败原因，再决定「占台成立」或「冲突退款」。
  判定顺序：`PAY_CLOSED 或 paidAt > payDeadline → PAY_TIMEOUT`；营业日已关闭/非当前营业日 → `STORE_CLOSED`；球台被预约占用 → `TABLE_RESERVED`、被现场开台占用 → `TABLE_IN_USE`；暂停预约 → `TABLE_PAUSED`；停用 → `TABLE_CLOSED`；同顾客已有 ACTIVE → `DUPLICATE_ACTIVE`。
- 成立：`expiresAt = min(支付成功 + 30 分钟, 当日 24:00)`，占用球台（`table_occupancy` 主键保证一台一笔）。
- 同一球台同时只有一笔 ACTIVE、同一顾客同时只有一笔 ACTIVE：由 `booking` 生成列唯一索引兜底；支付回调在单店配置行锁（`FOR UPDATE`）下串行判定，天然解决同台抢付。
- 过期扫描（定时 + 每次读写前）：`WAIT_PAY 且 pay_deadline<=now → PAY_CLOSED`；`ACTIVE 且 expires_at<=now → TIMED_OUT`（`timed_out_at=expires_at`，释放球台，押金转扣留）。
- 幂等：重复支付回调对已成立/已冲突/已关闭的预约直接返回现状，不重复退款；`refund_order.booking_id` 唯一保证一笔预约最多一笔全额退款。

### 2. 押金状态机（由预约状态 + 退款单状态推导）

| 预约状态 | 无退款单 | 退款单 REFUNDING | 退款单 SUCCESS |
| --- | --- | --- | --- |
| WAIT_PAY / PAY_CLOSED | UNPAID 待支付/未支付 | — | — |
| ACTIVE / CANCELLED / FULFILLED / PAY_CONFLICT | PAID 已支付 | REFUNDING 押金退回中 | REFUNDED 押金已退回 |
| TIMED_OUT / FULFILLED_LATE | FORFEITED 押金已扣除 | REFUNDING | REFUNDED |

- `refund_mode`（门店配置）：`SUCCESS` 立即到账 / `REFUNDING` 原路退回中；模拟网关按该配置返回。每笔退款仍是全额（= 支付单金额）。
- 退款时机：`PAY_CONFLICT`、`CANCELLED`、`FULFILLED` 自动退；`PAY_TIMEOUT` 等冲突同属 `PAY_CONFLICT`。
- `FULFILLED_LATE`（迟到通融验券）：不自动退款，`deposit_revenue = deposit_amount`（扣留），由吧台走既有「迟到通融退款」或顾客申诉补退。

### 3. 押金申诉

- 可申诉原因实时推导：
  - `OVERDUE_DISPUTE`：`TIMED_OUT` 且距 `timed_out_at` ≤ 7 天；
  - `REFUND_NOT_RECEIVED`：已有退款单（REFUNDING 或 SUCCESS 未到账）且距退款创建 ≤ 7 天；
  - 已有 `PENDING` 申诉时两者都不可再提。
- 同一预约同时只允许一条 `PENDING` 申诉（部分唯一索引 `ux_appeal_open`）。
- 门店受理 `ACCEPTED`：
  - 无退款单（超时扣留）→ 补一笔 `SUCCESS` 全额退款，并把 `deposit_revenue` 清零；
  - 已有 `REFUNDING` → 确认到账改为 `SUCCESS`；
  - 已有 `SUCCESS` → 仅记录结果。
- 驳回 `REJECTED` 仅记录结果，不改变押金；有效期内仍可再次申诉。

### 4. 到店验券（吧台按手机号后四位）

- 正常验券只匹配 `ACTIVE`；`late=true`（迟到通融）只匹配 `TIMED_OUT`。
- 同尾号 0 笔 → 404 `BOOKING_NOT_FOUND`；多笔 → 409 `AMBIGUOUS_BOOKING` 且 `data.candidates = [{bookingId, tableCode, ticketNo, name}]`，可再带 `tableCode` 指定球台重试。
- 正常：`FULFILLED` + `fulfilled_at` + 释放球台 + 押金退款；迟到：`FULFILLED_LATE` + `fulfilled_at` + `deposit_revenue = deposit_amount`。

### 5. 球台展示状态推导（不落库，实时计算）

```
未开放 → CLOSED 暂不可约
被现场开台占用(session) → OCCUPIED 已占用（带 occupiedSinceLabel/occupiedUntilLabel）
被预约占用(BOOKING)：我的 → HELD 已保留；他人的 → RESERVED 已预约（带 reserverName/arriveBy/remainingSeconds）
暂停预约 → PAUSED 暂停预约（已有预约仍保留）
门店未营业 → CLOSED 暂不可约
其余 → FREE 可预约
```

`canReserve` 还要叠加个人条件：已授权手机号、当前没有其它有效预约；不满足时给出 `blockReason` 与 `action`（`RESERVE / AUTHORIZE_PHONE / VIEW_ACTIVE / VIEW_TICKET / NONE`）。

## 接口清单（前缀 `/api/v1`；统一响应 `{code,message,data,traceId}`；金额为两位小数字符串；时间为 `+08:00` ISO 字符串）

### 登录 / 账号

| 方法 路径 | 说明 |
| --- | --- |
| `POST /auth/wx-login` `{code}` | 4 位模拟账号；首次自动建档。返回 `accessToken(at_, 30 分钟)`、`refreshToken(rt_, 7 天)`、`user` |
| `POST /auth/refresh` `{refreshToken}` | 轮换刷新；旧 refresh 立即失效 |
| `POST /auth/logout` | 注销当前 access token |
| `GET /auth/me` | `{user, onDuty}` |
| `GET /customer/me` | `{user, serverTime}` |
| `PATCH /customer/me` `{nickname}` | 1–20 字（非幂等） |
| `POST /customer/phone/authorize` `{code}` | 写：授权手机号（11 位手机号或 4 位模拟账号）；只回传 `phoneMasked/phoneLast4` |

`user = {id, role:'CUSTOMER', code, nickname, phoneAuthorized, phoneMasked, phoneLast4}`。

### 顾客端只读

| 方法 路径 | 说明 |
| --- | --- |
| `GET /customer/home` | `{store, user, active, notice[4], bookingRules[3], queueCount, serverTime}`；`active` 为当前有效预约摘要或 `null` |
| `GET /customer/store` | `{store, notice, bookingRules, serverTime}` |
| `GET /customer/map` | 2.5D 选台地图：`{businessDate, dateLabel, accepting, store, myActive, canReserve, tables[], serverTime}` |
| `GET /customer/tables/{id 或 code}` | 球台详情：台属性 + `depositAmount, holdMinutes, payMinutes, accepting, myActive, bookingRules, serverTime` |
| `GET /customer/reservations/active` | `{booking: 票根视图|null, serverTime}` |
| `GET /customer/reservations?tab=&page=&size=` | 我的票根（不含待支付）：`tab ∈ ALL/ACTIVE/FULFILLED/CANCELLED/TIMED_OUT/PAY_CONFLICT`，`{items,total,page,size,tab,serverTime}` |
| `GET /customer/reservations/{id}` | 票根/预约详情（仅本人，否则 404） |
| `GET /customer/appeals` | 我的申诉 `{items,total,serverTime}` |

### 顾客端写入（都要求 UUID `Idempotency-Key`；同键同体重放返回同一结果，同键异体 409 `IDEMPOTENCY_KEY_REUSED`，缺键 422 `IDEMPOTENCY_KEY_REQUIRED`）

| 方法 路径 | 说明 |
| --- | --- |
| `POST /customer/reservations` `{tableId, name?}` | 下单（待支付、不占台）；`tableId` 可传 id 或台号；返回票根视图（含 `paymentNo`） |
| `POST /customer/reservations/{id}/cancel` | 有效期内取消；已取消重放幂等 |
| `POST /customer/reservations/{id}/appeals` `{reason, description?}` | 提交押金申诉 |
| `POST /customer/payments/{paymentNo}/cancel` | 收银台「取消支付」；已成立 409 `BOOKING_ALREADY_PAID` |

### 票根视图 `ticketView` 字段

`bookingId, ticketNo(MMDD-台号), businessDate, dateLabel, tableId, tableCode, typeCode, typeLabel, ballKind, name, phoneLast4, paymentNo, status, statusText, depositState, depositStateText, depositAmount, refundStatus, refundStatusText, conflictReason, conflictText, createdAt, paidAt, payDeadline, payDeadlineLabel, expiresAt, arriveBy, timedOutAt, cancelledAt, fulfilledAt, fulfilledAtLabel, remainingSeconds, remainingLabel, payRemainingSeconds, payRemainingLabel, canCancel, canPay, canAppeal, appealReasons[], appeal|null, serverTime`

### 演示 / 模拟接口（开发期，对应原型「吧台/门店」一侧）

| 方法 路径 | 说明 |
| --- | --- |
| `GET /dev/time` | `{serverTime, offsetSeconds}` |
| `POST /dev/clock` `{now \| advanceSeconds}` | 拨钟/快进；`now:null` 恢复真实时间；支持 `HH:mm`、`yyyy-MM-ddTHH:mm[:ss]`、带时区 ISO、epoch 毫秒 |
| `POST /dev/store/open` / `POST /dev/store/close` | 上班开班 / 收班（有效预约或使用中球台阻止收班；待支付单随收班关闭） |
| `POST /dev/store/deposit` `{amount}` | 改押金（>0） |
| `POST /dev/refund-mode` `{mode: SUCCESS\|REFUNDING}` | 退款到账模式 |
| `POST /dev/payments/{paymentNo}/simulate-success` | 模拟支付成功回调（幂等） |
| `POST /dev/staff/verify` `{tail, tableCode?, late?}` | 吧台按尾号验券 / 迟到通融 |
| `POST /dev/staff/sessions` `{tableCode, minutes?}` | 现场开台（占用球台，模拟其他顾客/吧台直接开台） |
| `POST /dev/staff/sessions/{code}/close` | 现场关台释放 |
| `POST /dev/staff/tables/{code}/pause` `/resume` | 暂停/恢复该台预约 |
| `POST /dev/staff/appeals/{id}/resolve` `{result: ACCEPTED\|REJECTED, note?}` | 门店处理申诉 |
| `POST /dev/reset` | 重置演示数据（保留已登录会话、时钟恢复真实时间） |

## 错误码

| HTTP | code | 含义 |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | JSON 无法解析 / 请求体过大 / 参数类型错误 |
| 401 | `AUTH_TOKEN_INVALID` | 未登录、令牌无效或过期（按服务端时钟） |
| 401 | `AUTH_REFRESH_EXPIRED` | 刷新令牌失效或已被轮换 |
| 403 | `FORBIDDEN` | 角色不匹配 / 非顾客账号 |
| 404 | `TABLE_NOT_FOUND` / `BOOKING_NOT_FOUND` / `PAYMENT_NOT_FOUND` / `APPEAL_NOT_FOUND` / `NOT_FOUND` | 资源不存在或不属于当前顾客（越权一律 404） |
| 409 | `BUSINESS_DAY_NOT_OPEN` / `BUSINESS_DAY_NEED_CLOSE` / `BUSINESS_DAY_NOT_OPEN` | 门店未营业 / 上一营业日未收班 |
| 409 | `TABLE_NOT_AVAILABLE` / `TABLE_RESERVATION_PAUSED` / `USER_HAS_ACTIVE_BOOKING` | 下单时球台不可用 / 已暂停 / 已有有效预约（`data.activeBookingId`） |
| 409 | `BOOKING_EXPIRED` / `BOOKING_NOT_CANCELLABLE` / `BOOKING_ALREADY_PAID` / `VERSION_CONFLICT` | 取消、取消支付、状态竞争 |
| 409 | `PAY_CONFLICT` 相关原因见 `conflictReason`：`PAY_TIMEOUT / STORE_CLOSED / TABLE_RESERVED / TABLE_IN_USE / TABLE_PAUSED / TABLE_CLOSED / DUPLICATE_ACTIVE` | 支付失败不报错，返回 `status=PAY_CONFLICT` + `conflictReason/conflictText` + 退款状态 |
| 409 | `AMBIGUOUS_BOOKING`（`data.candidates`） / `BOOKING_NOT_FULFILLABLE` | 验券 |
| 409 | `APPEAL_EXISTS` / `APPEAL_NOT_ALLOWED` / `APPEAL_WINDOW_CLOSED` / `APPEAL_ALREADY_RESOLVED` | 申诉 |
| 409 | `IDEMPOTENCY_KEY_REUSED` | 同一 Idempotency-Key 用于不同请求 |
| 409 | `ACTIVE_RESERVATION_EXISTS` / `TABLE_IN_USE` / `NO_ACTIVE_SESSION` / `CLOCK_NOT_CONTROLLABLE` / `COMMAND_CONFLICT` 类 | dev 与并发 |
| 422 | `TABLE_REQUIRED` / `TABLE_NOT_FOUND`(404) / `NAME_INVALID` / `PHONE_NOT_AUTHORIZED` / `PHONE_CODE_INVALID` / `NICKNAME_INVALID` / `MOCK_CODE_INVALID` | 输入校验 |
| 422 | `TAB_INVALID` / `INVALID_PAGE` / `TAIL_INVALID` / `APPEAL_REASON_INVALID` / `APPEAL_DESCRIPTION_TOO_LONG` / `APPEAL_RESULT_INVALID` / `APPEAL_NOTE_TOO_LONG` / `REFUND_MODE_INVALID` / `CLOCK_INVALID` / `IDEMPOTENCY_KEY_REQUIRED` | 输入校验 |
| 500 | `INTERNAL_ERROR` | 未预期异常，带 `traceId` |

## 演示账号

| 账号（wx-login code） | 说明 |
| --- | --- |
| `1234` 小林 | 初始未授权手机号；3 张历史票根（已验券/已超时/已取消） |
| `5678` 阿远 | 已授权；种子中有一笔 04 号台的 ACTIVE 预约 |
| `9012` 老陈 / `5566` 大刘 | 种子中分别预约 09 / 10 号台 |
| `take` 任意其它 4 位数字 | 新顾客（未授权手机号） |

演示数据分布：01/02/05/07/11 使用中；08 暂停预约；04/09/10 已被他人预约；03/06 空闲可预约。

## 与团队 Spring Boot 仓库的关系

- 团队仓库 `rising-star-billiards-system/backend` 已同步同一套口径的 Java 实现（`V5__customer_portal.sql`、`com.billiard.manage.customer` 包与对 `booking/auth/table/payment/common` 的扩展），设计、差异与验收说明见 `rising-star-billiards-system/docs/customer-portal.md`。
- 本目录的 `test/*.test.js`（30 项）是算法验收基线；Java 侧 `CustomerPortalTest`（9 项场景）与既有 `StoreFlowTest`（12 项）+ `ContextTest`（2 项）全部通过。
