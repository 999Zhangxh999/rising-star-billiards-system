# A · 顾客预约

入口为 [pages/tables/index.tsx](pages/tables/index.tsx)。本目录包含所有顾客页面、业务组件、样式与 `routes.json`。公共服务从 `src/services/request.ts` 引入，使用 `api.customer`。

首屏已经支持按台态预约、编辑称呼、模拟支付、取消和查看结果。后续拆分预约信息、支付结果、预约详情与个人中心。按 `serverTime` 校正倒计时，保留时间以 `expiresAt` 为准。仅在 `ACTIVE` 时显示预约成功，押金退款以 `refundStatus` 为准。

联调先让 B 开班。选一个四位模拟账号，姓名不修改时使用模拟昵称，主动清空允许留空。新增页面后更新本目录路由清单并重启小程序编译。
