# 四人协作约定

## 文件归属

| 成员 | 分支示例 | 可独立修改 |
| --- | --- | --- |
| A | `feat/customer-booking` | `apps/billiard-miniapp/src/pkg-customer/**` |
| B | `feat/web-counter` | `apps/billiard-web/**`，依赖调整与发起人协调 |
| C | `feat/admin-ledger` | `apps/billiard-miniapp/src/pkg-admin/**` |
| 发起人 | `feat/backend-orders` | 其余代码，包括 `packages/api`、`src/pages/login`、Taro 配置、锁文件、CI、运维和文档 |

- A、C 在自己的分包内创建 `pages/名称/index.tsx`，只修改同级 `routes.json`。重新执行 `pnpm dev:weapp` 生成页面清单。不要提交生成的 `src/app.config.ts`，不要跨分包导入页面或业务组件。
- 局部组件放在本端目录。分包样式以业务前缀或 CSS Modules 隔离。公共样式、登录、请求封装由发起人维护。
- 三端共用 `@star/api` 的模型和请求方法。新增接口先由需求方描述输入、输出、错误码与空值含义，发起人补契约和后端。优先新增可选字段，旧字段在三端都迁移之后再移除。
- 新依赖可在 PR 中列出用途，由发起人统一安装并提交清单和 `pnpm-lock.yaml`。日常使用 `pnpm install --frozen-lockfile`。不提交 dist、target、node_modules、私有 AppID、真实手机、密钥与本地环境配置。
- 数据库变更追加 Flyway 迁移，不改已经进入共享环境的版本。当前 V1 为结构、V2 为 dev/test 样例。后续公共迁移从 V3 开始。

## 合并流程

从 `develop` 创建短分支，PR 的目标分支选 `develop`。完整流程见 [ABC 开发指南](ABC开发指南.md)。以下以 A 为例。

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feat/customer-booking
git add apps/billiard-miniapp/src/pkg-customer
git diff --cached --check
git diff --cached --stat
```

每个 PR 只覆盖一个业务场景。附本端检查结果、界面变化、接口依赖和待验证项，至少一人复核。合并前跑根目录验证脚本。公共改动由发起人先合入，业务分支再同步 develop。不要在代码中写死客户手机号、生产地址或密码。

## 本端最小检查

- A、C 运行 `pnpm --filter @star/mini typecheck` 和 `pnpm build:weapp`，再核对开发者工具中的目标分包。
- B 运行 `pnpm build:web`，检查断线回退、重复点击及收班拦截。
- 发起人运行 `mvn -f backend/pom.xml verify` 和 `pnpm test`，接口改动后检查两种前端构建。
