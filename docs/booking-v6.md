# V6 三端联调说明

[整合版接口及联合验收](integration-v9.md) · 先看五分钟锁台、申诉处理、营业日参数和数据库升级差异。

## 预约锁台规则

- 顾客进入支付流程即锁定球台，WAIT_PAY 最长 5 分钟且不跨营业日 24:00。同账号仅一笔待支付或有效预约，其他顾客及吧台不可占用。取消或超时未支付释放，不扣押金。付款成功后转 ACTIVE，再保留 30 分钟且不跨 24:00。支付晚到或不符合条件自动退款，不影响其他占用。
- 营业日北京时间次日 00:00 前禁止收班，之后仍须全场清台、无有效预约及在用球台、灯全关。
- 已付款预约超时自动按押金快照入账，成功通融退款后自动冲减原营业日押金收入至 0，重复回调或重试不得重复记账。常规消费实收和团购实收仍手工录入。
- 换台按各段用时与时价的乘积分摊，缺价时单列待分摊。单台总营收包含常规实收和已确认团购实收，两者分列，超时押金独立统计。
- 团购完成外部核销后直接在新系统开台，oldSystemOpened 仅为旧客户端兼容字段，可省略。老板不维护套餐。
- 员工账号暂由开发负责人配置固定吧台账号，老板端账号管理后置。顾客可查看本人全部历史预约及退款状态，接口 GET /api/v1/customer/reservations?page=1&size=20，按创建时间倒序。
- 锁台迁移（新库 V8，原吧台库 V6）关闭升级前未锁台的 WAIT_PAY 历史单及待支付记录，保留有效预约、历史账目及原有账号。自动入账从新版超时事件起执行，已日结旧账保持原值。

## 前端接入

| 负责人 | 操作 |
| --- | --- |
| A | customer.reserve(tableId,name) 后使用 payDeadline 做最多 5 分钟付款倒计时。支付成功读取 ACTIVE 和 expiresAt。退出支付可调用 customer.cancel(id)，返回 PAY_CLOSED 并释放。历史页调用 customer.history({page:1,size:20})，仅返回本人 Page<Booking>。 |
| B | staff.tables() 中 RESERVED + pendingPayment=true 表示待支付锁台。禁止到店开台，等待支付或取消/超时。staff.bookings() 可查 WAIT_PAY。午夜前收班返回 409 BUSINESS_DAY_NOT_ENDED。团购调用现有 staff.group，不必传 oldSystemOpened。超时押金自动入账、退款自动冲减，旧收入登记按钮只作人工纠错。 |
| C | 保留既有财务汇总与按台统计接口。DEPOSIT 为自动扣留押金净收入，不计单台台费。单台统计直接返回 regularActual、groupActual 两列及 actualAmount 合计。 |

所有写入沿用 Idempotency-Key。前端根据服务端 serverTime 校准倒计时，预约成功以 ACTIVE 为准。待支付占用不算已成立预约。若其他用户抢先锁台则返回 409 TABLE_NOT_AVAILABLE。真实微信支付及异步退款仍待接入。
