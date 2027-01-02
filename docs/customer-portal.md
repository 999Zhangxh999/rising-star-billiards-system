# 顾客端后端与算法（84 屏原型落地）

[业务规则](业务规则.md) · [统一启动与数据核对](live.md) · [三端接口](integration-v9.md)

[整合版接口及联合验收](integration-v9.md)。本页记录顾客端原型在 Spring Boot 中的接口。实现以五分钟锁台、全量历史和七天申诉为准。

## 1. 交付物一览（全部在 `backend/` 内）

新增：

| 文件 | 说明 |
| --- | --- |
| `src/main/resources/db/portal/migration/V5__customer_portal.sql` | `customer.phone_authorized`、`store_config.refund_mode`、`booking.cancelled_at/fulfilled_at/conflict_reason`、`booking_appeal` 表（含 `open_booking` 生成列唯一索引） |
| `src/main/resources/db/portal/demo/V6__putai_demo.sql` | 把演示数据里 09–11 的台型文案由「赛台」更新为「普台」（不改 `V2__demo.sql`，避免 Flyway 校验和冲突） |
| `src/main/java/com/billiard/manage/customer/PortalPolicy.java` | 顾客端口径与文案：台型映射、须知、预约规则、状态/冲突/押金/申诉文案、时长常量 |
| `.../customer/PortalMapper.java` | 顾客端查询与状态写入（球台+占用+预约人联查、票根联查、申诉、退款核对、dev 辅助） |
| `.../customer/PortalService.java` | 票根视图 `ticketView`、押金状态机、可申诉原因、首页/门店/地图/球台详情、下单/取消/取消支付/支付成功编排、申诉创建与处理 |
| `.../customer/PortalController.java` | `/api/v1/customer/**` 全部顾客端接口 |
| `.../customer/PortalDevService.java`、`PortalDevController.java` | `/api/v1/dev/**` 演示接口（拨钟、开班收班、验券、现场开台、暂停、退款模式、申诉处理、重置演示数据），`@Profile("(dev | test) & !prod")` |
| `src/test/java/com/billiard/manage/CustomerPortalTest.java` | 9 个场景测试（见 §7） |
| `docs/customer-portal.md` | 本文件 |

修改（尽量小步、向后兼容）：

| 文件 | 改动 |
| --- | --- |
| `common/BusinessError.java`、`common/Api.java`、`common/Errors.java` | 错误可携带结构化 `data`（如 `AMBIGUOUS_BOOKING.candidates`、`USER_HAS_ACTIVE_BOOKING.activeBookingId`）；未处理异常日志带堆栈 |
| `common/AdjustableClock.java`、`common/MutableClock.java`、`BilliardApplication.java` | 默认时钟改为可调时钟（dev 拨钟用）；测试仍以 `@Primary TestClock` 覆盖 |
| `common/Store.java`、`common/StoreMapper.java` | 新增 `refundMode()` 读取 `store_config.refund_mode` |
| `businessday/DayService.java` | 新增 `byId(id)` |
| `table/TableMapper.java`、`table/TableService.java` | 新增 `findByKey/resolve`（按 id 或台号定位球台） |
| `auth/CustomerMapper.java`、`auth/AuthService.java` | 档案 `Profile(id, phone, nickname, phoneAuthorized)`、`authorizePhone`、`updateNickname`、`maskPhone`；新顾客默认已授权（模拟账号） |
| `payment/MockPaymentGateway.java`、`payment/PaymentService.java` | 模拟退款按 `refund_mode` 返回 `SUCCESS/REFUNDING`；支付单号改为 `PAY`+32 位十六进制（与共享客户端一致）；未知支付单返回 404 `PAYMENT_NOT_FOUND` |
| `booking/Booking.java`、`BookingMapper.java`、`BookingService.java` | 预约记录增加 `cancelledAt/fulfilledAt/conflictReason`；下单校验与文案、支付冲突原因判定、取消语义、取消支付、按尾号/预约号验券与迟到通融全部在此实现 |
| `booking/BookingController.java`、`MockPaymentController.java` | `/customer/**` 三个旧入口迁到 `PortalController`（返回票根视图）；`simulate-success` 返回票根视图 |

## 2. 84 屏 → 接口映射

| 原型屏 | 接口 |
| --- | --- |
| 启动页 / 微信登录 / 手机号登录 | `POST /auth/wx-login`、`POST /auth/refresh`、`POST /auth/logout`（既有） |
| 微信授权手机号（获取并绑定 / 暂不授权先逛逛） | `POST /customer/phone/authorize`；`GET /customer/me`、`GET /customer/home` 的 `user.phoneAuthorized/phoneMasked/phoneLast4` |
| 首页（营业中、查看球台、查看预约券+倒计时、预约须知、今日 N 组） | `GET /customer/home`（`store`、`active`、`queueCount`、`notice`、`bookingRules`） |
| 2.5D 选台预约地图（顶部「已为你保留 03 号台 剩余 24:36」、状态色块、谁在打/谁预约、吧台/入口/牌匾由前端静态渲染） | `GET /customer/map`（`tables[].state/stateText/他人称呼隐藏，展示 arriveBy/remainingSeconds/occupiedSinceLabel/occupiedUntilLabel/action`、`myActive`、`canReserve`） |
| 球台详情（07 号台 · 斯诺克 · 已占用 / 可预约 / 已保留…） | `GET /customer/tables/{id或台号}`（台属性 + `depositAmount/holdMinutes/payMinutes/bookingRules`） |
| 预约规则确认弹层（三条） | `bookingRules`（`home`、球台详情） |
| 收银台（待支付·临时锁台、押金、称呼、尾号、模拟支付、确认支付、取消支付） | `POST /customer/reservations` 返回 `paymentNo/payDeadline/payRemainingSeconds/payRemainingLabel`；`POST /customer/payments/{paymentNo}/cancel`；`POST /dev/payments/{paymentNo}/simulate-success` |
| 支付结果（成功 / 未订到台） | 支付回调返回票根视图：`status=ACTIVE` 或 `PAY_CONFLICT` + `conflictReason/conflictText/refundStatus` |
| 预约详情（倒计时、截止时间、票尾码） | `GET /customer/reservations/{id}`（`remainingSeconds/remainingLabel/arriveBy/ticketNo/canCancel/canAppeal`） |
| 票根 / 我的预约（待到店/已验券/已取消/已超时/未订到台） | `GET /customer/reservations?tab=&page=&size=`、`GET /customer/reservations/active` |
| 取消确认（保留预约 / 确认取消并退款） | `POST /customer/reservations/{id}/cancel`（`refundStatus/refundStatusText/depositStateText`） |
| 押金申诉（对超时扣款有异议 / 退款未到账） | `POST /customer/reservations/{id}/appeals`、`GET /customer/appeals`、`GET /customer/reservations/{id}` 的 `appealReasons/canAppeal/appeal` |
| 预约须知 01–04 | `notice[]`（`GET /customer/home`、`GET /customer/store`） |
| 门店页 | `GET /customer/store` |
| 订单记录 | `GET /customer/reservations`（按 `tab` 筛选） |

MySQL 模式下开台、处理申诉和管理操作走员工或老板接口。拨钟、重置、模拟员工操作仅在 H2 内存沙盒注册，H5 联调入口禁止这些请求。

## 3. 核心算法（Java 实现位置）

### 3.1 预约状态机（`BookingService`）

```
WAIT_PAY ──支付成功且全部校验通过──▶ ACTIVE ──到店验券──▶ FULFILLED（释放球台，押金原路退回）
   │                                  ├─有效期内取消──▶ CANCELLED（释放球台，押金原路退回）
   ├─5 分钟未付 / 收银台取消支付──▶ PAY_CLOSED（不占台）
   │                                  └─保留截止未到店──▶ TIMED_OUT（释放球台，押金扣留，7 天内可申诉）
   └─支付时任一校验失败──▶ PAY_CONFLICT（不占台，押金全额原路退回）
```

- **下单** `BookingService.create`：校验顺序 手机号已授权 → 营业日开放 → 球台启用 → 未暂停 → 未被占用（已被预约 / 正在使用中分别提示）→ 无 WAIT_PAY 或 ACTIVE 预约 → 称呼（默认昵称，≤64 字）；`payDeadline = day.cap(now + 5min)`；写 `booking(WAIT_PAY)` + `payment_order(PENDING)` + 审计 `BOOKING_CREATED`。待支付即写 `table_occupancy`。
- **支付成功** `BookingService.paymentSuccess`：
  1. `expire()` 先把到期单落状态；支付单不存在或不属于当前顾客 → 404 `PAYMENT_NOT_FOUND`；已非 `WAIT_PAY/PAY_CLOSED` 直接返回现状（幂等，不重复退款）。
  2. `payments.confirm` 写 `payment_order.SUCCESS + paid_at`（模拟网关，时间取服务端时钟）。
  3. 依次判定冲突原因：`PAY_CLOSED` 或 `paidAt >= payDeadline` → `PAY_TIMEOUT`；营业日非当前、已收班、吧台离线或预约窗口已关闭 → `STORE_CLOSED`；失去本单占用 → `TABLE_RESERVED`（预约占用）/`TABLE_IN_USE`（现场开台）；`reservationPaused` → `TABLE_PAUSED`；停用 → `TABLE_CLOSED`。
  4. 冲突：`payConflict(id, reason)` 条件更新 → `payments.refund(id, "PAY_CONFLICT", "system")` → 审计 `PAY_CONFLICT`。
  5. 成立：`expiresAt = day.cap(paidAt + 30min)` → 沿用原锁 → `activate(id, expiresAt)` 条件更新 → 审计 `BOOKING_ACTIVE` → 发布 `Created` 事件（既有站内通知）。
- **并发**：`Store.write` 先 `SELECT ... FOR UPDATE` 锁 `store_config` 单店行，支付、取消、验券、申诉全部串行；`booking.holding_customer、active_customer、active_table` 生成列唯一、`table_occupancy` 主键、`refund_order.booking_id` 唯一三重兜底。
- **取消** `cancel`：已取消幂等返回；`TIMED_OUT` 或已过 `expires_at` → 409 `BOOKING_EXPIRED`；待支付时关闭并释放，其他非 ACTIVE 状态 → 409 `BOOKING_NOT_CANCELLABLE`；否则 `CANCELLED + cancelled_at`、释放球台、退款 `CANCELLED`。
- **取消支付** `cancelPayment`：`ACTIVE/FULFILLED/FULFILLED_LATE` → 409 `BOOKING_ALREADY_PAID`；`WAIT_PAY` → `PAY_CLOSED` + 关闭支付单 + 审计 `PAY_CANCELLED`；其它状态原样返回。
- **到期扫描** `expire()`：`WAIT_PAY 且 pay_deadline <= now → PAY_CLOSED` 并释放锁台、关闭支付单；`ACTIVE 且 expires_at <= now → TIMED_OUT`（`timed_out_at = expires_at`）并释放球台、审计。`ExpiryJob` 每 5 秒跑一次（测试由写入前 `expire()` 驱动）。

### 3.2 押金与退款（`PortalService.depositStateOf`、`PaymentService.refund`）

- 押金状态由「预约状态 + 退款单状态」实时推导（UNPAID / PAID / REFUNDING / REFUNDED / FORFEITED），不落库，避免状态不一致。
- 一笔预约最多一笔全额退款（`refund_order.booking_id` 唯一，且外键快照 `(booking_id, payment_no, amount)` 必须与支付单一致）。
- `PaymentService.refund` 的到账结果由 `MockPaymentGateway` 读取 `store_config.refund_mode` 返回 `SUCCESS` 或 `REFUNDING`（默认 `SUCCESS`，既有测试不受影响）。
- `FULFILLED_LATE`（迟到通融验券）不自动退款，`deposit_revenue = deposit_amount`；仍可走既有 `/staff/reservations/{id}/refund-deposit`，已提交的扣留异议仍可由管理端处理。

### 3.3 到店验券（`BookingService.verifyByTail / verifyByBooking / fulfill`）

- `tail` 必须 4 位数字（否则 422 `TAIL_INVALID`）；正常验券只查 `ACTIVE`，`late=true` 只查 `TIMED_OUT`；`RIGHT(c.phone,4)=tail`，可选 `tableCode` 收敛。
- 命中 0 → 404 `BOOKING_NOT_FOUND`；>1 → 409 `AMBIGUOUS_BOOKING`，`data.candidates=[{bookingId,tableCode,ticketNo,name}]`。
- 正常：`FULFILLED + fulfilled_at` → 释放球台 → 退款 `FULFILLED`；迟到：`FULFILLED_LATE + fulfilled_at + deposit_revenue=deposit_amount`。重复验券对已核销单返回 404（不在待到店集合中）。
- 既有 `/staff/reservations/{id}/open-session`（开消费单）与 `arrive` 保留，并补充写入 `fulfilled_at`。

### 3.4 押金申诉（`PortalService.createAppeal / resolveAppeal`）

- 可申诉原因实时推导：`OVERDUE_DISPUTE`（`TIMED_OUT` 且距 `timed_out_at ≤ 7 天`）；`REFUND_NOT_RECEIVED`（存在退款单且距 `created_at ≤ 7 天`）；已有 `PENDING` 或驳回后均为空。
- 创建校验顺序：归属（越权 404）→ 原因合法（422 `APPEAL_REASON_INVALID`）→ 描述 ≤200（422 `APPEAL_DESCRIPTION_TOO_LONG`）→ 无处理中申诉（409 `APPEAL_EXISTS`）→ 原因可用（不可用：状态不符 409 `APPEAL_NOT_ALLOWED`，状态符合但超期 409 `APPEAL_WINDOW_CLOSED`）。`booking_appeal.open_booking` 生成列唯一索引保证同一预约仅一条 `PENDING`。
- 在岗员工或老板做出决定。驳回后同一预约不允许再申诉。审批同意会发起或复用一笔退款。只有退款成功才冲减原营业日的押金收入。模拟确认到账仅在 H2 内存沙盒提供。
- 查看顾客本人历史时 tab=ALL 包括全部八种状态，FULFILLED 分类含迟到通融。当前预约接口同时包含待支付和已支付待到店。
- 具体错误码及 B、C 处理示例见[整合版接口及联合验收](integration-v9.md)。

### 3.5 展示状态（`PortalService.tableItem`）

`未开放→CLOSED`；现场开台占用→`OCCUPIED`（`occupiedSinceLabel/occupiedUntilLabel` 取消费单 `started_at/planned_end_at`）；预约占用→我是预约人 `HELD` 否则 `RESERVED`（`他人称呼隐藏，展示 arriveBy/remainingSeconds`）；`reservation_paused→PAUSED`；门店未营业→`CLOSED`；否则 `FREE`。`canReserve/blockReason/action` 在此基础上叠加「已授权手机号 / 无其它有效预约 / 可查看已有票根」等个人条件。

## 4. 数据模型（`V5__customer_portal.sql`）

- `customer.phone_authorized BOOLEAN NOT NULL DEFAULT TRUE`
- `store_config.refund_mode VARCHAR(16) NOT NULL DEFAULT 'SUCCESS'`（`CHECK IN ('SUCCESS','REFUNDING')`）
- `booking.cancelled_at DATETIME(3)`、`booking.fulfilled_at DATETIME(3)`、`booking.conflict_reason VARCHAR(32)`
- `booking_appeal(id, booking_id, customer_id, reason, description, status, created_at, resolved_at, resolved_by, resolution_note, open_booking 生成列 UNIQUE)`，索引 `ix_appeal_customer(customer_id, created_at)`
- 全部为新增列/新增表，不改既有约束；MySQL 与 H2（`MODE=MySQL`）均兼容（生成列唯一索引替代 PostgreSQL 风格部分索引）。

更多迁移说明见 [MySQL 方案](mysql.md)。
