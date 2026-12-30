# 老板小程序联调说明 · S14 和 S21

[整合版接口及联合验收](integration-v9.md) · 先看五分钟锁台、申诉处理、营业日参数和数据库升级差异。

老板使用 ADMIN 身份。所有路径以 `/api/v1` 开头，下表省略该前缀。使用 [共享客户端](../packages/api/src/index.ts) 的 `api.admin`，返回值已解开 `data`。页面不再自行拼接请求。原 PRD 中单桌暂停为 S08，日结后错账为第 8.2 节第 12 条，这里按 C 的页面编号称 S14 和 S21。

## S14 · 两个开关各管什么

| 操作 | 方法 | 请求和结果 |
| --- | --- | --- |
| 查看球台 | `admin.tables()` | GET `/admin/tables`，返回 Board |
| 新增 | `admin.createTable({code:'12', type:'金腿', mapX:10, mapY:15})` | POST `/admin/tables`，坐标 0–100，默认启用且不暂停 |
| 暂停或恢复线上预约 | `admin.setReservationPaused(id, true)` | PATCH `/admin/tables/{id}`，仅传 `reservationPaused`，false 恢复 |
| 整台停用或启用 | `admin.setTableEnabled(id, false)` | 同一 PATCH，仅传 `enabled`，true 重新启用 |
| 修改资料 | `admin.editTable(id, {code:'13'})` | 同一 PATCH，仅提交变化的字段。所有球台写入返回 Table |

- 暂停开关读取 `reservationPaused`。老板无需打卡，在岗营业员仍用原有员工端接口。暂停只阻止新的线上预约，空闲台可现场开常规或团购。已有 ACTIVE 到店开台、取消及到期规则不变。待支付锁台最多 5 分钟，支付确认时仍暂停或停用则 PAY_CONFLICT 并原路退款。
- 整台停用同时禁止预约和开台。RESERVED、IN_USE_REGULAR、IN_USE_GROUP 均拒绝停用，返回 409 TABLE_NOT_AVAILABLE，整次更新回滚。仅改 enabled 保留原暂停设置。停用再启用后，原先暂停的台仍暂停。
- `canReserve` 是只读计算结果，受营业日和预约窗口、启停、占用、暂停以及顾客本人已有预约影响。不可用它反推暂停状态。写成功后刷新台态，409 也要重新拉取。传 `canReserve` 会收到 400。

## S21 · 日结后更正

**金额归原营业日，审计记实际操作时间。** 昨天 90 元改为 85 元，昨天实收减少 5 元，今天不增减。原单、营业日、考勤及收退款记录均保留。重新查询原日账目、看板、渠道、球台统计和导出即可看到新值。

仅老板可登记。先选 CLOSED 营业日，再从 `admin.ledger({ businessDayId })` 取原单。金额使用十进制字符串，最多两位小数，允许 0。传最终金额，不传差额。

| 明细 type | 更正 field | expectedAmount 取值 |
| --- | --- | --- |
| REGULAR | actualAmount | 当前实收 |
| GROUP | faceAmount 或 actualAmount | 选中列原值。actualAmount 为 null 表示未确认，首次用 actual()，已确认的 0 可以更正 |
| DEPOSIT | depositRevenue | 明细 actualAmount。targetId 为预约 ID。仅限已登记的超时押金，上限为原押金，退款后只能调为 0 |

```ts
import { requestId } from '@star/api'

// admin = api.admin，row 为选中的已日结常规账目
const key = requestId()
const change = await admin.correct({
  businessDayId: row.businessDayId, targetId: row.id,
  field: 'actualAmount', expectedAmount: '90.00', amount: '85.00',
  reason: '核对现场收款凭证',
}, key)
const history = await admin.corrections({
  businessDayId: row.businessDayId, targetId: row.id, page: 1, size: 20,
})
```

- `POST /admin/corrections` 返回一条 Correction。原因必填且最多 200 字。写入与审计同一事务。409 VERSION_CONFLICT 表示原值已被修改，重新读账并让老板复核。营业日未关闭或不匹配返回 409，非法字段、金额、空原因、原值未确认或未变化返回 422。员工与顾客访问返回 403。
- `GET /admin/corrections?businessDayId=...&targetId=...&page=1&size=20` 返回 Page<Correction>，按实际操作时间倒序。省略 targetId 查看整日。包含 S21 更正和原团购实收接口的确认、调整，首次确认 oldAmount 为 null，旧接口 reason 可为空。不会返回员工查号等无关审计。
- 每条记录包含 `id / businessDayId / targetId / type / field / oldAmount / newAmount / actor / occurredAt / reason`。审计记录仅供读取。时间带东八区偏移。

## 报表、考勤与团购实收

| 共享方法 | 路径 | 结果 |
| --- | --- | --- |
| `admin.days({page:1, size:20})` | GET `/admin/business-days` | Page<Day>，用 id 选择营业日 |
| `admin.breakdown('channels', businessDayId)` | GET `/admin/reports/channels` | Breakdown[]，key 为渠道 |
| `admin.breakdown('tables', businessDayId)` | GET `/admin/reports/tables` | Breakdown[]，key 为球台 ID，关联 tables() 显示台号 |
| `admin.attendance(businessDayId)` | GET `/admin/attendance` | Attendance[]，含 businessDayId、staffId、clockInAt、clockOutAt，未下班为 null |
| `admin.actual(id, actualAmount, reason?, key?)` | PATCH `/admin/consumptions/{id}/group-actual-amount` | 返回 Order。任意营业日的团购实收确认或修改，保留原调用方式 |

- 统计与考勤通过查询参数传 businessDayId，缺省为当前或最近营业日。历史页始终显式传 ID。分页默认 1/20，每页最多 100。
- Breakdown 含 key、orderCount、faceAmount、actualAmount、seconds。共享 `channelLabels` 提供 REGULAR 常规消费、MEITUAN 美团、DOUYIN 抖音、OTHER 其他、DEPOSIT 超时押金。其他套餐渠道保留原 key，显示时可用 `channelLabels[key] ?? key`。只返回有记录的分组。
- DEPOSIT 只汇总自动登记的超时扣留收入，含登记后调为零的记录，时长和表面金额为零。押金支付不计营收，超时自动入账，成功退款自动冲减。按台汇总和看板消费单数均排除押金。团购表面金额单列，未确认实收不计入收入。
- GET 不带幂等键。写操作由共享层生成 UUID 放入 `Idempotency-Key`，令牌刷新会沿用。需要手动重试时，在首次提交前生成并保留 key，作为上述写方法的最后一个参数传入。同一账号、同一请求重试复用，成功回执约保留 24 小时。修改内容或新操作换新键，同键换路径或内容返回 409 IDEMPOTENCY_KEY_REUSED。


## C 端预约情况与押金申诉

使用 api.admin.bookings({ businessDayId, status, page, size })，省略 status 可看八种状态。只取 phoneLast4。api.admin.appeals、appealDetail 和 resolveAppeal 用申诉 ID，和吧台共用同一处理结果。具体示例见[整合版接口及联合验收](integration-v9.md)。
