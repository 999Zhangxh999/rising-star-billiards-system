# 三端接口速查

## 吧台在线与跨日消费

- GET /api/v1/customer/home 和 GET /api/v1/customer/map 的 store 统一返回 counterOnline（吧台实时连接有效）、bookingWindowOpen（北京时间 10:00 至 24:00 前）、hours（展示时间）、accepting（综合开放状态）、bookingHint（不可预约提示）。顾客端以 accepting 和场地 canReserve 为准。提交时若门店已关闭，返回 409 BUSINESS_DAY_NOT_OPEN。支付确认时若窗口已关闭，返回 PAY_CONFLICT 并按押金退款流程处理。
- 吧台页面使用 POST /api/v1/auth/ws-ticket 换取一次性票据，连接 /ws/staff。服务端每 10 秒发送 Ping，30 秒未收到 Pong 时认定该连接离线。多窗口只需一个有效连接。单独登录 Swagger 或打卡无法模拟在线，联调时请保持吧台工作台打开。
- GET /api/v1/staff/consumptions/live 对应 api.staff.liveOrders()，返回 orders 和 transfers，仅包含仍在进行的订单和对应换台记录，涵盖前一营业日开台的订单。历史账目仍使用原分页接口传 businessDayId。旧单结账时按原营业日归账，不能用当前营业日重编号。
- 营业日切换在门店写锁下完成，审计动作 ROLLOVER_DAY。现有表结构可用，无需清库或重跑迁移。

## 其他接口

新版接口和三端操作见 [V11 吧台与三端联合验收](counter-v11.md)。

[整合版接口及联合验收](integration-v9.md) · 先看五分钟锁台、申诉处理、营业日参数和数据库升级差异。

老板端请参阅 [S14、S21 与经营报表联调说明](admin-contract.md)，含共享客户端、幂等键、错误码及接入示例。

开发环境看 [Swagger UI](http://127.0.0.1:18080/swagger-ui.html)。以下路径均带前缀 `/api/v1`。共享类型在 [models.ts](../packages/api/src/models.ts)，请求方法在 [index.ts](../packages/api/src/index.ts)。暂未封装的方法可以经 `api.call<T>` 调用，方法中的路径不要重复写前缀。

吧台新功能参阅 [换台、到期转常规及套餐维护](staff-sessions.md)。

预约 V6 变更参阅 [三端联调说明](booking-v6.md)。

## 麻将室和预约押金

- GET /customer/map 返回门店押金和场地列表。麻将室的 code 为 MJ，typeCode 和 ballKind 均为 MAHJONG。用返回的 id 查详情及下单，旧库已配置的房间可能保留原 ID。
- POST /customer/reservations 可传 {"tableId":"MJ","name":"小张","expectedDepositAmount":"20.00"}。共享客户端调用 api.customer.reserve(room.id, name, board.depositAmount)。金额传元的十进制字符串。旧客户端可省略确认金额，服务端始终从门店配置取价。
- 若返回 409 DEPOSIT_CHANGED，重新读取详情并让顾客确认，用新幂等键提交。不能静默按新金额重试。已有订单始终按订单快照收退。
- 老板使用 PUT /admin/config/deposit，示例请求体 {"amount":"35.50"}。共享方法为 api.admin.deposit("35.50")。该金额同时适用于球台与麻将室。
- 已预约到店用 api.staff.arrive，现场散客用 api.staff.regular 或 api.staff.group。均复用原有开台和结账接口。

## 请求约定

- 登录后发送 `Authorization: Bearer <accessToken>`。业务写入传 UUID 格式的 `Idempotency-Key`。同一次操作重试复用标识。相同标识换路径或请求体返回 409。认证与内存沙盒辅助操作不走业务回执。模拟支付成功需要幂等键。
- 响应包含 `code`、`message`、`data` 和 `traceId`。除 `OK` 外抛出 `ApiError`。409 时刷新台态，422 时修正输入，403 表示越权。支付成功请求返回 `OK` 仍需根据 `data.status` 判断是否取得球台。
- 业务 ID、金额均传字符串，时间带东八区偏移。分页查询 `page=1&size=20`，最大 100，结果包含 `items / total / page / size`。
- Web 刷新凭据为 HttpOnly cookie，小程序刷新凭据放在返回体。访问令牌 30 分钟，刷新 7 天，一次刷新后旧令牌失效。
- WebSocket 先请求 `POST /auth/ws-ticket`，60 秒内连接 `/ws/staff?ticket=...`。收到 `RESERVATION_CREATED` 后重新查队列。掉线时仍可轮询。

## 最短联调顺序

| 角色 | 方法与路径 | 请求体或结果 |
| --- | --- | --- |
| B | `POST /auth/login` | `{"username":"staff01","password":"本地员工密码"}` |
| B | `POST /staff/attendance/clock-in` | `{}`，返回营业日 ID |
| A | `POST /auth/wx-login` | `{"code":"1234"}`，仅模拟身份 |
| A | `GET /customer/tables` | `items[]` 的 `id` 是请求用球台 ID，`code` 是展示台号 |
| A | `POST /customer/reservations` | `{"tableId":"1","name":"小林"}`，保存 `bookingId` 和 `paymentNo` |
| A | `POST /dev/payments/{paymentNo}/simulate-success` | `{}`，检查 `ACTIVE` 或 `PAY_CONFLICT` |
| A | `GET /customer/reservations/{id}` | 本人可看尾号与退款状态 |
| A | `POST /customer/reservations/{id}/cancel` | 待支付时关闭，已支付有效期内退款 |
| B | `GET /staff/reservations` | 按 `businessDayId`、`status` 查询，默认当前营业日 |
| B | `GET /staff/reservations/{id}/phone` | 当班人员主动查看，写审计，不要在前端记录完整号码 |
| B | `POST /staff/reservations/{id}/open-session` | `{"tableId":"1","type":"REGULAR"}`，返回 `consumptionOrderId` |
| B | `POST /staff/consumptions/{id}/close` | 常规 `{"actualAmount":"138.50"}`，团购 `{}` |
| C | `POST /auth/login` | 使用 `admin01` 与本地老板密码 |
| C | `GET /admin/overview` | `regularActual + groupActual + depositRevenue = totalActual` |

## 老板预约明细和押金申诉

| 操作 | 路径 | 共享方法 |
|---|---|---|
| 全部预约 | GET /admin/reservations，传 businessDayId，选传 status、page、size | api.admin.bookings |
| 提交与查看本人申诉 | POST /customer/reservations/{id}/appeals，GET /customer/appeals | api.customer.appeal、appeals |
| 处理队列和详情 | GET /admin/appeals 或 /staff/appeals，详情再拼 /{id} | api.admin 或 api.staff 的 appeals、appealDetail |
| 做出决定 | PATCH /admin/appeals/{id} 或 /staff/appeals/{id}，传 result 与可选 note | resolveAppeal(id, input, key) |

同一预约驳回后不可再提交。退款到账后才冲减原营业日扣留收入。更多示例见 [三端联调手册](integration-v9.md)。

## 其他操作

| 用例 | 接口与字段 |
| --- | --- |
| 查看当前班次 | `GET /staff/business-days/current`，返回 `day / onDuty / serverTime` |
| 常规现场开台 | `POST /staff/consumptions/regular`，只传 `{"tableId":"1"}` |
| 团购现场开台 | `GET /staff/group-packages` 取当前启用的套餐。`POST /staff/consumptions/group` 传 `{"tableId":"2","packageId":"dy2","faceAmount":"58.00"}` |
| 预约转团购 | 走预约 `open-session`，在团购请求体上增加 `"type":"GROUP"` |
| 迟到通融 | 原台空闲时在原营业日先 `open-session`，原台已占用则按散客另开现场单。通融开台后，需退押金时另调 `POST /staff/reservations/{id}/refund-deposit` |
| 超时押金自动入账后的人工更正 | `POST /staff/reservations/{id}/deposit-revenue`，传 `{"amount":"20.00","reason":"确认扣留"}`，退款成功自动冲减为 0 |
| 关台前后 | `GET /staff/consumptions` 查询；`PATCH /staff/consumptions/{id}/amount` 传 `field / amount / reason`，仅限本营业日允许的字段 |
| 收班 | `POST /staff/business-days/close-and-clock-out` 传 `allTablesCleared / noTablesInUse / lightsOff` 三个布尔值，均须为 true |
| 暂停与恢复 | `POST /staff/tables/{id}/pause` 或 `resume` |
| 账目 | `GET /admin/business-days` 获取 ID，向 `/admin/overview`、`/admin/reports/ledger`、`/admin/reports/channels`、`/admin/reports/tables` 传 `businessDayId`。明细还可传 `tableId / channel` |
| 团购到账 | `PATCH /admin/consumptions/{id}/group-actual-amount`，传 `{"actualAmount":"42.50","reason":"平台到账"}`，允许修改已收班历史 |
| 押金配置 | `PUT /admin/config/deposit`，传 `{"amount":"25.00"}`，旧预约保留原价 |
| 球台管理 | `GET /admin/tables`、`POST /admin/tables`、`PATCH /admin/tables/{id}`，字段 `code / type / mapX / mapY / enabled / reservationPaused`，canReserve 只读 |
| 日结后更正 | `POST /admin/corrections` 登记更正，`GET /admin/corrections?businessDayId=...` 查审计，金额归原营业日 |
| 考勤 | `GET /staff/attendance/me`，`GET /admin/attendance?businessDayId=...` |

所有模拟登录、模拟支付和假数据仅用于内测。顾客身份字段 `code` 目前为四位测试数字，不是微信授权码。

## V12 营业日查询与编号

- 员工使用 `GET /api/v1/staff/business-days` 获取按开班时间倒序排列的营业日，含 id、businessDate、status。共享客户端为 `api.staff.days()`。
- 消费单用 `GET /api/v1/staff/consumptions?businessDayId=...&page=1&size=20`，押金记录用 `GET /api/v1/staff/reservations?businessDayId=...&page=1&size=20`。传营业日 ID，不能直接传日历日期。省略时查当前营业日。
- 预约和消费的 dailyNo 为整数。使用共享函数 dailyNumber 格式化为至少三位。预约、消费、账目、更正与管理端申诉页面按原单种类显示编号。旧版 ticketNo 字段保留兼容。所有写入继续使用原 UUID 和幂等键。
- 预约列表的日期、月份按预约创建时间查询。账目按营业日归档，跨午夜继续归原营业日。

## V13 账号和退款任务

| 接口 | 约定 |
|---|---|
| POST /api/v1/auth/accounts/{username}/credentials | currentPassword 为当前登录者的密码。传 newPassword 改密，省略则撤销目标账号的全部现有登录。营业员只能操作自己，老板可操作自己及员工。新密码至少 12 字符、最多 72 个 UTF-8 字节。成功后目标账号须重新登录。 |
| GET /api/v1/admin/refund-tasks | 老板查询待处理退款，优先展示重试次数高的 100 条，含 refundId、bookingId、paymentNo、amount、attempts、nextAt、lastError。 |
| GET /api/v1/admin/refund-tasks/summary | stalled 包括未建任务、已达次数上限和处理超过 30 分钟的退款。inconsistent 为本地支付、退款和预约记录不一致笔数。 |
| POST /api/v1/admin/refund-tasks/{id}/retry | 老板核对原退款单后恢复处理，id 为 refundId，使用 Idempotency-Key。仅已达到 10 次且 nextAt 已到的待退款单可操作。 |

共享客户端提供 changeCredentials、admin.refundTasks、admin.refundSummary、admin.retryRefund。当前通过 Swagger 或共享客户端操作。退款任务每 15 秒扫描，每轮最多 20 笔，单笔领取 2 分钟，失败后从 30 秒起指数退避，上限 1 小时。真实渠道接入前必须按原单号查询退款状态并验证渠道签名及金额。
