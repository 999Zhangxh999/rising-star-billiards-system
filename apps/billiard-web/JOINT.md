# 营业员 Web 交付与复核

2027-01-01 本地执行。个人分支 feat/web-joint-review，基于 origin/develop 37cde4f，包含 origin/feat/backend-integration 0ff717a。复用旧工作台 57070cd 的前端实现并适配新品牌、麻将室与锁台规则。未合并或推送。仅 H2，模拟身份、支付和退款。未操作 MySQL。V9__appeal_queries.sql 已在仓库，生产迁移状态未知。

## 操作与接口

下列 staff 路径均在 /api/v1/staff 下。生产页面复用共享客户端。测试脚本另行模拟 A/C，不授予员工后台权限。

|范围和文件|页面与合同|
|---|---|
|B01、B08 pages/Counter.tsx、stores/auth.ts、components/ShiftControls.tsx|登录后 GET /api/v1/auth/me 和 business-days/current 对比身份与在岗。attendance/clock-in 开班，business-days/close-and-clock-out 三勾选。服务端日期限制，远端最终裁决。WS 事件触发查询，断线轮询，未知写入阻止再操作直至核对。|
|B02、B03 components/Floor.tsx、Timer.tsx、assets/floor.svg、styles.css、vite-env.d.ts|tables 根据 code 定位、id 操作，MJ 单列，09–11 普台。reservations 按营业日、状态分页，尾号与球台本地跨页过滤。锁台用 payDeadline，已付用 expiresAt。单笔 phone、open-session、refund-deposit 及 tables/{id}/pause 或 resume。|
|B04、B05 components/SessionDialog.tsx、Operations.tsx|consumptions/regular 只传 tableId。group 传 tableId、packageId、faceAmount。关闭 /{id}/close。换台 /{id}/transfer 提交 fromTableId、toTableId，接续 /{id}/continuation 传 continueAsRegular。group-packages 新增、修改及启停。免费练球不操作开台。|
|B06 components/Ledgers.tsx、counter.ts|当日订单 /amount 改实收或表面金额。deposit-revenue 仅更正已有收入。员工方法无 expectedAmount，后台日结更正另有原值校验。员工并发防覆盖如需强保证由负责人扩展合同。|
|B07 components/Appeals.tsx|appeals 可跨日，status、businessDayId、page、size=20。GET/PATCH appeals/{appealId} 用 result、note。仅在岗且待处理，备注必填至多 200 字。接口只给最终 resolutionNote，完整历史备注数组未提供。|

## 实测结果

在 18080 访问 health UP、swagger-ui.html 200 和 v3/api-docs。以下 HTTP 为脚本发出的真实请求，不是 Swagger 样例。首营业日 5eba0ce5-410b-45d5-8c1b-b387571be818。申诉按设计跨日，在同一 H2 上继续。详见 test/evidence.txt。

|编号|结果与范围|
|---|---|
|T01|PASS HTTP 未开班 409 BUSINESS_DAY_CLOSED，开班 200，午夜前 BUSINESS_DAY_NOT_ENDED，午夜后 TABLE_IN_USE，未勾全 422 CONFIRMATION_REQUIRED，清台收班 200。午夜后有效预约阻止未单独构造。|
|T02|PASS HTTP 1234 锁 01，5678 和现场开台均 409 TABLE_NOT_AVAILABLE，取消后空闲。未付超时另见 StoreFlowTest。|
|T03|PASS HTTP 23:50→23:55，23:52 已付→零点，23:58 待付→零点。暂停保留已付由后端回归覆盖，暂停中晚付未在页面执行。|
|T04|PASS HTTP 同键两次开台返回同一单，顾客回查 SUCCESS。未独立清点退款流水。|
|T05|PASS HTTP 空金额 422 AMOUNT_REQUIRED、0.00 与 138.50 成功。迟到通融及占用走后端测试，免费练球未单测。|
|T06|PASS HTTP 55.00、实收 null，停用并改名后旧单不变，接续打开，换入暂停台后 ID、起止时间不变，提前关台。跨午夜接续由 StoreFlowTest 验证。|
|T07|PASS HTTP 38.50→39.00 后总实收 177.50，表面仍 55.00，员工改账 409。|
|T08|PASS HTTP 1860 秒超时，同一待办、未上班拒绝、REFUNDING 原日 20、成功重复两次原日 0 处理日 0，驳回重提 409 APPEAL_REJECTED。并发 B 200 C 409 APPEAL_ALREADY_RESOLVED。Edge 实际确认返回 ACCEPTED。|
|T09|部分 PASS。Edge 登录、11 台详情、套餐与申诉列表、断网重连。接口暂停恢复通过。过期令牌、换台失败、金额冲突和重复点击的页面检查未运行。|
|T10|BLOCKED。A、C 使用 HTTP 参与，缺两个实际小程序同场证据。|

初次测试未开班和未上班申诉预期 403，实际均 409 BUSINESS_DAY_CLOSED。已修正断言并分别验证。首次 Edge 窗口提前关闭，独立后台 Edge 复跑成功。第一次页面申诉已成功，随后脚本匹配两个关闭按钮失败，已限定可见按钮。

## 复现

在根目录执行。仅限全新独立 H2 测试实例，禁止在共用数据上重复跑，脚本会改变营业日及模拟资金记录。用户已授权本机合成账号。切勿上传 .env.local 或启动输出。浏览器脚本使用仓库外 playwright-core 1.55.0 和系统 Edge。

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-sandbox.ps1 -Port 18080 -Settings infra/maven-central.xml
# 第二终端
$env:API_ORIGIN='http://127.0.0.1:18080'
pnpm dev:web
# 第三终端，先确认本机 5173 代理指向上述 H2
foreach ($case in 'start','lock','sale','group','night','settle','issue','off','resolve','reject','race','ui') {
  node apps/billiard-web/test/joint.mjs $case
  if ($LASTEXITCODE) {throw $case}
  if ($case -eq 'lock') {node apps/billiard-web/test/browser.mjs ../billiards-runtime/browser-test/package}
}
# 最后 ui 打印 PENDING 后传入该合成申诉 ID
node apps/billiard-web/test/browser.mjs ../billiards-runtime/browser-test/package <appealId>
pnpm --filter @star/web typecheck
pnpm build:web
pnpm test
./scripts/verify.ps1 -Settings infra/maven-central.xml
~~~

B 后续复核页面异常与并发，A/C 准备真实小程序，负责人安排共用实例、MySQL 和历史备注及并发契约。无真实微信支付、退款或 HTTPS 上线结论。

## 最终回归

Web typecheck、build:web、pnpm test、verify.ps1 均成功。Java 42 通过，Vitest 12 文件 56 通过，包含 Web 5 项，重复执行不累加。主包 1185.25 kB，gzip 378.95 kB，有体积提示。Edge 第二笔审批复跑从登录到重连全程成功，PATCH OK traceId 4588a97e-3957-421a-8f92-7cde9060e2c8。地图截图见 test/map.png。

## 发群摘要

B 端基于 develop 37cde4f 完成吧台适配，本地分支 feat/web-joint-review 尚未推送。H2 同实例已验证锁台、原单核验、换台接续设置、177.50 对账及跨日申诉冲减。Edge 已完成实际申诉确认。请 A/C 准备小程序连接同一后端，由负责人提供联调地址并协调 MySQL 验证。当前只代表模拟环境，三端页面联合验收未完成。
