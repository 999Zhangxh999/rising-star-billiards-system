# 吧台接口联调 · 换台、团购转常规和套餐维护

[整合版接口及联合验收](integration-v9.md) · 先看五分钟锁台、申诉处理、营业日参数和数据库升级差异。

B 在吧台网页使用 `api.staff`。A 继续刷新顾客台态，C 使用原来的账目和单台统计接口。所有路径前缀为 `/api/v1`。启动新版后端时 Flyway 自动按数据库历史升级到 V11，操作示例可在 [Swagger](http://127.0.0.1:18080/swagger-ui.html#/order-controller) 调试。

写操作要求 STAFF 身份且已上班打卡，老板账号无套餐写权限。新操作使用新的 UUID，网络重试保留原键。以下写方法均可将幂等键作为最后一个参数传入，省略时共享客户端自动生成。每次成功后重新查询台态与消费单。冲突时先刷新，再请员工确认。

## 1. 换台按钮

`POST /staff/consumptions/{id}/transfer`，id 是消费单 ID，在使用中的台态可取 refId。请求体示例为 `{"fromTableId":"1","toTableId":"2"}`，使用球台 id 而非展示台号 code。

```ts
const moved = await api.staff.transfer(order.id, order.tableId, target.id)
```

常规和团购使用中可换台。目标必须启用且 FREE，暂停线上预约的空闲台仍可选。返回更新后的 Order。原台释放、目标占用、消费单和换台记录在同一事务提交。换台后沿用 startedAt、plannedEndAt、套餐快照、原预约和接续开关。员工无需关台或重新开单。

单台时长按实际使用分段，常规实收、团购表面金额和团购实收各自按时长乘单价分摊。示例，01 台 40 元/小时用 30 分钟，03 台 20 元/小时用 30 分钟，实收 60 元分别记 40 和 20 元。全店一张原单，单台筛选只读分摊结果。缺少时价时显示待分摊。维修台不可换入。团购按订单台型快照筛选。麻将室不参与换台。

## 2. 团购到期转常规按钮

`PATCH /staff/consumptions/{id}/continuation` 提交 `{"continueAsRegular":true}`。仅未到期的在用团购单允许操作。返回更新后的 Order。

```ts
await api.staff.setContinuation(order.id, true)  // 到期转常规
// 顾客改变主意时，在到期前取消
await api.staff.setContinuation(order.id, false)
```

- 开关默认关闭。提前关台会取消接续。未确认接续的团购按原定时间结束并释放球台。
- 确认后即使换台也会在最新球台接续。后台约每 5 秒扫描，若 23:00 开两小时团购，任务在次日 01:00:04 执行，原团购结束和新常规单开始时间均为 01:00:00。两单归同一营业日，球台在事务提交时直接变为 IN_USE_REGULAR。
- 倒计时归零后轮询 `staff.tables()` 和 `staff.orders({ page: 1, size: 100 })`，按需翻页。以新 refId 获取常规单，其 sourceGroupId 指向原团购单。避免前端重复发起开台。按常规单 startedAt 正计时，离店调用 `staff.close(newOrder.id, '35.00')`。老板单独录入原团购实收。
- 到期前未选择接续、到期后仍想继续时，重新确认当前台空闲，再按现场常规开台流程办理。

## 3. 迟到且原台已被占用

原预约已 TIMED_OUT 时，原台空闲仍可在同一营业日通融开台，再单独决定退押金。原台被占用时按散客办理。员工选可用台调用 `staff.regular(tableId)` 或 `staff.group(input)`，不传原预约 ID。原单保持超时，不触发押金退款。误用预约开台会返回 409 TABLE_NOT_AVAILABLE，提示按未预约顾客处理。

## 4. 吧台维护套餐

| 操作 | 方法及路径 | 共享客户端 |
| --- | --- | --- |
| 开台选项 | GET /staff/group-packages | staff.packages() |
| 管理页含停用项 | GET /staff/group-packages?includeDisabled=true | staff.allPackages() |
| 新建 | POST /staff/group-packages | staff.createPackage(input) |
| 修改、停用、恢复 | PATCH /staff/group-packages/{id} | staff.editPackage(id, changes) |
| 删除 | DELETE /staff/group-packages/{id} | staff.deletePackage(id, key) |

```ts
const offer = await api.staff.createPackage({
  name: '美团双人 2 小时', channel: 'MEITUAN', applicableType: '星牌斯诺克', minutes: 120, faceAmount: '58.00'
})
await api.staff.editPackage(offer.id, { name: '美团双人 3 小时', minutes: 180, faceAmount: '78.00' })
await api.staff.editPackage(offer.id, { enabled: false }) // 停用
```

新增时 applicableType 必填，取球台列表的 type 原值。历史通用套餐可补录台型。新增和修改返回 Offer。渠道取 MEITUAN、DOUYIN、OTHER。名称 1–64 字，minutes 为正整数分钟，金额为元的字符串，最多两位小数。新建默认启用，修改只传变化字段，恢复传 enabled 为 true。修改后刷新开台选择列表和管理列表。

删除无需请求体，成功返回含 id 的对象。启用、停用的套餐都能直接删除，删除后 includeDisabled=true 也不再返回。相同幂等键重试返回原结果。使用新键重复删除或编辑已删除的套餐返回 404，使用旧页面上的套餐开新单返回 422。操作后刷新开台选项和管理列表。

已开单保留原套餐的渠道、名称、分钟数、表面金额和到期时间。开台直接选择套餐及可编辑的 faceAmount，oldSystemOpened 可省略。购买和核销由门店在外部平台完成，老板仅维护到账金额。

## 5. 页面错误处理

| HTTP 状态及业务码 | 处理 |
| --- | --- |
| 403 FORBIDDEN | 核对是否为营业员身份 |
| 409 BUSINESS_DAY_CLOSED | 检查是否已打卡和订单所属营业日 |
| 409 TABLE_NOT_AVAILABLE、VERSION_CONFLICT | 刷新原台和目标台，重新选择 |
| 409 GROUP_EXPIRED、ORDER_CLOSED | 刷新台态与消费单，查看是否生成接续单 |
| 422 TRANSFER_INVALID、CONTINUATION_INVALID | 核对源台、目标台及当前订单类型 |
| 422 PACKAGE_INVALID、AMOUNT_INVALID | 核对套餐、启用状态、分钟数和金额 |
| 404 PACKAGE_NOT_FOUND | 刷新套餐列表并重新选择 |
