# AGENTS.md

请使用中文。先读 [README 的当前基线](README.md#当前基线) 和 [领域术语表](CONTEXT.md)，再按任务读取对应契约和源码。用搜索定位相关文件，避免递归遍历整个 `server/` 或 `web/`。开发入口为 `server/`、`web/` 和 `app/`，在各自目录内修改。`miniprogram/` 已放弃归档，不再开发、维护或修改。

## 云端更新

用户要求更新现有汾池春云端服务时，使用项目技能 [fenchichun-deploy](.agents/skills/fenchichun-deploy/SKILL.md)。首次缺少服务器配置时交互引导填写，使用 `task deploy:init` 保存。日常在仓库根目录执行 `task deploy`，使用本机忽略的 `.deploy.env`。默认包含工作区改动，用户已完成测试，直接快速部署，不重复跑测试或检查任务。程序无变化且无待迁移时跳过发布，否则自动备份并执行待处理迁移。仅检查时使用 `task deploy:check`。断线先查 `task deploy:history` 和 `task deploy:status`，避免重复发布。出现 `blocked.json` 先按 [部署与恢复](README.md#云端一键更新) 排查，禁止自动用旧库覆盖可能已有新写入的数据库。

## 开发与验证

- 使用根目录 [Taskfile.yml](Taskfile.yml) 的已有任务。后端配置使用 `server/configs/config.dev.yaml`，数据库与 JWT 配置放在该文件。启动、端口、迁移与部署步骤见 [README](README.md#快速开始)。
- 后端改动执行 `task backend:check`。涉及 PostgreSQL 契约时，用隔离数据库执行 `task backend:integration`。Schema 与种子数据通过显式 Goose migration 管理。修改 REST API 时，更新 Handler/DTO 注释、生成的 Swagger 和对应契约。
- Web 改动执行 `task frontend:lint`、`task frontend:typecheck`、`task frontend:test`、`task frontend:build`。依赖使用 pnpm 和仓库锁文件。
- 移动 APP 按 [app/AGENTS.md](app/AGENTS.md) 与 [fenchichun-design-system](fenchichun-app-architecture/fenchichun-design-system/README.md) 开发，静态与单测验证用 `task app:check`。原粮入库、门卫放行等员工现场作业统一使用 `app/`，已放弃 `miniprogram/`。
- 酒糟过磅网页在 `outbound-web/` 独立维护，不接入移动 APP；改动执行 `task outbound:check`。匿名网页会话接口位于 `/api/v1/grain-outbound/web/*`，入口 key 通过环境变量 `GRAIN_OUTBOUND_WEB_ENTRY_KEY` 配置，禁止把业务接口做成无鉴权公开接口。
- 长时间运行的任务需要健康检查或超时和清理。API 用 `/health` 检查进程存活，用 `/ready` 检查数据库就绪。报告实际执行的验证与阻塞原因。
- 实现前明确有实质影响的假设。将改动限制在需求范围，沿用现有边界和模式。用可验证结果判断完成。

## 按任务查阅

- 后端分层、数据库、配置、审计及 API 前缀见 [ADR](docs/adr/)。Handler 处理 HTTP，Service 负责业务规则，Repository 负责持久化。
- 跨端字段、同步、重试、版本及联调场景见 [README 的文档入口](README.md#文档)。领域术语和 ADR 的维护方式见 [docs/agents/domain.md](docs/agents/domain.md)。
- 工作项使用本仓库 GitHub Issues，见 [Issue tracker](docs/agents/issue-tracker.md) 和 [分流标签](docs/agents/triage-labels.md)。

## 前端文案（web、outbound-web、app）

- 新建、修改、复用页面、卡片、表单和弹窗时，默认只展示识别对象、判断状态和完成操作所需的信息。除非需求明确指定，禁止自行添加解释性副标题、功能简介、操作教程、静态备注、温馨提示或注意事项。开发背景、实现细节和验收说明留在文档中。
- 标题、字段名或按钮已表达的信息不再重复。例如「磅单查询」下不加「可按车牌号和日期查询磅单」。组件提供可选的 subtitle、description、extra 等属性时默认留空，不把多余说明移到占位符或提示气泡中。
- 保留真实业务备注、必要的单位和输入约束、无障碍标签、空态、校验错误、风险警告和不可逆操作确认。按状态就近显示简短、可执行的提示，例如称重未稳定时显示「重量未稳定，暂不能提交」。
- 交付前逐条检查本次新增或改动的可见文案。删掉一句后，用户仍能准确判断状态并安全完成操作，就删掉这句。检查公共组件是否自动带出多余说明。

## 品牌资源（web、outbound-web、app）

- 按[品牌资源规格](docs/requirements/branding-spec.md)的展示位置接入 `BrandLogo`。配置与素材统一维护在 [branding/](branding/README.md)，页面传位置键与实际容器明暗，旁边有品牌名称时将标志标为装饰。
- 修改源素材后执行 `task branding:check`，需要手动生成时执行 `task branding:sync`。各端构建读取生成物，页面不要硬编码素材路径，也不要提交生成物或发布未确认的商标衍生图。

## Web 开发

- 使用 React、Ant Design、CSS Modules 与 Ant Design Design Token，复用现有图标库和 Axios 客户端。MSW 用于测试，真实开发和生产默认关闭。
- 将模块 API 放在 `web/src/features/<module>/api.ts`，在 `web/src/lib/api/` 统一解包 `{ code, message, data }`、检查业务码、转换 `records → items`、规范化 `ApiError` 并处理 401。页面展示业务失败信息，公共层统一返回错误。
- `/api/v1/auth/menus` 的 `component` 对应 `web/src/config/routes.tsx` 的 `menuComponent`。新增菜单页面同步维护服务端菜单和本地路由。直接访问、刷新和标签恢复统一使用 `menuPath` 守卫，缺少菜单展示 403。通知和公告管理入口仅向 `ADMIN` 开放，服务端按各接口授权。面包屑、标签和侧栏状态从路由与菜单派生。
- 页面覆盖加载、空数据和失败状态，危险操作需确认。列表分页、关键词、筛选和排序通过 `useListUrlState` 同步 URL。
- 排查 Ant Design 浮层时，在原路由复现，并与仓库中同类控件对照。检查数据、挂载位置、坐标、遮挡和横向溢出，通过组件 API 或共享配置修复。减少动效使用 `ConfigProvider` 的 `token.motion`，只对项目自身节点使用全局 CSS 动效覆盖。浏览器验证普通和减少动效模式下的展开、选中和溢出，搜索控件还需验证筛选和空结果。可参考 `node web/tests/weighbridge/select-popups.smoke.mjs`。
