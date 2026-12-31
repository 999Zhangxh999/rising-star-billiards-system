# ABC 三端接口变更与联合验收

[业务规则](业务规则.md) · [统一启动与数据核对](live.md)

适用于 develop，使用同一 MySQL 后端。ABC 各自维护页面，H5 和顾客小程序是两个入口。

## V10 麻将室联合验收

在独立开发库测试。记录原押金，确认吧台已打卡，结束后恢复测试配置。

1. **C** 在首页「押金设置」保存 35.50 元。重新打开设置页核对金额。在左上角选中麻将室，暂停线上预约。**A** 看到暂停，**B** 仍可现场开台。恢复预约后再继续。
2. **A** 在顾客 H5 地图左上角选择麻将室，核对押金 35.50 元。在确认页停留时，**C** 将押金改为 32.50 元。**A** 提交旧金额应收到调价提示，没有新锁台。刷新并按 32.50 元重新下单。
3. **C** 再调价。**A** 原待支付单仍为 32.50 元，支付后无法同时预约其他球台。**B** 核对尾号，从原单选常规开台，检查押金按 32.50 元退回。结束后手工录入 138.50 元，**C** 核对该营业日的麻将室实收。
4. **B** 再次点空闲麻将室，选择已在外部核销的团购，确认套餐金额与倒计时。**A** 不可重复预约，**C** 地图显示团购中。结束并核对报表，检查麻将室和相邻球台的状态互不影响。

## 1. 每个人先做什么

| 成员 | 已有后端能力 | 页面接入与检查 |
|---|---|---|
| A 顾客小程序 | 登录、手机号授权、首页、地图、支付、票根、取消、申诉 | 用服务端截止时间计时。待支付显示锁台，可继续付款或取消。驳回后隐藏再申诉入口 |
| B 吧台网页 | 打卡、开关台、换台、团购接续、套餐维护、申诉列表与处理 | 区分锁台与已支付预约。核对到店后从原单开台。处理申诉前须在岗 |
| C 老板小程序 | 八种预约状态的筛选和分页、申诉、S14、S21、报表 | 选营业日后传其 ID。只展示手机尾号四位。申诉处理后重新读取原营业日报表 |
| 负责人 | Spring Boot、MySQL、共享客户端、Swagger、验证 | 检查迁移路径、接口和权限，组织三端共用一套后端联调 |

09、10、11 号演示台统一叫“普台”。所有金额以元为单位，使用字符串，例如 `"20.00"`。ID 也保持字符串。时间采用北京时间。分页从 1 开始，每页 1–100 条，默认 20 条。

### 启动和授权

首次运行需 Docker Desktop、Java 21、Maven 3.9、Node.js 22 和 pnpm。以下命令在仓库根目录的 Windows CMD 执行。

~~~bat
pnpm install --frozen-lockfile
scripts\start-all.cmd
~~~

打开 [Swagger](http://127.0.0.1:18080/swagger-ui.html)，[吧台](http://127.0.0.1:5174/) 与 [顾客 H5](http://127.0.0.1:8787/) 共用同一 API。不同电脑上的 127.0.0.1 各自指向本机。

1. 老板和吧台通过 `POST /api/v1/auth/login` 登录，用户名分别为 `admin01` 和 `staff01`。密码读取本机根目录 `.env.local` 的 ADMIN_PASSWORD 和 STAFF_PASSWORD。顾客用 `POST /api/v1/auth/wx-login`，请求体为 `{"code":"1234"}` 或 `{"code":"5678"}`。
2. 复制响应的 `data.accessToken`，点 Authorize，仅粘贴令牌。切换角色时重新授权。401 检查是否带令牌，403 检查角色，409 读取响应中的业务错误码。
3. 以下路径省略 `/api/v1`。写操作按 Swagger 要求提供 UUID 格式的 `Idempotency-Key`。同一请求的网络重试使用原键，内容变化或新操作换键。共享客户端自动添加，可显式传入重试键。Swagger 返回值取 `data`，共享客户端直接返回业务数据。

## 2. A 的预约流程

| 场景 | 共享方法 | 关键判断 |
|---|---|---|
| 资料与手机号 | `customer.me()`、`nickname(name)`、`authorizePhone(code)` | 现阶段使用模拟授权 |
| 选台 | `home()`、`store()`、`map()`、`table(id)`、`tables()` | 看 canReserve、pendingPayment。地图不透露其他顾客姓名 |
| 下单 | `reserve(tableId, name)` | 成功返回 WAIT_PAY、bookingId、paymentNo、payDeadline |
| 模拟付款 | `simulate(paymentNo)` | 只有 ACTIVE 表示正式预约成功，expiresAt 是到店截止时间 |
| 取消 | `cancelPayment(paymentNo)`、`cancel(bookingId)` | 待支付释放占用，已支付且有效时发起原路退款 |
| 票根 | `active()`、`history({tab:'ALL', page:1})`、`detail(bookingId)` | 本人全部记录，包括支付关闭的记录 |
| 申诉 | `appeal(bookingId, input, key)`、`appeals()` | 按 canAppeal 和 appealReasons 展示。详情的 appeal 字段返回最新结果 |

下单即锁台，支付期限为下单后 5 分钟，付款成功后从支付时刻保留 30 分钟，两者都不能超过当日 24:00。23:50 下单最晚 23:55 前支付，若 23:52 成功支付，到店截止为 24:00。23:58 下单仅有两分钟付款。到达截止时刻即失效。不能从页面打开时重新计时。

同账号同一时间只能有一笔待支付或有效预约。第一笔锁台后，其他人不能重复锁定，吧台也不能现场占用。未支付超时不产生收入。付款回调晚到时冲突退款，不释放其他人的占用。暂停线上预约会阻止新约，已成立的预约保留，尚待支付的订单在暂停期间付款会冲突退款。

## 3. C 的预约情况页

`GET /admin/reservations?businessDayId=<营业日ID>&page=1&size=20` 返回 `Page<AdminBooking>`。必须传营业日 ID，不能用日期字符串替代。省略 status 表示全部，筛选单一状态时重置页码。旧的员工队列默认排除 PAY_CLOSED，不适合作为老板端全量报表。

```ts
const days = await api.admin.days({ page: 1, size: 20 })
const selected = days.items[0] // 实际页面改为用户选中的营业日
if (selected) {
  const all = await api.admin.bookings({ businessDayId: selected.id, page: 1 })
  const expired = await api.admin.bookings({ businessDayId: selected.id, status: 'TIMED_OUT' })
  console.log(all.total, expired.total)
}
```

| 代码 | 含义 | 页面重点 |
|---|---|---|
| WAIT_PAY | 待支付 | 临时锁台，显示 payDeadline |
| PAY_CLOSED | 未支付关闭 | 不计押金收入 |
| ACTIVE | 已付押金，待到店 | 显示 expiresAt，计入有效预约数 |
| FULFILLED | 正常到店开台 | fulfilledAt、refundStatus |
| FULFILLED_LATE | 迟到通融开台 | 查看是否另行退款 |
| CANCELLED | 有效期内取消 | cancelledAt、refundStatus |
| TIMED_OUT | 未按时到店 | timedOutAt、depositRevenue |
| PAY_CONFLICT | 支付结果冲突 | conflictReason、refundStatus |

每条含 bookingId、businessDayId、tableId、tableCode、name、phoneLast4、depositAmount、createdAt、paidAt、appealId、appealStatus 等。未发生的时间或状态为 null。列表 total 是筛选后的记录数，不能当成去重顾客人数。老板无查看完整手机号的权限。员工按需查看完整号码会记审计。

## 4. A 发起，B 或 C 处理押金申诉

| 操作 | HTTP 路径 | 共享方法 |
|---|---|---|
| 顾客提交 | POST /customer/reservations/{bookingId}/appeals | api.customer.appeal |
| 顾客查询本人记录 | GET /customer/appeals | api.customer.appeals |
| 查看处理列表 | GET /admin/appeals 或 /staff/appeals | api.admin.appeals 或 api.staff.appeals |
| 查看详情 | GET /admin/appeals/{id} 或 /staff/appeals/{id} | appealDetail(id) |
| 做出决定 | PATCH /admin/appeals/{id} 或 /staff/appeals/{id} | resolveAppeal(id, input, key) |

管理列表可用 businessDayId、status、page、size。未传营业日可查跨日待办。列表按提交时间倒序。处理用 **appealId**，发起申诉用 **bookingId**，支付用 **paymentNo**。

```ts
// A 的会话。预约详情为 ticket
if (ticket.appealReasons.includes('OVERDUE_DISPUTE')) {
  await api.customer.appeal(ticket.bookingId, {
    reason: 'OVERDUE_DISPUTE', description: '到店时已向吧台报到，请核对记录'
  })
}

// C 的会话。B 可用 api.staff，必须先打卡
const page = await api.admin.appeals({ status: 'PENDING', page: 1, size: 20 })
const item = page.items[0]
if (item) {
  const detail = await api.admin.appealDetail(item.appealId)
  // 人工核实、点击同意后才执行。retryKey 为本次操作保存的 UUID
  await api.admin.resolveAppeal(detail.appealId, { result: 'ACCEPTED', note: '已核对到店记录' }, retryKey)
}
```

- 超时扣款异议用 OVERDUE_DISPUTE，从超时时刻起算。退款未到账用 REFUND_NOT_RECEIVED，从退款单创建时刻起算。两项均允许 7 天内提交，描述和处理备注最多 200 字。
- 同一预约只能有一条 PENDING。驳回用 REJECTED，该预约不能再提交。已处理后再次提交处理决定返回 409。两人同时处理时，以先提交成功的决定为准，另一端刷新详情。
- 同意用 ACCEPTED。已有退款单则复用，禁止重复退款。退款中的 REFUNDING 与已到账 SUCCESS 要分别展示。只有 SUCCESS 才冲减原营业日的超时押金收入，即使已日结也归原日。金额更正不直接触发退款。
- 例子：周一扣留 20 元，周二同意。到账前周一仍有 20 元。确认成功后周一减少 20 元，周二不变。处理人、时间、处理意见及金额变化留痕。
- 409 常见错误为 APPEAL_EXISTS、APPEAL_REJECTED、APPEAL_WINDOW_CLOSED、APPEAL_ALREADY_RESOLVED 和 BUSINESS_DAY_CLOSED。显示后端 message 并刷新状态，避免连续重试。

## 5. 三端共用沙盒验收

1. B 打卡开班，A 预约 01 号台，C 先查看 WAIT_PAY。第二个顾客抢同一台应失败。A 模拟付款后核对 ACTIVE 和吧台通知。
2. B 正常开台，核对押金退款。常规关台录入 138.50。另选团购，外部核销后在吧台录入表面金额 55.00。结清在用球台。
3. H2 沙盒使用顾客令牌调 `POST /dev/clock`，例如 `{"now":"2026-12-31T00:01:00"}`，日期换为营业日次日。B 收班，C 登记团购实收 38.50 再改 39.00。总实收应为 177.50，表面金额仍为 55.00，B 无权改已日结金额。
4. 另开一轮。C 暂停空闲台的线上预约，A 不可预约，B 仍能现场开台。占用中整台停用返回 409。换台、到期接续、日结更正分别按配套说明验证。
5. 测申诉时另选一张已付款的预约，在非午夜时段调用 `POST /dev/clock` 并传 `{"advanceSeconds":1860}`。A 提交超时异议。B、C 分别查看，选一人处理。用另一张单验证驳回后不能再次提交。
6. 如要观察退款中状态，先在沙盒调 `POST /dev/refund-mode` 传 `{"mode":"REFUNDING"}`，再由 B 或 C 同意申诉。核对未冲减，随后用顾客令牌调 `POST /dev/refunds/{bookingId}/simulate-success`。确认冲减一次，最后将 mode 恢复为 SUCCESS。

### 环境边界

H2 内存沙盒才有拨钟、重置、模拟员工操作和模拟退款确认。`/dev/reset` 会清空沙盒中的业务记录，不要在联合验收中途使用。MySQL 开发环境保留模拟登录和模拟押金支付，不提供上述重置等接口。prod 不注册演示控制器。真实微信身份、商户支付退款、异步补偿和公网 HTTPS 尚未接入。

## 延伸阅读

[MySQL 升级与备份](mysql.md) · [吧台换台与接续](staff-sessions.md) · [老板端 S14 和 S21](admin-contract.md) · [验收清单](acceptance.md)
