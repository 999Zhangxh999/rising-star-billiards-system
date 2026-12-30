# 顾客端后端与算法（84 屏原型落地）

依据 `F:\明月之梦\明月台球-顾客端与管理员端.pdf` 的 84 屏原型、`docs/decisions.md` 与 `ABC开发指南.md` 中 A（顾客小程序）的职责，在既有 Spring Boot 后端上补齐顾客端所需的数据结构、状态机、算法与接口。工作区 `server/` 下有一份零依赖的 Node 22 等价实现与 30 项自动化测试作为算法基线；本仓库同步了同一口径的 Java 实现，并新增 `CustomerPortalTest` 验收。

## 1. 交付物一览（全部在 `backend/` 内）

新增：

| 文件 | 说明 |
| --- | --- |
| `src/main/resources/db/migration/V5__customer_portal.sql` | `customer.phone_authorized`、`store_config.refund_mode`、`booking.cancelled_at/fulfilled_at/conflict_reason`、`booking_appeal` 表（含 `open_booking` 生成列唯一索引） |
| `src/main/resources/db/demo/V6__putai_demo.sql` | 把演示数据里 09–11 的台型文案由「赛台」更新为「普台」（不改 `V2__demo.sql`，避免 Flyway 校验和冲突） |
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
| `common/DayService.java` | 新增 `byId(id)` |
| `table/TableMapper.java`、`table/TableService.java` | 新增 `findByKey/resolve`（按 id 或台号定位球台） |
| `auth/CustomerMapper.java`、`auth/AuthService.java` | 档案 `Profile(id, phone, nickname, phoneAuthorized)`、`authorizePhone`、`updateNickname`、`maskPhone`；新顾客默认已授权（见 §5 差异 1） |
| `payment/MockPaymentGateway.java`、`payment/PaymentService.java` | 模拟退款按 `refund_mode` 返回 `SUCCESS/REFUNDING`；支付单号改为 `PAY`+32 位十六进制（与原型/Node 一致）；未知支付单返回 404 `PAYMENT_NOT_FOUND` |
| `booking/Booking.java`、`BookingMapper.java`、`BookingService.java` | 预约记录增加 `cancelledAt/fulfilledAt/conflictReason`；下单校验与文案、支付冲突原因判定、取消语义、取消支付、按尾号/预约号验券与迟到通融全部在此实现 |
| `booking/BookingController.java`、`MockPaymentController.java` | `/customer/**` 三个旧入口迁到 `PortalController`（返回票根视图）；`simulate-success` 返回票根视图 |

## 2. 84 屏 → 接口映射

| 原型屏 | 接口 |
| --- | --- |
| 启动页 / 微信登录 / 手机号登录 | `POST /auth/wx-login`、`POST /auth/refresh`、`POST /auth/logout`（既有） |
| 微信授权手机号（获取并绑定 / 暂不授权先逛逛） | `POST /customer/phone/authorize`；`GET /customer/me`、`GET /customer/home` 的 `user.phoneAuthorized/phoneMasked/phoneLast4` |
| 首页（营业中、查看球台、查看预约券+倒计时、预约须知、今日 N 组） | `GET /customer/home`（`store`、`active`、`queueCount`、`notice`、`bookingRules`） |
| 2.5D 选台预约地图（顶部「已为你保留 03 号台 剩余 24:36」、状态色块、谁在打/谁预约、吧台/入口/牌匾由前端静态渲染） | `GET /customer/map`（`tables[].state/stateText/reserverName/arriveBy/remainingSeconds/occupiedSinceLabel/occupiedUntilLabel/action`、`myActive`、`canReserve`） |
| 球台详情（07 号台 · 斯诺克 · 已占用 / 可预约 / 已保留…） | `GET /customer/tables/{id或台号}`（台属性 + `depositAmount/holdMinutes/payMinutes/bookingRules`） |
| 预约规则确认弹层（三条） | `bookingRules`（`home`、球台详情） |
| 收银台（待支付·当前不占台、押金、称呼、尾号、模拟支付、确认支付、取消支付） | `POST /customer/reservations` 返回 `paymentNo/payDeadline/payRemainingSeconds/payRemainingLabel`；`POST /customer/payments/{paymentNo}/cancel`；`POST /dev/payments/{paymentNo}/simulate-success` |
| 支付结果（成功 / 未订到台） | 支付回调返回票根视图：`status=ACTIVE` 或 `PAY_CONFLICT` + `conflictReason/conflictText/refundStatus` |
| 预约详情（倒计时、截止时间、票尾码） | `GET /customer/reservations/{id}`（`remainingSeconds/remainingLabel/arriveBy/ticketNo/canCancel/canAppeal`） |
| 票根 / 我的预约（待到店/已验券/已取消/已超时/未订到台） | `GET /customer/reservations?tab=&page=&size=`、`GET /customer/reservations/active` |
| 取消确认（保留预约 / 确认取消并退款） | `POST /customer/reservations/{id}/cancel`（`refundStatus/refundStatusText/depositStateText`） |
| 押金申诉（对超时扣款有异议 / 退款未到账） | `POST /customer/reservations/{id}/appeals`、`GET /customer/appeals`、`GET /customer/reservations/{id}` 的 `appealReasons/canAppeal/appeal` |
| 预约须知 01–04 | `store.notice[]`（`GET /customer/home`、`GET /customer/store`） |
| 门店页 | `GET /customer/store` |
| 订单记录 | `GET /customer/reservations`（按 `tab` 筛选） |

吧台侧（验券、现场开台、暂停预约、处理申诉、拨钟、开班收班、重置演示数据）由 `/api/v1/dev/**` 模拟，便于用顾客账号单端联调全部 84 屏；正式管理端接口仍走 `/staff/**`、`/admin/**`。

## 3. 核心算法（Java 实现位置）

### 3.1 预约状态机（`BookingService`）

```
WAIT_PAY ──支付成功且全部校验通过──▶ ACTIVE ──到店验券──▶ FULFILLED（释放球台，押金原路退回）
   │                                  ├─有效期内取消──▶ CANCELLED（释放球台，押金原路退回）
   ├─15 分钟未付 / 收银台取消支付──▶ PAY_CLOSED（不占台）
   │                                  └─保留截止未到店──▶ TIMED_OUT（释放球台，押金扣留，7 天内可申诉）
   └─支付时任一校验失败──▶ PAY_CONFLICT（不占台，押金全额原路退回）
```

- **下单** `BookingService.create`：校验顺序 手机号已授权 → 营业日开放 → 球台启用 → 未暂停 → 未被占用（已被预约 / 正在使用中分别提示）→ 无 ACTIVE 预约 → 称呼（默认昵称，≤64 字）；`payDeadline = day.cap(now + 15min)`；写 `booking(WAIT_PAY)` + `payment_order(PENDING)` + 审计 `BOOKING_CREATED`。待支付不写 `table_occupancy`。
- **支付成功** `BookingService.paymentSuccess`：
  1. `expire()` 先把到期单落状态；支付单不存在或不属于当前顾客 → 404 `PAYMENT_NOT_FOUND`；已非 `WAIT_PAY/PAY_CLOSED` 直接返回现状（幂等，不重复退款）。
  2. `payments.confirm` 写 `payment_order.SUCCESS + paid_at`（模拟网关，时间取服务端时钟）。
  3. 依次判定冲突原因：`PAY_CLOSED` 或 `paidAt >= payDeadline` → `PAY_TIMEOUT`；营业日非当前/已收班 → `STORE_CLOSED`；球台被占 → `TABLE_RESERVED`（预约占用）/`TABLE_IN_USE`（现场开台）；`reservationPaused` → `TABLE_PAUSED`；停用 → `TABLE_CLOSED`；同顾客已有 ACTIVE → `DUPLICATE_ACTIVE`。
  4. 冲突：`payConflict(id, reason)` 条件更新 → `payments.refund(id, "PAY_CONFLICT", "system")` → 审计 `PAY_CONFLICT`。
  5. 成立：`expiresAt = day.cap(paidAt + 30min)` → `tables.take(tableId, "BOOKING", id)` → `activate(id, expiresAt)` 条件更新 → 审计 `BOOKING_ACTIVE` → 发布 `Created` 事件（既有站内通知）。
- **并发**：`Store.write` 先 `SELECT ... FOR UPDATE` 锁 `store_config` 单店行，支付、取消、验券、申诉全部串行；`booking.active_customer/active_table` 生成列唯一、`table_occupancy` 主键、`refund_order.booking_id` 唯一三重兜底。
- **取消** `cancel`：已取消幂等返回；`TIMED_OUT` 或已过 `expires_at` → 409 `BOOKING_EXPIRED`；非 `ACTIVE` → 409 `BOOKING_NOT_CANCELLABLE`；否则 `CANCELLED + cancelled_at`、释放球台、退款 `CANCELLED`。
- **取消支付** `cancelPayment`：`ACTIVE/FULFILLED/FULFILLED_LATE` → 409 `BOOKING_ALREADY_PAID`；`WAIT_PAY` → `PAY_CLOSED` + 关闭支付单 + 审计 `PAY_CANCELLED`；其它状态原样返回。
- **到期扫描** `expire()`：`WAIT_PAY 且 pay_deadline <= now → PAY_CLOSED` 并关闭支付单；`ACTIVE 且 expires_at <= now → TIMED_OUT`（`timed_out_at = expires_at`）并释放球台、审计。`ExpiryJob` 每 5 秒跑一次（测试与 dev 由写入前 `expire()` 驱动）。

### 3.2 押金与退款（`PortalService.depositStateOf`、`PaymentService.refund`）

- 押金状态由「预约状态 + 退款单状态」实时推导（UNPAID / PAID / REFUNDING / REFUNDED / FORFEITED），不落库，避免状态不一致。
- 一笔预约最多一笔全额退款（`refund_order.booking_id` 唯一，且外键快照 `(booking_id, payment_no, amount)` 必须与支付单一致）。
- `PaymentService.refund` 的到账结果由 `MockPaymentGateway` 读取 `store_config.refund_mode` 返回 `SUCCESS` 或 `REFUNDING`（默认 `SUCCESS`，既有测试不受影响）。
- `FULFILLED_LATE`（迟到通融验券）不自动退款，`deposit_revenue = deposit_amount`；仍可走既有 `/staff/reservations/{id}/refund-deposit`，或顾客申诉 `ACCEPTED`。

### 3.3 到店验券（`BookingService.verifyByTail / verifyByBooking / fulfill`）

- `tail` 必须 4 位数字（否则 422 `TAIL_INVALID`）；正常验券只查 `ACTIVE`，`late=true` 只查 `TIMED_OUT`；`RIGHT(c.phone,4)=tail`，可选 `tableCode` 收敛。
- 命中 0 → 404 `BOOKING_NOT_FOUND`；>1 → 409 `AMBIGUOUS_BOOKING`，`data.candidates=[{bookingId,tableCode,ticketNo,name}]`。
- 正常：`FULFILLED + fulfilled_at` → 释放球台 → 退款 `FULFILLED`；迟到：`FULFILLED_LATE + fulfilled_at + deposit_revenue=deposit_amount`。重复验券对已核销单返回 404（不在待到店集合中）。
- 既有 `/staff/reservations/{id}/open-session`（开消费单）与 `arrive` 保留，并补充写入 `fulfilled_at`。

### 3.4 押金申诉（`PortalService.createAppeal / resolveAppeal`）

- 可申诉原因实时推导：`OVERDUE_DISPUTE`（`TIMED_OUT` 且距 `timed_out_at ≤ 7 天`）；`REFUND_NOT_RECEIVED`（存在退款单且距 `created_at ≤ 7 天`）；已有 `PENDING` 时为空。
- 创建校验顺序：归属（越权 404）→ 原因合法（422 `APPEAL_REASON_INVALID`）→ 描述 ≤200（422 `APPEAL_DESCRIPTION_TOO_LONG`）→ 无处理中申诉（409 `APPEAL_EXISTS`）→ 原因可用（不可用：状态不符 409 `APPEAL_NOT_ALLOWED`，状态符合但超期 409 `APPEAL_WINDOW_CLOSED`）。`booking_appeal.open_booking` 生成列唯一索引保证同一预约仅一条 `PENDING`。
- 处理 `ACCEPTED`：
  - 无退款单 → 插入 `refund_order(..., status='SUCCESS', reason='APPEAL')`，`booking.deposit_revenue = 0`，审计 `REFUND`；
  - 已有 `REFUNDING` → 置 `SUCCESS`，审计 `REFUND_CONFIRMED`；
  - 已有 `SUCCESS` → 仅记录结果。
  - 之后条件更新申诉 `PENDING → ACCEPTED/REJECTED`，审计 `APPEAL_RESOLVED`。重复处理 409 `APPEAL_ALREADY_RESOLVED`。

### 3.5 展示状态（`PortalService.tableItem`）

`未开放→CLOSED`；现场开台占用→`OCCUPIED`（`occupiedSinceLabel/occupiedUntilLabel` 取消费单 `started_at/planned_end_at`）；预约占用→我是预约人 `HELD` 否则 `RESERVED`（`reserverName/arriveBy/remainingSeconds`）；`reservation_paused→PAUSED`；门店未营业→`CLOSED`；否则 `FREE`。`canReserve/blockReason/action` 在此基础上叠加「已授权手机号 / 无其它有效预约 / 可查看已有票根」等个人条件。

## 4. 数据模型（`V5__customer_portal.sql`）

- `customer.phone_authorized BOOLEAN NOT NULL DEFAULT TRUE`
- `store_config.refund_mode VARCHAR(16) NOT NULL DEFAULT 'SUCCESS'`（`CHECK IN ('SUCCESS','REFUNDING')`）
- `booking.cancelled_at DATETIME(3)`、`booking.fulfilled_at DATETIME(3)`、`booking.conflict_reason VARCHAR(32)`
- `booking_appeal(id, booking_id, customer_id, reason, description, status, created_at, resolved_at, resolved_by, resolution_note, open_booking 生成列 UNIQUE)`，索引 `ix_appeal_customer(customer_id, created_at)`
- 全部为新增列/新增表，不改既有约束；MySQL 与 H2（`MODE=MySQL`）均兼容（生成列唯一索引替代 PostgreSQL 风格部分索引）。

## 5. 与工作区 Node 实现的差异（有意为之，联调时注意）

| # | 主题 | Node 版（`server/`） | 本仓库 Java 版 | 原因 |
| --- | --- | --- | --- | --- |
| 1 | 手机号授权标记 | 新顾客 `phone_authorized=0`，授权后为 1；种子 1234 未授权 | 新顾客默认 `TRUE`（模拟网关必给手机号）；种子账号 1234 已授权 | 既有 `StoreFlowTest` 用 `wx-login(1234)` 直接下单且员工端 `view` 依赖 `phone` 非空；授权接口与 `PHONE_NOT_AUTHORIZED` 门禁逻辑仍完整保留，可用 `UPDATE customer SET phone_authorized=FALSE` 复现未授权态 |
| 2 | 授权码 `code` | 仅 11 位手机号 | 11 位手机号或 4 位模拟账号（经 `WechatAuthGateway` 换手机号） | 兼容既有模拟登录 |
| 3 | 支付超时边界 | `paidAt > payDeadline` 才算超时 | `paidAt >= payDeadline` 算超时 | 沿用既有 Java 判定（既有测试锁定 15:00 整支付为 `PAY_CONFLICT`） |
| 4 | 验券时间戳 | `hr:mi` 文本由 `+08:00` 计算 | `LocalDateTime` 由既有 `JsonConfig` 序列化为 `+08:00` ISO（无毫秒） | 与仓库既有序列化一致 |
| 5 | dev 现场开台 | 支持 `minutes` 预计结束（`occupiedUntilLabel`） | 仅普通开台（`REGULAR`，无预计结束），`occupiedUntilLabel` 为 `null` | `V3` 约束要求 `REGULAR` 消费单 `planned_end_at` 必须为空；团购单的 `planned_end_at` 仍正常展示 |
| 6 | dev 重置演示数据 | 启动即种演示数据；`reset` 恢复种子并保留会话 | 启动不种演示预约；`/dev/reset` 写入与 Node 相同的种子（11 台分布、3 张历史票根）；重置后临时 4 位账号需重新登录，1234/5678/9012/5566 可继续用 | 避免影响既有测试与生产初始化；`customer` 表被清空故临时账号失效 |
| 7 | 每日重置存量顾客 | `seed.js` 全量重建 | `PortalDevService.seed` 通过 `JdbcTemplate` 写入（id 规则同 Node：`seed-active-<date>-<台号>` 等） | 仅 dev/test 使用 |
| 8 | 时钟接口 | `/dev/clock` 始终可用 | 仅 `dev` 下默认时钟为 `MutableClock` 时可拨；测试用 `TestClock implements AdjustableClock`，其它环境返回 409 `CLOCK_NOT_CONTROLLABLE` | 不污染生产时钟 |

业务口径（15 分钟 / 30 分钟 / 24:00 封顶 / 7 天申诉 / 冲突原因与顺序 / 票根字段 / 文案）与 Node 版逐项一致。

## 6. 与现有团队约定的扩展点（已确认）

1. 台型文案：按发起人裁定「金腿、银腿都是中八，09–11 叫普台不叫赛台」，新增演示数据迁移 `backend/src/main/resources/db/demo/V6__putai_demo.sql`，把 `billiard_table.type` 的「赛台」更新为「普台」；**`V2__demo.sql` 保持原样不动**，避免已执行过 V2 的开发库出现 Flyway 校验和冲突。`PortalPolicy.tableType` 负责「普台→普台中式八球」「金腿→金腿中式八球」「银腿→银腿中式八球」，并保留「赛台」别名兼容未执行 V6 的旧库；顾客端任何响应都不出现“赛台”。
2. 已接受：`refund_order.reason` 新增取值 `APPEAL`（申诉补退）；`store_config.refund_mode` 为新增门店配置（默认 `SUCCESS`）。
3. 已接受：`customer.phone_authorized` 为新增标记（默认 `TRUE` 兼容既有账号）。
4. `/api/v1/dev/**` 保持现状：沿用 `SecurityConfig` 现有规则（要求 `CUSTOMER` 角色），仅在 `(dev | test) & !prod` 注册，上线 `prod` 不暴露；**未改动任何既有权限配置**。
5. 吧台验券仅完成「预约核销 + 押金处理」，不自动开消费单；正式吧台开台仍走 `/staff/reservations/{id}/open-session`（该入口本次只补写 `fulfilled_at`）。
6. §5 所列 Node 与 Java 的有意差异全部保留（两套各自通过自身测试，不互相改动对方代码）；除此之外没有改动既有业务文件的其他行为。

## 7. 验收与测试

`mvn -f backend/pom.xml test` 结果：**23 tests / 0 failures / 0 errors**（`ContextTest` 2 + `StoreFlowTest` 12 + `CustomerPortalTest` 9）。

`CustomerPortalTest`（H2 独立库 `jdbc:h2:mem:portal`，`TestClock` 可拨）：

| 用例 | 覆盖 |
| --- | --- |
| `homeMapPolicyAndPhoneAuthorizationGate` | 首页/门店/地图/球台详情字段；台型文案（金腿/银腿/普台、无“赛台”）；未授权不可下单 422 `PHONE_NOT_AUTHORIZED` → 授权只回脱敏；昵称校验；401/403 与统一响应包键 |
| `bookingLifecycleIdempotencyAndTicketViews` | 待支付不占台；票根倒计时；幂等重放/同键异体 `IDEMPOTENCY_KEY_REUSED`/缺键 `IDEMPOTENCY_KEY_REQUIRED`；支付成立 30:00；地图 HELD/RESERVED/VIEW_ACTIVE；取消退款与重复取消幂等；票根筛选/分页/越权 404 |
| `payDeadlineMidnightCapAndTimeoutForfeitsDeposit` | 23:50 下单 `payDeadline=次日 00:00`、10:00 倒计时；23:50 支付保留至次日 00:00；23:59:59 剩 1 秒；跨零点 `TIMED_OUT`/`FORFEITED`/可申诉；次日未开班 `CLOSED/STORE_CLOSED` |
| `conflictReasonsRefundAndTableOccupancy` | 抢付 `TABLE_RESERVED` + 退款唯一；重复回调幂等；`DUPLICATE_ACTIVE`；`USER_HAS_ACTIVE_BOOKING`；`TABLE_PAUSED`；`PAY_TIMEOUT`（自动关闭后支付）；取消支付 `PAY_CLOSED`→再付超时；已成立不可取消支付；现场开台占用 `OCCUPIED/TABLE_IN_USE/occupiedSinceLabel` |
| `pauseOccupiedAndHeldTableRules` | 暂停不影响已有预约（HELD 可取消）；暂停期间 `TABLE_RESERVATION_PAUSED`；暂停台可现场开台且占用优先展示；关台后恢复 PAUSED；恢复后 FREE |
| `appealFlowAcceptRejectAndWindow` | 超时可申诉；原因/描述校验；越权 404；创建 `PENDING`、重复 `APPEAL_EXISTS`；受理 `ACCEPTED` 补退 `SUCCESS`/`reason=APPEAL`/`deposit_revenue=0`；重复处理 409；驳回维持 `FORFEITED` 且仍可申诉；8 天后 `APPEAL_WINDOW_CLOSED` |
| `refundNotReceivedAppealAndRefundingMode` | `REFUNDING` 模式取消 → 押金退回中 + 可申诉 `REFUND_NOT_RECEIVED`；受理后确认到账 `SUCCESS`；`REFUND_MODE_INVALID` |
| `verifyByTailAmbiguousTableAndLateFulfilment` | 尾号格式/不存在；同尾号两笔 `AMBIGUOUS_BOOKING`（候选 2 条、指定台号）；正常验券 `FULFILLED` + 退款 + 释放；已验券再验 404；超时后正常验券 404；`late=true` → `FULFILLED_LATE/FORFEITED/deposit_revenue=20.00` |
| `devLifecycleClockAndResetSeed` | 拨钟/快进/`HH:mm`/非法输入；重置演示数据后 11 台状态分布与 3 张票根（FULFILLED/TIMED_OUT/CANCELLED 及押金状态）、分页；收班 `ACTIVE_RESERVATION_EXISTS`；关台/开台/重复开台；押金配置；待支付随收班关闭；重新开班 `alreadyOpen` |

## 8. 合入建议

```bash
# 在团队仓库中新建分支（示例）
git checkout -b feat/customer-portal develop
# 将本次改动放入 backend/ 与 docs/ 后
mvn -f backend/pom.xml test
git add backend/src/main/resources/db/migration/V5__customer_portal.sql \
        backend/src/main/resources/db/demo/V6__putai_demo.sql \
        backend/src/main/java/com/billiard/manage/customer \
        backend/src/main/java/com/billiard/manage/{auth,booking,common,payment,table} \
        backend/src/main/java/com/billiard/manage/BilliardApplication.java \
        backend/src/test/java/com/billiard/manage/CustomerPortalTest.java \
        docs/customer-portal.md
git commit -m "feat(customer): 84 屏顾客端预约/票根/押金申诉后端与算法"
```

前端（`packages/api/src`）后续可把 `GET /customer/map`、`GET /customer/reservations`、`POST /customer/reservations/{id}/appeals` 等封装进共享客户端；`/dev/**` 仅本地/联调使用。
