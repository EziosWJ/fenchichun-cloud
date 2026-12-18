# 汾池春酒厂综合管理大平台

版本基线：汾池春酒厂综合管理大平台采用 React 管理后台和 Go REST API，基于 [base-project-golang 的 template/sidebar 脚手架](https://github.com/EziosWJ/base-project-golang/tree/template/sidebar)建设。过磅业务及厂云同步是平台的一部分；未来计划覆盖生产、库存、销售订单、经销商和财务，具体业务按需求逐步确认。现场移动作业（原粮入厂、巡检等）与酒糟客户结算统一使用客户端 `app/`（支持移动 APP 与 Expo Web 网页端）；酒糟过磅已独立为免登录手机网页（`outbound-web/`）。

## 当前基线

- **已提交的云端能力**包括总部资料、过磅单查询与对账、v2/v3 兼容接收、v4/v5 摘要接收和对账，以及临时往来主体归并。原粮入厂已升级为“事实汇聚 + 关键节点校验 + 出厂前可逆留痕”模型（详见 [解耦规格](docs/requirements/grain-intake-decoupling-spec.md)），支持独立化验单双向关联、任意顺序补录、一键开证、出厂前撤回/解绑/作废及出厂核验。开发基线使用 Go、React、Expo React Native、PostgreSQL 和显式 Goose 迁移。
- **本次发布范围**包含待回磅任务同步与人工补单 v6，以及统一 RBAC 菜单、角色与前后端权限模型（详见 [菜单功能和角色权限重新梳理规格](docs/requirements/rbac-menus-roles-spec.md)）。双端实现和迁移仍在交付过程中，验收覆盖首次同步、空批心跳、终止、断网补传、乱序、跨日对账和旧协议兼容。详见 [任务与补单契约](docs/requirements/weighbridge-task-and-manual-ticket-api.md)。
- **正常放行**等待云端确认已关联的有效磅单。磅房发现作废或重开尚待同步时通知门卫暂缓放行，直到云端重新确认有效依据。详见 [原粮状态流转与验收](docs/requirements/grain-intake-state-machine.md)。
- **移动端统一至 APP**：原粮入厂、出厂核验等现场移动端已统一由 `app/`（Expo + React Native）承载。
- **酒糟手机过磅已独立为免登录手机网页**：`outbound-web/` 使用统一网址，通过站点入口 key 换取短期匿名会话 token 后访问 `/api/v1/grain-outbound/web/*`，不再使用员工账号登录。页面只保留首磅码、回磅码两种二维码，按车牌和已选客户自动定位新首磅或待回磅；本地只缓存当前趟用于快速恢复。称重台仍按 `厂区 + 地磅` 互斥占用，客户从云端已有客户资料中选择，厂端扫码枪上报的厂区/地磅为最终归属校验。详见 [酒糟手机过磅规格与契约](docs/requirements/grain-outbound-mobile-spec.md) 与 [司机网页部署说明](docs/deployment-driver-web.md)。
- **验证状态**以对应提交的执行记录为准。云端单元测试和厂端隔离测试已有记录，真实双端联调、现场和真机验收仍待确认。

## 目录结构

```
├── web/   # 前端管理后台（React + Ant Design SPA）
├── server/   # 后端 REST API（Go）
├── app/   # 移动客户端 APP（Expo + React Native + TypeScript，员工工作台及酒糟客户结算）
├── outbound-web/   # 酒糟过磅独立手机网页（React + Vite + TypeScript，免登录）
├── docs/
│   ├── adr/       # 架构决策记录
│   └── agents/    # Agent skills 仓库级配置
├── CONTEXT.md     # 领域术语与架构上下文
└── task/          # 任务上下文
```

## 技术栈

**前端 `web/`**
React 19 · TypeScript · Vite 7 · Ant Design 6 · CSS Modules · react-router-dom v7 · TanStack Query · Axios · Zustand · pnpm

**酒糟过磅网页 `outbound-web/`**
React 19 · TypeScript · Vite 7 · CSS Modules · 移动端单页状态机 · 匿名网页会话授权 · pnpm

**后端 `server/`**
Go 1.26 · Gin · GORM · PostgreSQL · Goose migration · Koanf 配置 · JWT 认证 · Prometheus · Swagger

前后端契约统一为 `/api/v1`，响应结构为 `{ code, message, data }`，分页字段为 `records`。前端在数据访问层完成响应解包、业务码检查、401 处理和 `records → items` 转换。

## 内嵌前端的单二进制发布

### 云端一键更新

针对已有的汾池春 systemd 服务，发布 Go API 和内嵌管理后台。首次在 Linux 或 WSL 配置，使用与生产一致的 CPU 架构。需要 Task、Git、Go、pnpm、tar、OpenSSH 和 Python 3.9+。

```bash
pnpm --dir web install --frozen-lockfile  # 新环境首次安装依赖
task deploy                             # 未配置时自动进入向导
```

在 Codex 中打开本仓库，输入「更新部署云端服务」或 `$fenchichun-deploy` 即可使用项目技能。首次按提示提供 SSH 主机、用户名、端口、两个 HTTPS 地址和可选的密钥路径。默认目录、服务与数据库参数见 `.deploy.env.example`。只想配置时执行 `task deploy:init`，只检查本机配置用 `task deploy:config`。向导保留有效字段，切换目标时直接编辑本机 `.deploy.env`。

本机配置已忽略。SSH 使用已验证的 known_hosts 和密钥，可配置 DEPLOY_KEY 绝对路径。服务器需要 Python 3、PyYAML、Docker、免交互 sudo、systemd-run 和支持 renameat2 的 Linux 文件系统。服务工作目录应为 DEPLOY_DIR，生产配置指向本机 PostgreSQL 容器映射的端口，应用角色为业务库所有者。备份通过容器内 postgres 角色执行。配置文件、密钥及上传目录不随程序发布。

| 命令 | 行为 |
|---|---|
| `task deploy:check` | 只读检查服务、数据库、空间、HTTP 和迁移差异 |
| `task deploy:status` | 查询当前发布、运行程序摘要和数据库版本 |
| `task deploy:history` | 查看发布 ID、阶段、备份及工作区标记 |
| `task deploy:backup` | 独立备份程序、SQL 和数据库，手动备份单独保留 |
| `task deploy:rollback` | 使用最近一次成功切换前的不同程序备份 |
| `task deploy:rollback VERSION=发布ID` | 使用仍保留的指定成功部署产物 |

`task deploy` 快速发布当前工作区，包含未提交内容。发布前的测试由开发者完成，部署不重复运行测试、类型检查或 go vet。复用未变化的前端资源，Go 仅增量构建 API 和迁移程序。只上传变化的二进制文件。程序一致且没有待执行迁移时直接结束，不备份、不重启。执行前确认目标并避免同时修改源文件。远端核对 SHA-256 和部署前状态，持锁执行，已有 SQL 被改写或删除时拒绝发布。每次在线备份业务库，有待执行迁移时先停服、检查其他连接、备份并试恢复，再按 schema、seed 顺序迁移。可在 server 目录用 `APP_ENV=prod ../bin/base-go-migrate status` 只读查看两个流的 applied 和 pending JSON。

部署目录下的 `.deployment/` 保存 current.json、releases、backups 以及 staging/发布ID/deploy.log。默认保留最近 7 次成功切换的备份和对应产物，失败现场及手工备份另行保留。备份仅在同一主机，需按运维策略另做异地备份。SSH 中断后远端任务继续，先检查 history、status 和对应日志。Ops Wiki 写入失败只告警。

- 未迁移时验证失败会自动恢复旧程序。手动回滚要求迁移版本及 SQL 内容完全匹配。
- 迁移失败且尚未启动新程序时，用已经验证的恢复库切回，保留带 failed 后缀的故障库。恢复失败保持停服。
- 启动迁移后的新程序前记录 writes-possible。此后出错保留当前库，禁止自动还原。出现 blocked.json 时核对日志、实际库名、迁移版本、服务状态与写入记录，修复并验证后由运维人员归档阻塞标记，再恢复发布。
- 本地验证可运行 `python3 -B scripts/deploy/test_deploy.py`。构建迁移工具后，设置 `DEPLOY_TEST_POSTGRES=postgres:18` 可额外运行一次性 Docker 数据库恢复测试。

### 本地构建

在仓库根目录安装前端构建依赖并构建：

```bash
pnpm --dir web install --frozen-lockfile
task build
```

产物为 `bin/base-go-api`和 `bin/base-go-migrate`（Windows 下使用对应的 `.exe` 后缀）。API 通过 Go `embed` 内嵌 React 生产构建，同时提供管理页面与 REST API；部署时无需 `web/dist`、Node.js 或单独的静态文件服务。

沿用既有配置和显式 migration 流程，在 `server` 目录执行 `../bin/base-go-migrate up --kind all` 后启动 `../bin/base-go-api`，默认访问 `http://localhost:8100`。直接访问和刷新管理页面均支持，未知 API 和缺失静态文件仍返回 JSON 404。生产环境设置 `APP_ENV=prod`；配置、数据库、可写上传目录仍需提供，migration 工具还需要 `migrations/`，详见 [后端部署说明](server/README.md)。

`task build:check` 构建发布产物并执行带 `embedweb` 标签的测试和 vet。日常 `task api` 保持 API 开发模式，配合 `task web` 的 Vite 服务使用。Docker Compose 构建的 API 镜像也内嵌前端。

## APP 发版（OTA / APK）

移动 APP（`app/`）通过内网打包机 `bddq@192.168.1.71:/data/expo-builder` 构建，产物自动推送到公网 OTA 与 R2。首次使用：

```bash
brew install go-task            # 或 go install github.com/go-task/task/v3/cmd/task@latest
ssh-copy-id bddq@192.168.1.71 && ssh bddq@192.168.1.71 true
```

常用命令（在仓库根目录执行）：

```bash
task mobile:ota MSG="修复打卡定位"   # 发 OTA 热更新：默认拉 GitHub main，先本地 typecheck
task mobile:apk                      # 发整包 APK：仅推 CDN（不发布到线上服务器），默认拉 GitHub main
task mobile:sync-ota MSG="本地联调"   # 未推送代码联调：rsync 当前仓库到打包机后发 OTA
task mobile:status                   # 只读查看线上 OTA id / 发布时间与整包版本
```

何时需要 `CLEAN=true`：修改 `OTA_BASE_URL`、OTA 证书、原生插件/权限或 `app.config.ts` 中的原生字段后，整包必须全量 prebuild，执行 `task mobile:apk CLEAN=true`；日常 JS/TS 改动不需要。打包机地址可用 `BUILDER_HOST`、`BUILDER_DIR` 环境变量覆盖。

## 快速开始

### 使用 Task（推荐）

项目根目录提供跨平台的 `Taskfile.yml`。准备 Go 1.26+、Node.js 22.12+、pnpm 10和 Task 后，初始化本地开发环境：

```bash
task frontend:install
task init
# 编辑 server/configs/config.dev.yaml：填写 PostgreSQL 地址、用户名与密码
# 在 PostgreSQL 中准备对应数据库后：
task doctor
task dev
```

`task init` 默认选择 PostgreSQL，从开发模板生成被 Git 忽略的 `server/configs/config.dev.yaml`，自动生成随机 JWT 密钥并写入当前项目的绝对上传目录。重复运行时保留已有配置及 JWT。初始化不创建 PostgreSQL 数据库、不启动 Docker、不执行迁移或启动服务；模板中的数据库地址与 `change-me` 凭据需要按本机环境修改。

`task doctor` 检查开发工具、前端依赖、配置和 PostgreSQL 连接；检查不会执行迁移或创建数据库。

在项目根目录执行 `task` 查看常用任务，执行 `task tasks` 查看全部任务，执行 `task <任务名> --summary` 查看任务详情。

日常可在项目根目录执行：

```text
task frontend:install   # pnpm 冻结锁文件安装前端依赖
task init         # 生成本地开发配置，默认 PostgreSQL
task doctor       # 检查开发工具、配置和数据库
task db:migrate   # 恢复或更新数据库
task api          # 启动 Go API（:8100）
task web          # 启动 React（:5173，/api 代理到 :8100）
task outbound:api # 启动酒糟过磅本地 API（:8101，地磅指向本机 8900）
task outbound:dev # 启动酒糟过磅独立网页（:8091，/api 代理到 :8101）
task app:web:dev  # 启动客户端网页端（Expo Web）
task app:web:build # 导出客户端网页端静态包（app/web-build）
task dev          # 迁移数据库并同时启动前后端
task frontend:lint
task frontend:typecheck
task frontend:test
task frontend:build
task outbound:check # 酒糟过磅网页 typecheck + build
task check        # 后端测试/vet + 前端 lint/typecheck/test/build
task test         # 执行后端测试
task dev:setup:test # 执行初始化入口的 Node 命令测试（Go 命令测试包含在后端测试中）
task db:check     # 后端检查及 PostgreSQL 集成检查
```

Windows、Linux 和 macOS 使用相同命令；Docker Desktop 仅在运行 Docker 或集成测试时需要。

酒糟过磅完整本地链路（设备联调统一走 `device:lab`）：在 `weigh-bridge` 运行 `task api`，再运行 `task device:lab`（联调台 `:8093`，自动提供 D12 虚拟串口、车牌模拟并启动开发 Agent）；在 `fenchichun-cloud` 运行 `task outbound:api`（云端 `:8101`，读取本机 `:8900`）和 `task outbound:dev`（网页 `:8091`）。验证步骤见 [outbound-web/README.md](outbound-web/README.md#本地启动完整链路)。

### 后端

两种方式任选其一，详见 [server/README.md](server/README.md)。

**方式一：Docker Compose 一键启动**（PostgreSQL + migration + API）

```zsh
cd server
cp .env.example .env
# 编辑 .env：替换 POSTGRES_PASSWORD 与 APP_JWT__SECRET
docker compose -f docker-compose.dev.yml up --build
```

启动后访问 <http://127.0.0.1:8080>，Swagger 在 <http://127.0.0.1:8080/swagger/index.html>。首次 migration 写入内置管理员 `admin / admin123`（仅本地开发）。

**方式二：本机运行 + VS Code 断点调试**

```zsh
task init   # 在仓库根目录生成 server/configs/config.dev.yaml（随机 JWT 与本机上传目录）
# 编辑 server/configs/config.dev.yaml：替换 database.username/password
cd server
docker compose -f docker-compose.dev.yml up -d --wait postgres
APP_ENV=dev go run ./cmd/migrate up --kind all
APP_ENV=dev go run ./cmd/api
```

后端默认监听 `:8100`，使用 PostgreSQL。运行 `go test ./...` 执行后端单元测试；PostgreSQL 集成测试 `go test -tags=integration ./integration` 需要 Docker。

### 前端

```zsh
cd web
pnpm install --frozen-lockfile
pnpm dev   # 默认 http://localhost:5173
```

开发服务器把 `/api` 代理到 `http://127.0.0.1:8100`，因此默认无需配置 CORS。服务器监控菜单只在后端配置 `monitoring.enabled: true` 时由 `/auth/menus` 返回；开发环境可在 `server/configs/config.dev.yaml` 中开启。也可以在 `web/.env.local` 中设置 `VITE_API_BASE_URL=http://127.0.0.1:8100` 直连 API。生产默认同源部署，保持该变量为空。

前端登录后从 `/api/v1/auth/menus` 获取当前账号菜单，并与 `web/src/config/routes.tsx` 的本地页面注册匹配；未注册组件不会出现在侧边栏，无菜单权限的直接访问显示 403；所有业务与管理接口在后端统一按 `sys_menu.permission_code` 授权（`ADMIN` 兜底）。

## 文档

- 菜单、角色与前后端权限统一规格见[菜单功能和角色权限重新梳理规格](docs/requirements/rbac-menus-roles-spec.md)。
- 移动 APP 产品化 V1 已定稿，待实施。见[实施规格与验收矩阵](docs/requirements/app-productization-spec.md)、[交互原型](docs/requirements/app-prototype/index.html)和[开发提示词](docs/requirements/app-prototype/implementation-prompt.md)。
- 酒糟客户通过移动 APP 或其网页端办理[酒糟结算](docs/requirements/grain-settlement.md)，PC 管理后台功能规格见[酒糟结算 PC Web 规格](docs/requirements/grain-settlement-pc-spec.md)，司机使用独立手机过磅网页。

- 过磅统计见 [多端一致性审查](docs/requirements/weighbridge-stats-audit.md) 和 [修订规格](docs/requirements/weighbridge-stats-spec.md)（待评审）。
- 三端品牌资源与 Logo 展示见 [品牌资源规格](docs/requirements/branding-spec.md) 与 [素材维护与发布](branding/README.md)。
- 前端说明：[web/README.md](web/README.md)
- 后端启动与调试细节：[server/README.md](server/README.md)
- 侧边栏模板接入决策：[docs/adr/0014-sidebar-template-integration.md](docs/adr/0014-sidebar-template-integration.md)
- 脚手架的历史开发初始化设计与验收（涉及 SQLite 的内容已不适用）：[设计](docs/development-initialization.md)、[Spec](docs/development-initialization-spec.md)、[Issue #72](https://github.com/EziosWJ/base-project-golang/issues/72)
- 领域术语与开发约定见 [CONTEXT.md](CONTEXT.md) 和 [AGENTS.md](AGENTS.md)。
- 后端及平台决策见 [ADR](docs/adr/)。
- 厂云对接先读 [共享业务契约](docs/requirements/cloud-sync-contract.md)，再查 [v2–v5 同步接口](docs/requirements/weighbridge-sync-api-design.md)、[临时主体接口](docs/requirements/weighbridge-temporary-party-api.md) 或 [任务与 v6 契约](docs/requirements/weighbridge-task-and-manual-ticket-api.md)。验证入口见 [云端过磅开发说明](docs/requirements/weighbridge-cloud-development.md)。
- 原粮入厂见 [解耦与流程完善规格](docs/requirements/grain-intake-decoupling-spec.md)、[当前实现](docs/requirements/grain-intake-implementation.md)、[厂云协同接口](docs/requirements/grain-intake-collaboration-api.md)、[状态机和验收](docs/requirements/grain-intake-state-machine.md) 及 [目测规则](docs/requirements/material-inspection-method.md)。
- 总部查询和统计见 [云端过磅业务](docs/requirements/weighbridge-cloud-spec.md) 与 [统计及分析口径](docs/requirements/analytics-spec.md)。
- 业财一体化见 [规格说明书](docs/requirements/finance-integration-spec.md) 与 [API 契约](docs/requirements/finance-integration-api.md)。
- 酒糟手机过磅见 [酒糟手机过磅业务规格与 API 契约](docs/requirements/grain-outbound-mobile-spec.md)。
