# 移动客户端 AGENTS.md

请使用中文。`app/` 目录下所有移动端（React Native / Expo）页面、组件及原生模块 UI 的开发与重构，均以 [fenchichun-design-system](../fenchichun-app-architecture/fenchichun-design-system/README.md) 为**唯一设计契约与前端工程规范数据源（SSOT）**。

## 1. 开发前必读

1. [设计系统规范 (DESIGN_SYSTEM_SPEC.md)](../fenchichun-app-architecture/fenchichun-design-system/DESIGN_SYSTEM_SPEC.md)
2. [前端工程契约 (FRONTEND_CONTRACT.md)](../fenchichun-app-architecture/fenchichun-design-system/FRONTEND_CONTRACT.md)
3. [AI Agent 开发规则 (AGENT_RULES.md)](../fenchichun-app-architecture/fenchichun-design-system/ai/AGENT_RULES.md)
4. [UI 验收清单 (UI_REVIEW_CHECKLIST.md)](../fenchichun-app-architecture/fenchichun-design-system/ai/UI_REVIEW_CHECKLIST.md)
5. 按任务查阅对应明细：`tokens/`、`layout/`、`components/`、`patterns/`、`accessibility/`。

## 2. 工程分层与单向依赖边界

严格遵循 5 层架构与单向依赖（由 ESLint 强制拦截）：

```text
src/design-system/                 # Layer 1: Tokens、双主题 Provider、断点布局 Hook
  └── src/components/ui/           # Layer 2: Primitive 基础组件（仅依赖 design-system）
        └── src/components/shared|feedback|navigation/   # Layer 3: 公共骨架与通用 UI
              └── src/components/business/               # Layer 4: 业务领域组件
                    └── src/features/ + app/             # Layer 5: 业务编排与页面路由
```

- `src/design-system/` 禁止导入 `components/`、`features/`、`services/`、`db/`、`stores/`。
- `src/components/ui/` 禁止导入 `shared/`、`feedback/`、`navigation/`、`business/`、`features/`、`services/`、`db/`、`stores/`。
- `src/components/shared|feedback|navigation/` 禁止导入 `business/`、`features/`、`services/`、`db/`。

## 3. 核心红线

- **禁止硬编码色值**：业务页面与组件禁止出现 `#HEX` 字面量（由 ESLint 拦截），必须消费语义 Token（`bg-surface`、`text-foreground`、`bg-danger-subtle` 等）或运行时 `useThemeColors()`。禁止在业务代码直接使用 shadcn 别名（`primary`/`card`/`muted`/`destructive`）。
- **表面去硬边框与克制卡片化**：遵循 [ADR-0016](../docs/adr/0016-app-secondary-page-design-system.md)，浅色模式分组容器使用无外边框纯白 `rounded-2xl` 配温润微投影（深色模式微描边），禁止为单个列表行逐条套带框 Card；`StatusBadge` 默认使用无边框柔和色块（`soft`），深蓝底使用毛玻璃态（`frosted`），列表单行主状态徽章 ≤ 1 个（异常另计）。
- **二级页面统一积木与手势热区**：顶栏标题居中对称且右侧禁止放实心大按钮；核心列表页采用深藏青吸顶头（毛玻璃搜索 + 3~4 个高频文字主 Tab 配香槟金短指示条 + 右侧筛选抽屉，禁止椭圆胶囊串与 PC 上下翻页），高频新建用右下角深藏青香槟金 FAB；核心主表单采用深藏青焦点舞台（`HeroFormStage`）+ 无灰框纯白细分割线清单行（`FormRow`），禁止页面内手写无规范 `Pressable` 选择器；表单与详情底栏采用悬浮深藏青香槟金底岛（`FloatingActionDock`，严格 ≤ 2 按钮，低频动作进顶栏「更多 `···`」）。
- **状态语义分离**：生产环境禁止使用「待接入」「规划中」标签暴露未实现模块。
- **在线优先与防重**：严格区分 `SyncState`（`local-only` / `pending` / `syncing` / `synced` / `failed`），禁止把本地保存展示为服务端提交成功；关键写操作必须携带 `Idempotency-Key`（UUID）。
- **双主题、响应式与 OTA 边界**：所有页面使用 `ScreenScaffold` / `PageContainer` 处理安全区与唯一断点（`Compact <600` / `Medium 600–839` / `Expanded >=840`），支持 Light / Dark 双主题与系统字体缩放；UI 演进默认保持纯 JS/TS，不无故引入新原生依赖以保障 OTA 热更新。

## 4. 验证与交付要求

- 每次改动在仓库根目录执行 `task app:check`（运行 `eslint .` + `tsc --noEmit` + `vitest run`）。
- 交付说明须按 [AGENT_RULES.md](../fenchichun-app-architecture/fenchichun-design-system/ai/AGENT_RULES.md) 第 4 节列出：改动文件、复用的公共组件、覆盖的交互/异常/离线态、`task app:check` 结果，以及已验证/待真机验证的尺寸与主题范围。
