# A、B、C 分工与开发指南

适用于 [rising-star-billiards-system](https://github.com/999Zhangxh999/rising-star-billiards-system) 的第一版开发骨架。本文按 Windows、VS Code 和 PowerShell 编写。命令默认在仓库根目录执行。

> **请从 [develop 分支](https://github.com/999Zhangxh999/rising-star-billiards-system/tree/develop) 拉取代码。** GitHub 默认分支为 `main`，团队日常开发使用 `develop`。本文采用 `develop → 个人功能分支 → PR 合回 develop` 的协作方式。发布到 main 由负责人单独安排。

[分工](#roles) · [目录图](#tree) · [工具与技术栈](#tools) · [首次运行](#run) · [提交与合并](#git) · [AI 开发](#ai) · [排错](#help)

<a id="roles"></a>
## 1. 每个人负责什么

| 成员 | 独立开发目录 | 先打开这个文件 | 建议首个任务 |
| --- | --- | --- | --- |
| A 顾客小程序 | `apps/billiard-miniapp/src/pkg-customer/` | [球台列表](apps/billiard-miniapp/src/pkg-customer/pages/tables/index.tsx) | 把预约详情拆成独立页面，显示截止时间和退款结果 |
| B 吧台 Web | `apps/billiard-web/` | [吧台总览](apps/billiard-web/src/pages/Counter.tsx) | 补计时显示、预约队列分页与金额更正 |
| C 老板小程序 | `apps/billiard-miniapp/src/pkg-admin/` | [老板首页](apps/billiard-miniapp/src/pkg-admin/pages/home/index.tsx) | 加营业日选择和历史团购到账编辑 |
| 项目负责人 | 其余目录、公共文件和依赖 | [后端入口](backend/src/main/java/com/billiard/manage/BilliardApplication.java) · [共享接口](packages/api/src/index.ts) | 后端、数据库、鉴权、接口、公共登录、小程序外壳、环境、测试与合并 |

### A 顾客小程序

- 已有选台、可选称呼、模拟押金、取消和预约结果。继续完成地图、预约信息、详情倒计时、重新进入后恢复当前订单。使用 `api.customer`。
- **验收**：未打卡时无法预约。待支付不占台，付款后仅 `ACTIVE` 表示预约成功。23:50 成立的预约到当日 24:00 截止。按 `serverTime` 和 `expiresAt` 显示，不能从进入页面重新计 30 分钟。顾客只看手机号尾号。
- 发生 `PAY_CONFLICT` 时先提示未订到台。仅当 `refundStatus` 为 `SUCCESS` 才提示已退。

### B 吧台网页

- 已有登录、上下班、实时预约、开关台和通融退款。继续完善平面图、计时、暂停预约、消费单、手工押金收入与更正、断线重连。使用 `api.staff`。
- **验收**：预约按尾号匹配，完整号码按需查看。正常到店由预约单开台并自动退押金。迟到通融只限原营业日，开台和退押金为两个操作，不能覆盖其他占用。
- 常规直接在新系统开台，离店手输实收，0 元也要明确填写。团购券在系统外核销，选择预置套餐后表面金额可改，按时长倒计时。现有团购接口暂保留 `oldSystemOpened`，常规开台仅传 `tableId`。
- 收班须确认清台、无使用中球台、灯全关。凌晨仍在打球的消费归原营业日。

### C 老板小程序

- 已有当前或最近营业日概览、首批团购记录、修改实收和押金设置。继续完成历史营业日、账目分页、渠道汇总、球台资料及考勤。使用 `api.admin`。
- **验收**：表面金额与已确认实收分列。团购实收 `null` 表示未确认，`"0.00"` 表示确认到账零元。已日结团购仍能更正，修改后刷新明细和概览。押金默认 20 元，改价仅影响新预约。
- 老板端不提供开关台按钮。统计以服务端为准，不能把整笔预约押金或未确认的团购表面金额算作收入。

### 公共边界

A 和 C 共用一个 Taro 工程，各自维护自己的 `routes.json`。例如 A 新建 `pkg-customer/pages/detail/index.tsx`，则只在本分包清单增加 `"pages/detail/index"`，保留原来的 `"pages/tables/index"`。重新启动 `pnpm dev:weapp` 生成路由。C 同理。不要手改生成的 `src/app.config.ts`，不要从另一分包导入业务组件。

三端优先使用现有 [接口方法](packages/api/src/index.ts) 和 [类型](packages/api/src/models.ts)。缺接口时向负责人提供场景、请求参数、返回示例、空值和错误状态。依赖清单、锁文件、共享类型、公共登录与迁移由负责人统一修改。详细约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

<a id="tree"></a>
## 2. 当前项目结构图

以下覆盖当前纳入版本管理的目录。串联的单层目录写成一条路径。标有“生成”或“本机”的内容不提交。

```text
rising-star-billiards-system/
├── .github/workflows/                GitHub Actions，推送和 PR 时检查后端与前端
├── apps/                            三端的界面代码
│   ├── billiard-miniapp/             A、C 共用的 Taro 微信小程序工程
│   │   ├── config/                  Taro 编译、API 地址和别名
│   │   ├── scripts/                 routes.cjs 校验并合并两份路由
│   │   ├── src/                     小程序源码
│   │   │   ├── pages/login/         负责人维护的公共登录和角色入口
│   │   │   ├── services/            Taro 请求、登录凭据存储、错误提示
│   │   │   ├── pkg-customer/        A 独立开发，含自己的 routes.json
│   │   │   │   └── pages/tables/    顾客选台、预约、支付、取消
│   │   │   ├── pkg-admin/           C 独立开发，含自己的 routes.json
│   │   │   │   └── pages/home/      经营概览、押金设置、团购实收
│   │   │   ├── app.tsx / app.css    公共应用入口和基础样式
│   │   │   └── app.config.ts        生成的微信页面清单
│   │   ├── project.config.json      开发者工具入口，指向 dist
│   │   └── dist/                    生成的微信小程序代码
│   └── billiard-web/                B 独立开发的 React 吧台网页
│       ├── src/                     Web 源码
│       │   ├── api/                 Axios 接入共享请求层
│       │   ├── components/          开关台弹窗、上下班控件
│       │   ├── pages/               Login 登录页、Counter 吧台总览
│       │   ├── stores/              Zustand 登录状态
│       │   └── main.tsx / styles.css 路由入口和网页样式
│       ├── vite.config.ts           开发服务、API 与 WebSocket 代理
│       └── dist/                    生成的 Web 静态文件
├── packages/api/src/                三端共享的 TypeScript 接口包 @star/api
│   ├── index.ts                     各角色可调用的接口方法
│   ├── models.ts                    球台、预约、消费、营业日、报表类型
│   └── transport.ts / *.test.ts     请求、刷新、幂等标识及测试
├── backend/                         负责人维护的 Spring Boot 模块化单体
│   ├── pom.xml                      Maven 依赖、版本与构建插件
│   ├── src/main/java/com/billiard/manage/   Java 根包与启动类
│   │   ├── auth/                    身份、权限凭据、模拟微信、Redis 会话
│   │   ├── booking/                 预约、取消、到店、迟到与超时
│   │   ├── businessday/             营业日、上下班打卡与收班
│   │   ├── common/                  响应、异常、金额、审计、事务与幂等
│   │   ├── config/                  Spring Security 与 JSON 序列化
│   │   ├── consumption/             常规及团购开关台、金额更正
│   │   ├── job/                     过期订单和团购到期扫描
│   │   ├── notification/            吧台 WebSocket 通知
│   │   ├── payment/                 押金支付、退款与模拟网关
│   │   ├── statistics/              台账、渠道和球台统计
│   │   └── table/                   球台配置、占用、暂停预约
│   ├── src/main/resources/          应用环境配置与数据库脚本
│   │   ├── db/migration/            Flyway 正式表结构迁移
│   │   └── db/demo/                 开发样例，11 张球台与团购套餐
│   ├── src/test/java/com/billiard/manage/   启动测试、流程测试和沙盒入口
│   │   └── auth/                    本地测试用内存会话缓存
│   ├── src/test/resources/          测试及沙盒专用配置
│   └── target/                      Maven 生成的 JAR、测试报告
├── docs/                            接口、技术决定、验收步骤和进度
│   └── design/                      floorplan.svg 球房平面参考图
├── infra/                           Dockerfile、Compose、Nginx、Maven 配置
├── scripts/                         本地启动、私有配置生成、全仓检查
├── package.json                     工作区命令和工具版本
├── pnpm-workspace.yaml              工作区范围、React 统一版本
├── pnpm-lock.yaml                   锁定依赖版本，负责人维护
├── tsconfig.base.json / vitest.config.ts   公共类型检查和测试配置
├── README.md / CONTRIBUTING.md      项目入口与协作规范
├── .git/                            本机 Git 历史和分支
├── .local/                          本机调试资料，其他成员可能没有
├── .env.local                       本机私有环境变量，严禁上传
└── node_modules/                    各级依赖安装目录，自动生成
```

<a id="tools"></a>
## 3. 开发工具与技术栈

| 范围 | 使用的技术及用途 |
| --- | --- |
| 全员 | VS Code、PowerShell、Git for Windows、GitHub、Node.js 22、pnpm 10.30.1、TypeScript 5.8.3、React 18.3.1 |
| A、C | 微信开发者工具、Taro 4.3.3、Webpack 5.91、Babel、Taro 组件与请求 API、CSS。当前只构建 weapp |
| B | Chrome 或 Edge 开发者工具、Vite 6、Ant Design 5、React Router 6、TanStack Query 5、Zustand 5、Axios、dayjs、WebSocket |
| 后端 | JDK 21、Maven 3.9、Spring Boot 3.5.16、Web、Validation、Security、JWT（JJWT 0.12.6）、WebSocket、Actuator、springdoc OpenAPI 2.8.16 |
| 数据 | MyBatis-Plus 3.5.12、MySQL 8、Flyway 10.22、Redis 7。临时联调用 H2 和内存会话缓存 |
| 测试与部署 | JUnit 5、MockMvc、Vitest 3、GitHub Actions、Docker Compose、Nginx。Docker 仅持久化联调需要 |

**VS Code 配置建议**：用“文件 → 打开文件夹”打开整个仓库。终端选择 PowerShell。`Ctrl+Shift+P` 搜索 TypeScript 版本并选择工作区版本。使用内置 Git 源代码管理查看差异。负责人可安装 Extension Pack for Java、Spring Boot Extension Pack。A、C 在 VS Code 改 TSX，在微信开发者工具预览。不要用编辑器插件批量格式化全仓。

安装 [VS Code](https://code.visualstudio.com/)、[Git](https://git-scm.com/downloads)、[Node.js](https://nodejs.org/)、[JDK 21](https://adoptium.net/temurin/releases/?version=21) 和 [Maven](https://maven.apache.org/download.cgi)。本机跑沙盒的成员都需要 JDK 和 Maven。A、C 另装[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)。在新终端核对环境。

```powershell
git --version
node -v
pnpm -v
java -version
mvn -v
```

若缺少 pnpm，执行 `npm install -g pnpm@10.30.1`。项目依赖统一用 pnpm 安装。检查 `mvn -v` 显示的 Java 版本，团队和 CI 基线均为 21。

<a id="run"></a>
## 4. 首次拉取与本地运行

### 4.1 从 GitHub 拉取

负责人先邀请三位成员成为协作者，成员接受邀请并登录自己的 GitHub 账号。没有写权限时请负责人确认权限。首次克隆在一个空的父目录下执行，已经有本地工程的负责人跳过这一步。

```powershell
git clone --branch develop https://github.com/999Zhangxh999/rising-star-billiards-system.git
Set-Location rising-star-billiards-system
git remote -v
git status -sb
Test-Path ./package.json
code .
```

最后一项路径检查应为 `True`。如果此前直接克隆到了 main，确认没有本地修改，执行以下命令切换到已有工程。若本地已经有 develop，用 `git switch develop` 替代第二行。不要在 main 上直接拉取 develop。

```powershell
git fetch origin
git switch --track origin/develop
git pull --ff-only origin develop
```

在 VS Code 新建终端，确认可以看到 `package.json`、`apps`、`backend`，然后安装依赖。

```powershell
pnpm install --frozen-lockfile
```

### 4.2 终端一，全员启动本地后端

```powershell
./scripts/start-sandbox.ps1
```

看到 `Started SandboxApplication` 后打开 [健康检查](http://127.0.0.1:8080/actuator/health)，应返回 `UP`。[Swagger UI](http://127.0.0.1:8080/swagger-ui.html) 可查看接口。保持终端运行。沙盒重启后演示数据清空，密码取自本机 .env.local 并保持不变。

| 角色 | 登录方式 |
| --- | --- |
| A | 小程序输入任意四位模拟账号，例如 `1234`。换为 `5678` 可模拟另一名顾客 |
| B | 网页登录 `staff01`，密码取自本机 .env.local（沙盒启动时显示） |
| C | 小程序登录 `admin01`，密码取自本机 .env.local（沙盒启动时显示） |

### 4.3 终端二，启动吧台并开班

```powershell
pnpm dev:web
```

浏览器打开 Vite 输出的地址，一般为 [localhost:5173](http://localhost:5173)。用营业员账号登录，点击“上班打卡并开班”。B 可以直接开始开发。

**A、C 单独联调也要在自己的电脑上开班。** 各自运行的沙盒数据互相独立。B 在另一台电脑开班，不会改变你本地的数据。C 要测试账目时，先在本机吧台开台、关台并填入一笔测试金额。

### 4.4 终端三，A 和 C 启动微信小程序

```powershell
pnpm dev:weapp
```

1. 等待编译成功，在微信开发者工具选择“导入项目”，目录选 `apps/billiard-miniapp`，这里有 `project.config.json`。
2. 使用团队测试 AppID 或可用的游客模式。仅本机模拟器联调时，在本地设置允许访问 HTTP 测试服务。不要将本机设置和私有 AppID 提交。
3. A 进入顾客预约，C 进入老板工作台。共用模拟器时，切换角色先返回登录页重新登录。
4. 修改 TSX 后查看编译结果。新增路由时用 `Ctrl+C` 停止编译，再执行 `pnpm dev:weapp`。不要在 `dist` 中修改页面。
5. 结束工作时逐个终端按 `Ctrl+C`。需要跨重启保存数据时，参考 [README 的 Docker 方案](README.md)，不要同时占用 8080。

**最小联调验收**：A 模拟支付预约 01 台 → B 核对脱敏手机号，在预约单上开台 → A 看到押金已退 → B 关台录入 138.50 元 → C 刷新后确认实收增加 138.50 元。以上场景要共用同一个后端。完整步骤见 [验收文档](docs/acceptance.md)。

<a id="git"></a>
## 5. 每天如何从 GitHub 拉取、提交、合并

### 5.1 开始新任务

先用 `git status` 检查是否有未保存的修改。已有功能分支的工作先提交到自己的分支。第一次提交若提示身份缺失，在当前仓库执行 `git config user.name "你的名字"` 和 `git config user.email "你的 GitHub 验证邮箱"`。

```powershell
git switch develop
git pull --ff-only origin develop
pnpm install --frozen-lockfile
```

**下表每次只执行自己那一行的新建分支命令。** 已创建的分支直接用 `git switch 分支名` 切回。

| 成员 | 新建分支示例 | 只暂存自己的目录 |
| --- | --- | --- |
| A | `git switch -c feat/customer-detail` | `git add -- apps/billiard-miniapp/src/pkg-customer` |
| B | `git switch -c feat/web-timer` | `git add -- apps/billiard-web` |
| C | `git switch -c feat/admin-history` | `git add -- apps/billiard-miniapp/src/pkg-admin` |

### 5.2 检查与提交

先看差异，尤其是 AI 改动。运行自己端的命令。

| 范围 | 检查命令 |
| --- | --- |
| A、C | `pnpm --filter @star/mini typecheck` 和 `pnpm build:weapp` |
| B | `pnpm build:web` |
| 全员合并前 | `./scripts/verify.ps1`，包括后端测试、类型检查、Vitest、Web 和小程序构建 |

以下用 A 举例。B、C 替换暂存路径和提交说明。`commit` 只保存到本地，`push` 才上传到 GitHub。

```powershell
git status -sb
git diff
git add -- apps/billiard-miniapp/src/pkg-customer
git diff --cached --stat
git diff --cached --check
git diff --cached
git commit -m "feat(customer): 展示预约详情与押金退款状态"
git push -u origin HEAD
```

如果暂存了多余文件，用 `git restore --staged -- 文件路径` 取消暂存，工作区内容保留。检查当前分支确实是自己的功能分支，再推送。后续在同一分支修复时重复暂存、提交，执行 `git push` 即可。

### 5.3 在 GitHub 发起 Pull Request

1. 打开 [Pull requests](https://github.com/999Zhangxh999/rising-star-billiards-system/pulls)，选择 **New pull request**。`base` 手动选 `develop`，`compare` 选自己的功能分支。
2. 写清改了什么、测试步骤、结果、截图、是否依赖新接口。截图隐藏真实用户数据和凭据。
3. 查看 Files changed，检查是否混入其他端的修改。请至少一位成员复核，等待检查通过，由负责人合并。同一 PR 后续修改推到原分支即可。
4. 合并后在本地执行 `git switch develop`、`git pull --ff-only origin develop`。下一项任务重新开分支。

**VS Code 图形操作**：左下角分支名可切换或新建分支。按 `Ctrl+Shift+G` 打开源代码管理，点文件名看差异，只点自己文件旁的“+”暂存，输入说明后提交，再点“发布分支”或“推送”。去 GitHub 创建 PR。不要把“同步更改”当作创建 PR。

### 5.4 其他人先合并了怎么办

在个人功能分支上提交完当前工作，确认工作区干净后执行以下命令。

```powershell
git fetch origin
git merge origin/develop
```

有冲突时用 VS Code 合并编辑器逐段核对结果。遇到共享接口、路由生成脚本或锁文件冲突时，把文件名和双方需求交给负责人，避免整份覆盖。解决后用 `git add -- 冲突文件路径` 标记完成，执行 `git merge --continue`，重新测试再 `git push`。尚在合并中且无法安全判断时，执行 `git merge --abort` 返回合并前。日常不要强制推送、硬重置或合并无关历史。

<a id="ai"></a>
## 6. 在 VS Code 中用 AI 开发

可以使用 Codex、GitHub Copilot 等团队允许的助手。先切到自己的功能分支，再让 AI 阅读本指南、本人目录 README、[接口约定](docs/api.md)、[业务规则](docs/decisions.md) 和涉及的代码。一次只处理一个可验收的场景。

### 可直接复制的通用提示词

```text
我是本项目的【A/B/C】，本次只做【具体功能】。
允许修改的目录只有【粘贴自己的完整相对路径】。其余文件仅允许按需阅读。
先读 ABC开发指南.md、我的目录 README、docs/api.md、docs/decisions.md、
packages/api/src/models.ts 和 packages/api/src/index.ts。
先说明现有实现、缺口、准备修改的文件和验收方法，再做最小改动。
沿用 React 18、TypeScript 和本端既有组件、请求层，不能创建第二套登录或 API 客户端。
不改依赖、锁文件、生成物、全局配置、后端和他人分包。不要读取 .env、.local 或私人凭据。
缺接口就列出需要负责人确认的字段、请求与返回，不伪造成功结果。
完成后运行本端检查，列出变更文件、验证结果、未验证项和手动测试步骤。
不自动提交、不推送、不执行破坏性 Git 命令。
```

| 成员 | 可追加的具体任务 |
| --- | --- |
| A | 新增预约详情页，只更新我的 routes.json。用服务端时间计算剩余时长，覆盖 23:50 支付、超时、取消退款和支付冲突。 |
| B | 给使用中的球台增加计时。常规正计时，团购按 plannedEndAt 倒计时，页面刷新后恢复。到零重新查询服务端，不在浏览器擅自关台。 |
| C | 通过 api.admin.days 选择历史营业日，向 overview 和 ledger 传同一 businessDayId。修改团购实收后刷新两处，区分 null 与零元。 |

### 接受 AI 修改前逐项核对

- 用 `git status --short` 查看新增文件，再用 `git diff` 和 VS Code 逐文件看变更。检查有没有整仓格式化、复制另一端代码或绕过角色权限。
- 金额和 ID 使用字符串。不要用浮点数推算经营收入。普通消费手工录入，团购券购买和核销在系统外处理，只有预约押金走模拟支付和退款。
- 写接口复用共享客户端。网络失败不能直接显示成功，409 后先刷新状态，不能无限重试开台或退款。
- 不把真实手机号、访问令牌、支付密钥、密码或带凭据的截图发给 AI。用模拟账号和脱敏样例复现问题。
- 要求 AI 说明实际执行过哪些检查。自己再验证成功、失败、权限不足、重复点击和刷新后的表现。构建通过不能替代业务验收。

<a id="help"></a>
## 7. 常见问题

| 现象 | 先检查什么 |
| --- | --- |
| 克隆后只有 README | 检查是否已切到 develop，核对 `git remote -v` 和 `git branch --show-current` |
| GitHub 403 或找不到仓库 | 核对仓库 URL、当前 GitHub 身份、邀请是否接受和写权限。不要把令牌写入远程地址 |
| Maven 下载失败 | 在根目录运行 `./scripts/start-sandbox.ps1 -Settings infra/maven-central.xml` |
| 8080 被占用 | 先停掉旧沙盒，或用 `./scripts/start-sandbox.ps1 -Port 8081`。在每个前端终端先设 `$env:API_ORIGIN='http://127.0.0.1:8081'`，再重启前端 |
| 小程序没有新增页面 | 检查当前分包的 routes.json、文件名大小写与 .tsx 路径，重启编译并确认导入目录正确 |
| 球台空闲却不能预约 | 检查是否在同一后端开班、是否已过当天午夜、该台是否暂停、账号是否已有有效预约 |
| 电脑能连，手机不能连 | 手机的 127.0.0.1 指向手机本身。沙盒只监听电脑本机，真机使用负责人提供的测试环境 |
| 刷新后演示数据消失 | 检查后端是否重启。临时库随进程清空，需重新登录并打卡 |
