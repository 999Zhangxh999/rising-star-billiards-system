# 明日之星台球厅 MySQL 数据库方案

[业务规则](业务规则.md) · [统一启动与数据核对](live.md) · [三端接口](integration-v9.md)

[整合版接口及联合验收](integration-v9.md) · 先看五分钟锁台、申诉处理、营业日参数和数据库升级差异。

本项目使用 MySQL 8.0.46、InnoDB、utf8mb4、Flyway 和 Redis 7。后端按北京时间处理营业日。开发环境采用一店一库，三端共用同一个 Spring Boot API。付款和退款仍由开发环境模拟，消费金额由营业员和老板手工确认。

## 一、如何启动和切换

推荐全项目用 scripts\start-all.cmd。统一入口选用后端 18080，自动对齐吧台、H5 和小程序。下文为手工分步启动。

在 Windows 双击项目根目录的 `scripts\start-mysql.cmd` 或在 CMD 执行以下命令。需要 Docker Desktop 正常运行、JDK 21 和 Maven 3.9。

~~~cmd
cd /d "D:\桌面\台球厅\系统\rising-star-billiards-system"
scripts\start-mysql.cmd
~~~

脚本首次运行时自动创建缺失的 .env.local，启动 MySQL 与 Redis 并等待健康检查，随后启动 dev 后端。端口默认 8080。原有沙盒占用 8080 时，请先在沙盒终端按 Ctrl+C，或另开端口运行 `scripts\start-mysql.cmd -Port 18080`。本次交付在 18080 启动了 MySQL 版后端，可先访问 [健康检查](http://127.0.0.1:18080/actuator/health) 和 [接口文档](http://127.0.0.1:18080/swagger-ui.html)。

### 同时保留沙盒

18080 健康检查返回 UP 时，双击项目中的 `scripts\start-web-mysql.cmd`，或在新 CMD 终端执行下面两行，打开 [独立吧台](http://127.0.0.1:5174)。下次后端进程已结束时，先按上节启动 18080。

~~~cmd
cd /d "D:\桌面\台球厅\系统\rising-star-billiards-system"
scripts\start-web-mysql.cmd
~~~

微信小程序同样在项目根目录执行 `set "API_ORIGIN=http://127.0.0.1:18080"` 后再执行 `pnpm dev:weapp`。PowerShell 对应写法为 `$env:API_ORIGIN='http://127.0.0.1:18080'`。默认 8080 启动时，直接在新终端运行 `pnpm dev:web` 和 `pnpm dev:weapp`。切换后端后请重新登录。

**账号**：营业员 staff01 和老板 admin01 首次初始化时分别使用 .env.local 的 STAFF_PASSWORD、ADMIN_PASSWORD，之后通过 staff_account 的 BCrypt 哈希验证。重启保留密码。顾客预置 1234 和 5678 两个模拟账号。原沙盒使用 H2，沙盒中的临时记录不会自动导入 MySQL。

### Workbench 或 VS Code 数据库连接

| 项目 | 值 |
| --- | --- |
| 连接类型 | MySQL Standard TCP/IP |
| 主机 | 127.0.0.1 |
| 本机端口 | 优先读取 .env.local 的 STAR_MYSQL_PORT，未设置时为 13306。Windows 保留此端口时可改为 23306 |
| 数据库 | rising_star |
| 应用用户名 | rising_star |
| 密码 | .env.local 中的 DB_PASSWORD |
| Redis | 127.0.0.1 端口 16379，凭据为 REDIS_PASSWORD |
| 持久化位置 | Docker 命名卷 rising-star-dev_mysql_data，容器 /var/lib/mysql |

电脑上的 Windows MySQL80 仍使用 3306。上述端口仅通过 infra/compose.local.yaml 绑定本机回环地址。全容器模式通过内部服务名 mysql:3306、redis:6379 通信。两种模式共用同一项目卷，请一次只启动一个连接该库的后端，避免重复调度。已初始化卷的账号密码不能只靠改 .env.local 轮换。

## 二、数据结构和业务关系

~~~mermaid
erDiagram
  business_day ||--o{ attendance_record : shifts
  business_day ||--o{ booking : receives
  business_day ||--o{ consumption_order : records
  customer ||--o{ booking : creates
  billiard_table ||--o{ booking : reserves
  billiard_table ||--o| table_occupancy : holds
  booking ||--|| payment_order : deposit
  payment_order ||--o| refund_order : refunds
  booking o|--o| consumption_order : starts
  billiard_table ||--o{ consumption_order : hosts
  group_package o|--o{ consumption_order : snapshot
~~~

图中包含业务关联。套餐通过快照保留历史信息，当前占用由 kind 与 ref_id 指向预约或消费。完整可执行 DDL 在仓库 backend/src/main/resources/db 下。

| 表 | 业务含义和关键约束 |
| --- | --- |
| store_config | 单店配置行，默认押金 20 元。创建预约时复制金额，调价不影响已有订单 |
| staff_account | 营业员和老板账号、BCrypt 密码哈希、角色、启用状态、创建时间 |
| customer | 模拟顾客 ID、手机号、昵称。手机号唯一，正常列表展示脱敏信息 |
| business_day | 打卡开班、收班时间、营业日期。open_guard 唯一保证同时最多一个开放营业日 |
| attendance_record | 营业日与营业员组成联合主键，记录上班和下班 |
| billiard_table | 台号唯一、类型、百分比位置、启用与暂停预约。开发库预置 11 台 |
| table_occupancy | table_id 主键保证每张台同时最多一项占用，释放时核对 ref_id |
| booking | 预约时间、付款期限、有效期限、超时与实际扣款收入。有效顾客和有效球台分别唯一 |
| payment_order | 每笔预约一张押金支付单。普通消费现场付款独立处理 |
| refund_order | 每笔支付最多一张全额退款单。复合外键校验预约、支付单和退款金额一致 |
| table_transfer | 按消费单和顺序记录原台、目标台、换台时间与员工，记录原台时价，时长分段统计，金额按时长乘时价分摊 |
| group_package | 在岗吧台维护套餐名称、渠道、分钟数和表面金额。美团、抖音的购买与券核验在系统外完成 |
| consumption_order | 正式用台记录。每笔预约最多关联一张消费单。团购保存实际选用的套餐名称、价格、时长快照 |
| audit_log | 操作人、动作、目标、原值、新值、时间、原因。记录金额修改及完整号码查看 |
| command_receipt | 操作人和请求 UUID 联合主键，保存请求摘要及回执约 24 小时，防止重复写入 |

flyway_schema_history 额外记录迁移版本与校验结果。Redis 只负责短期凭据、登录失败计数和 WebSocket 票据。

### 业务规则

- 单店写操作在事务内锁定配置行，再校验状态和唯一约束。待付款锁台最多 5 分钟。确认押金后保留 30 分钟，最晚到当日午夜。正常到店或有效取消退押金。超时释放，同营业日通融开台后可再单独退款。
- 常规在新系统直接开台，关台必须输入实际到账，允许 0 元。团购按套餐时长倒计时。表面金额与实际到账分列，老板可更正任意历史营业日的团购到账并留痕。
- 金额均为人民币元，数据库 DECIMAL(8,2)，Java BigDecimal，接口字符串。NULL 表示待确认。跨零点按 business_day_id 归属，不能根据关台自然日拆分收入。
- 实际营收等于常规实收、已确认团购实收和自动登记的扣留押金之和。迟到退款成功后自动冲减原营业日押金收入。
- S14 使用 billiard_table.enabled 与 reservation_paused 两个独立字段。table_occupancy 有记录时不允许停用，启用不清除暂停设置。
- S21 在同一事务核对已关闭营业日和原金额，更新 consumption_order 或 booking.deposit_revenue 并追加 audit_log。动作 CORRECT_ACTUAL、CORRECT_FACE、CORRECT_DEPOSIT 分别记录实收、表面金额和超时押金收入更正。团购实收原接口使用 GROUP_ACTUAL。统计归原单的 business_day_id，occurred_at 仅表示实际操作时间。复用现有表，无需新建库或重置数据。

### 按营业日核账

以下只读 SQL 可以直接在 Workbench 中执行。分别汇总消费和押金，避免多笔预约与多张消费单连接时重复计数。

~~~sql
USE rising_star;
SELECT d.business_date, d.id,
       COALESCE(c.regular_paid,0) AS regular_paid,
       COALESCE(c.group_face,0) AS group_face,
       COALESCE(c.group_paid,0) AS group_paid,
       COALESCE(c.pending,0) AS pending_groups,
       COALESCE(b.retained,0) AS retained,
       COALESCE(c.regular_paid,0) + COALESCE(c.group_paid,0)
         + COALESCE(b.retained,0) AS total_paid
FROM business_day d
LEFT JOIN (
  SELECT business_day_id,
    SUM(CASE WHEN type='REGULAR' THEN actual_amount ELSE 0 END) AS regular_paid,
    SUM(CASE WHEN type='GROUP' THEN face_amount ELSE 0 END) AS group_face,
    SUM(CASE WHEN type='GROUP' THEN actual_amount ELSE 0 END) AS group_paid,
    SUM(type='GROUP' AND actual_amount IS NULL) AS pending
  FROM consumption_order GROUP BY business_day_id
) c ON c.business_day_id=d.id
LEFT JOIN (
  SELECT business_day_id, SUM(deposit_revenue) AS retained
  FROM booking GROUP BY business_day_id
) b ON b.business_day_id=d.id
ORDER BY d.opened_at DESC;
~~~

## 三、迁移和运行维护

1. V1__store.sql 建立正式表结构，V2__demo.sql 在 dev/test 写入演示球台和套餐，V3__business_integrity.sql 增加金额、状态、退款一致性检查和查询索引。现有库升级前先备份并检查历史脏数据。V4__staff_accounts.sql 建立营业员与老板账号表，dev/test 启动时以配置中的密码首次填充哈希并预置两名顾客。换台迁移（新库 V7，吧台旧库 V5）增加换台记录、套餐启停、到期接续开关和来源团购单唯一外键。已有订单默认不接续，旧套餐默认启用。
2. 停止前台后端使用 Ctrl+C。关闭项目数据库和 Redis 时使用下面的命令，保留数据卷。再次运行启动脚本即可恢复。删除数据卷会清空数据库。
3. 每日收班后和升级前运行备份命令。备份文件在项目 .local/backups，包含手机号等敏感数据，应限制访问并加密异地保存。凭据与数据库备份分开保管。建议保留最近 30 天，每月演练恢复。

~~~cmd
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\backup-mysql.ps1
docker compose --env-file .env.local -f infra/compose.yaml -f infra/compose.local.yaml stop mysql redis
~~~

**恢复演练**：在另一套隔离的 MySQL 8 实例创建全新空库 rising_star_restore，使用 Workbench 的 Data Import 导入生成的单文件 SQL，目标选择该空库。检查迁移记录、球台数量、顾客数量和营业日汇总。核对通过后再安排正式切换。该备份只包含项目库的结构与数据，账号和授权需另行准备。

## 四、验证记录与上线边界

本次 MySQL 8.0.46 已成功执行 V1 至 V3。通过 HTTP 模拟登录写入测试账号 1234，重启容器后仍有 1 个测试账号、11 张球台。备份导入独立恢复库后，记录数和 3 条迁移记录一致。独立测试库执行 9 项业务用例全部通过，常规 Maven 验证 10 项测试通过。业务库未写入虚构营业额。

当前为持久化开发环境。正式投入营业前需单独创建生产库与最小权限运行账号，由迁移账号执行 DDL，关闭测试网关和演示种子，接入真实身份与押金网关，完善手机号保护、加密连接、异地备份及故障恢复。Windows 可安装[定时备份与独立恢复检查](门店联调与运维.md)。

### 测试账号初始化验证

V5 已在本机 MySQL 8.0.46 执行成功。staff01 和 admin01 已持久化，密码以 BCrypt 哈希保存。预置顾客 wx-1234、wx-5678，四个账号的登录接口均验证通过。下次启动只补齐缺失账号，不覆盖已有账号和密码。测试凭据保存在本机 .env.local。

## 预约锁台规则

- 顾客进入支付流程即锁定球台，WAIT_PAY 最长 5 分钟且不跨营业日 24:00。同账号仅一笔待支付或有效预约，其他顾客及吧台不可占用。取消或超时未支付释放，不扣押金。付款成功后转 ACTIVE，再保留 30 分钟且不跨 24:00。支付晚到或不符合条件自动退款，不影响其他占用。
- 营业日北京时间次日 00:00 前禁止收班，之后仍须全场清台、无有效预约及在用球台、灯全关。
- 已付款预约超时自动按押金快照入账，成功通融退款后自动冲减原营业日押金收入至 0，重复回调或重试不得重复记账。常规消费实收和团购实收仍手工录入。
- 换台按各段用时与时价的乘积分摊，缺价时单列待分摊。单台总营收包含常规实收和已确认团购实收，两者分列，超时押金独立统计。
- 团购完成外部核销后直接在新系统开台，oldSystemOpened 仅为旧客户端兼容字段，可省略。老板不维护套餐。
- 员工账号暂由开发负责人配置固定吧台账号，老板端账号管理后置。顾客可查看本人全部历史预约及退款状态，接口 GET /api/v1/customer/reservations?page=1&size=20，按创建时间倒序。
- 锁台迁移（新库 V8，原吧台库 V6）关闭升级前未锁台的 WAIT_PAY 历史单及待支付记录，保留有效预约、历史账目及原有账号。自动入账从新版超时事件起执行，已日结旧账保持原值。


## V12 及之前的升级记录

同一版本号曾在两个分支表示不同的迁移。Spring Boot 的 MigrationHistory 从当前库的 flyway_schema_history 读取 V5 的 script 字段，自动选一条路径。**已有迁移记录保留，禁止手工删除历史、改校验和或执行 clean 清库。**

| 数据库起点 | V5 | V6 | V7 | V8 | V9 |
|---|---|---|---|---|---|
| 新库、V1–V4 或原顾客端库 | 顾客与申诉 | 普台演示数据 | 换台与接续 | 五分钟锁台 | 查询索引 |
| 已运行吧台版 V5 或 V6 的库 | 换台与接续 | 五分钟锁台 | 顾客与申诉 | 普台演示数据 | 查询索引 |

通用脚本在 db/migration，演示种子在 db/demo。两条历史路径分别在 db/portal、db/counter，只有 dev/test 加载演示数据。V9 之后两条路径都执行 V10__mahjong_room.sql。该迁移在 billiard_table 中加入编号为 MJ 的麻将室，左上角中心坐标为 (12.49, 12.49)，沿用 table_occupancy、booking 和 consumption_order。原有 store_config.deposit_amount 不变。若已有同编号的麻将室，沿用原 ID、启停及暂停设置。升级前检查 MJ 编号是否被其他用途占用，存在冲突先核对数据，避免覆盖。识别不了 V5 时停止升级，先核查数据库来源。不要把两个目录同时加入 Flyway。两条路径随后均执行 V11__counter_operations.sql。旧分支请使用独立数据库。

V12 在 booking 和 consumption_order 表分别增加非空整数 daily_no。每张表内 business_day_id 和 daily_no 构成联合唯一约束。历史记录按营业日分组，以创建或开台时间、内部 ID 排序补号。新单在门店写事务中锁定后读取当前营业日的末号再递增，撤销记录保留。迁移前先备份，使用 V12 后端和三端配套代码。

V11 增加维修标识、台型价格表、套餐台型、订单台型与时价快照、换台前时价、撤销原因与操作人、预约时间索引。撤销时间取 ended_at。常规订单正常结束必须有实收，撤销单必须没有实收且保留撤销原因。原库没有价格的记录保持空值，原有预约押金不变。

1. 停止写入，先运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\backup-mysql.ps1`，确认 .local/backups 中存在本次备份。实际门店数据需先在副本演练。
2. 确认原库来源。含未锁台旧逻辑的库升级到锁台版本时会关闭旧 WAIT_PAY 和对应待支付单。ACTIVE 保留。历史扣款不批量重算。原吧台 V6 已完成锁台迁移，不会再执行一次。
3. 从仓库根目录用 `scripts\start-mysql.cmd -Port 18080` 启动。第一次切换分支需清理旧编译资源，启动脚本已执行 Maven clean，仅清理构建输出。
4. 检查下列查询。确认最后版本为 12，success 为 1，演示库 09–11 为普台，MJ 为麻将室。再核对历史订单、待处理申诉和营业额。

```sql
SELECT version, script, success FROM flyway_schema_history ORDER BY installed_rank;
SELECT code, type FROM billiard_table WHERE code IN ('09','10','11','MJ');
SELECT deposit_amount FROM store_config;
SELECT status, COUNT(*) AS total FROM booking_appeal GROUP BY status;
SELECT business_day_id, SUM(deposit_revenue) AS retained FROM booking GROUP BY business_day_id;
```

升级失败先停应用，保留日志和原库。在新空库恢复升级前备份，核对迁移记录、订单数和原营业日金额，必要时用升级前版本连接恢复库。不要对有真实数据的库执行自动化测试。MySQL DDL 可能部分提交，禁止盲目重跑或覆盖。

## V13 和 V14

V13 增加账号会话版本、预约排序索引、退款任务。V14 通过 db/store 初始化 18 款套餐，dev 和 prod 启用。测试配置保留隔离样例。prod 从独立空库使用 db/production 的 V2 场地图，禁止把开发库切换为 prod 使用。默认迁移路径的 V6 是开发样例调整，生产路径跳过该迁移，核对最高版本而非迁移条数。部署与恢复见[门店联调与运维](门店联调与运维.md)。

## V15 团购套餐删除

group_package 新增可空的 deleted_at，已有套餐默认未删除。确认删除后在同一事务记录删除时间、关闭 enabled 并写入 PACKAGE_DELETE 审计。查询管理列表和开台校验均排除已删除套餐。原消费单使用开单时的快照，计时、营收与历史对账不受影响。升级前先备份，随后由 Flyway 自动执行，无需重建数据库。
