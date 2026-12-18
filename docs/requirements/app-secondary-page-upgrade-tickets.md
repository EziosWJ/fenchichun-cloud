# 汾池春 APP 二级页面美化与基础组件升级任务清单

关联规格：[实施规格](app-secondary-page-upgrade-spec.md) · [ADR-0016](../adr/0016-app-secondary-page-design-system.md)

---

## 1. 依赖关系与执行波次总览

```text
Wave 1（基础组件与 Hook）
  T01 (Layer 2 原语升级)
   ├──▶ T02 (页面骨架：ScreenScaffold / TopBar / OverflowMenu / StickyActionBar / FAB / DetailHero)
   ├──▶ T03 (列表与详情积木：SectionCard / FilterBar / StatusBadge soft / RecordRow / StepDots / KeyValueGroup / Timeline)
   └──▶ T04 (表单积木与 Hook：FormSection / 选择器浅灰填充统一 / SearchBar / useUnsavedChangesGuard / useFormErrorScroll)
         │
         ▼（T02 + T03 + T04 完成后统一收口导出）
  T05 (shared/index.ts 导出收口 + 基础组件逻辑单元测试)
         │
         ▼
Wave 2（3 个样板页 —— 可并行开发，完成后进入真机验收闸门）
  ├── T06 (列表样板：原粮入厂流转 flow.tsx)
  ├── T07 (表单样板：付款申请 requests.tsx 表单+列表 + register.tsx 选择器收口)
  └── T08 (详情样板：付款申请详情 requests/[id].tsx)
         │
         ▼  【闸门：真机 / 双主题 / 键盘 / 物理返回验收确认】
Wave 3（存量员工二级页分域并行迁移）
  ├── T09 (业财一体化其余二级页)
  ├── T10 (原粮入厂其余二级页与队列)
  ├── T11 (过磅记录、酒糟员工侧与经营统计)
  └── T12 (账号设置与通用二级页)
         │
         ▼
Wave 4（客户侧回归与全量收尾）
  └── T13 (客户侧回归检查 + 文案/无障碍/深浅色核对 + task app:check)
```

> **并行写入约束**：`T02`、`T03`、`T04` 彼此写入互不重叠的独立文件，暂不改动公共桶文件 `src/components/shared/index.ts`，由 `T05` 统一收口导出并补全单元测试，避免并行冲突。

---

## 2. 详细 Tickets

### T01 · Layer 2 原语组件升级（`Card`、`Button`、`Input`）
- **Blocked by**：无（可立即启动）
- **写入范围**：
  - `app/src/components/ui/Card.tsx`
  - `app/src/components/ui/Button.tsx`
  - `app/src/components/ui/Input.tsx`
  - `app/tests/design-system.test.ts`
- **任务目标**：
  1. `Card` 支持 `variant?: 'flat' | 'outlined'`（默认 `flat`：浅色无外边框 + 深色 `border-border/60`）与 `padding?: 'none' | 'sm' | 'md'`。
  2. `Button` 新增 `tonal` 次操作变体（浅灰无硬框）以及 `leftIcon` / `rightIcon` 插槽。
  3. `Input` 默认采用 `appearance="filled"`（`bg-surface-secondary` 浅灰填充槽，聚焦显 `border-brand`，报错显 `border-danger`），支持 `inputSize="hero"`、`prefix`、`suffix`、`clearable`、`tabular`。
- **验收标准**：
  - 所有现有调用方零破坏（旧 Props 全部向后兼容）。
  - 严格遵守 ESLint Layer 2 边界（不导入 `shared/`、`features/`、`stores/`，无硬编码色值）。
- **验证命令**：`task app:check`

---

### T02 · 页面骨架与交互容器升级（顶栏、详情头、底栏、FAB）
- **Blocked by**：`T01`
- **写入范围**：
  - `app/src/components/shared/ScreenScaffold.tsx`
  - `app/src/components/shared/PageHeader.tsx`
  - `app/src/components/shared/OverflowMenu.tsx`（新增）
  - `app/src/components/shared/DetailHero.tsx`（新增）
  - `app/src/components/shared/StickyActionBar.tsx`（新增）
  - `app/src/components/shared/FloatingActionButton.tsx`（新增）
- **任务目标**：
  1. `ScreenScaffold` 增加 `header`、`stickySubHeader`、`floatingAction`、`hideFooterOnKeyboard`（默认 `true`），处理键盘显隐避让与 FAB 底部防遮挡留白。
  2. `PageHeader` 支持 `variant="sticky"` 固定清爽顶栏及右上角 `actions` 自动收口为 `OverflowMenu`（`···`）。
  3. 新增无山水插画紧凑深藏青 `DetailHero`、严格 ≤ 2 按钮的 `StickyActionBar` 和右下角悬浮胶囊 `FloatingActionButton`。
- **验收标准**：
  - 兼容现有未传 `header` 的所有页面。
  - `StickyActionBar` 仅暴露 `primary` 与可选 `secondary` 槽位，支持安全区底部内边距。
- **验证命令**：`task app:check`

---

### T03 · 列表与详情中层积木（分组卡、筛选条、标准行、步骤点、键值组、时间轴）
- **Blocked by**：`T01`
- **写入范围**：
  - `app/src/components/shared/StatusBadge.tsx`
  - `app/src/components/shared/SectionCard.tsx`（新增）
  - `app/src/components/shared/FilterBar.tsx`（新增）
  - `app/src/components/shared/RecordRow.tsx`（新增）
  - `app/src/components/shared/StepDots.tsx`（新增）
  - `app/src/components/shared/KeyValueGroup.tsx`（新增）
  - `app/src/components/shared/Timeline.tsx`（新增）
- **任务目标**：
  1. `StatusBadge` 默认切换为无边框柔和色块 `variant="soft"`，保留 `outline` 兼容。
  2. 新增全站通用无边框分组卡 `SectionCard`、单行横向筛选条 `FilterBar`（带筛选抽屉入口与计数角标）、业务列表标准行 `RecordRow`、紧凑点状步骤条 `StepDots`、详情键值组 `KeyValueGroup` 及审批/流转 `Timeline`。
- **验收标准**：
  - 所有数字显示位默认启用 `tabular-nums`，所有状态均保留文字不单靠颜色传递。
  - 深浅主题均使用语义 Token，无硬编码色值。
- **验证命令**：`task app:check`

---

### T04 · 表单中层积木、选择器质感统一与公共表单 Hook
- **Blocked by**：`T01`
- **写入范围**：
  - `app/src/components/shared/FormSection.tsx`（新增）
  - `app/src/components/shared/SearchableSelect.tsx`
  - `app/src/components/shared/Cascader.tsx`
  - `app/src/components/shared/DateField.tsx`
  - `app/src/components/shared/SearchBar.tsx`
  - `app/src/hooks/useUnsavedChangesGuard.ts`（新增）
  - `app/src/hooks/useFormErrorScroll.ts`（新增）
  - `app/src/components/shared/formUtils.ts`（新增，纯逻辑 helper 便于单测）
- **任务目标**：
  1. 新增 `FormSection`（无边框分组白卡 + 低频选填可折叠 + 有值/有错自动展开）。
  2. 将 `SearchableSelect`、`Cascader`、`DateField` 触发框全部统一为浅灰填充槽（`bg-surface-secondary`），与 `Input` 视觉高度/圆角一致；`SearchBar` 去硬边框并支持抽屉内 `filled` 态。
  3. 沉淀公共表单 Hook：`useUnsavedChangesGuard`（统一左上角返回与 Android 物理返回拦截）和 `useFormErrorScroll`（提交报错自动滚到首个错误字段）。
- **验收标准**：
  - 选择器现有单选、多选、搜索、级联逻辑测试（`tests/select-components.test.ts`）全部通过。
  - `formUtils.ts` 纯函数不依赖 RN 运行时，可直接 Vitest 单测。
- **验证命令**：`task app:check`

---

### T05 · `shared/index.ts` 统一导出与基础组件逻辑测试补全
- **Blocked by**：`T02`、`T03`、`T04`
- **写入范围**：
  - `app/src/components/shared/index.ts`
  - `app/tests/secondary-ui-helpers.test.ts`（新增）
- **任务目标**：
  1. 在 `src/components/shared/index.ts` 统一导出 `T02`–`T04` 新增的全部组件与类型。
  2. 为选填分组折叠逻辑、首个错误字段定位排序、未保存返回状态机、状态降噪 helper 补齐 Vitest 单元测试。
- **验收标准**：
  - Wave 1 全部组件可通过 `@/components/ui`、`@/components/shared`、`@/hooks/*` 正常导入。
  - `task app:check` 全部绿灯。
- **验证命令**：`task app:check`

---

### T06 · 列表样板页：原粮入厂流转（`grain-intake/flow.tsx`）
- **Blocked by**：`T05`
- **写入范围**：
  - `app/app/grain-intake/flow.tsx`
  - `app/src/features/grain-intake/display.ts`（新增，纯函数推导原粮 4 环节 `StepDotItem[]`）
  - `app/tests/grain-intake-display.test.ts`（新增）
- **任务目标**：
  1. 切换为固定清爽顶栏 `PageHeader variant="sticky"`，移除右上角实心「新建登记」按钮，改用右下角 `FloatingActionButton`。
  2. 用 `SearchBar` + 单行横向 `FilterBar` 替换原 8 胶囊多行折行。
  3. 切换为 `FlatList` + `useInfiniteQuery` 触底加载更多 + 下拉刷新；行内改用 `RecordRow` + `StepDots`（1 主状态 `soft` 徽章 + 4 点步骤条）。
- **验收标准**：
  - 首屏可见更多流转单，无多行筛选挤压与满屏带框 `FactPill`。
  - 保留原有权限控制、空态、失败重试与离线横幅。
- **验证命令**：`task app:check`

---

### T07 · 表单样板页：付款申请表单/列表（`finance/requests.tsx`）与流转单登记（`grain-intake/register.tsx`）
- **Blocked by**：`T05`
- **写入范围**：
  - `app/app/finance/requests.tsx`
  - `app/app/grain-intake/register.tsx`
  - `app/src/features/finance/display.ts`（新增，纯函数推导付款申请主进度徽章 + 异常警示 + 次要状态文案）
  - `app/tests/finance-display.test.ts`（新增）
- **任务目标**：
  1. `requests.tsx` 表单拆分为 3 张 `FormSection`（「付款对象与合同」「金额与事由」「补充信息」），金额改用大号等宽 `Input inputSize="hero" prefix="¥"`；底部 `StickyActionBar` 放「存草稿」+「提交审批」，「保存到本机」收口至顶栏 `OverflowMenu`；接入失焦校验、`useFormErrorScroll`、`useUnsavedChangesGuard`。
  2. `requests.tsx` 列表同步升级为固定顶栏、单行 `FilterBar`、`FlatList` 触底加载（淘汰上下翻页）、`RecordRow`（状态降噪）、右下角 `FloatingActionButton`。
  3. `register.tsx` 删除手写 `Pressable` 选框，全面改用 `FormSection` + `FormField` + `SearchableSelect` + `StickyActionBar` + `useUnsavedChangesGuard`，低频选填归入可折叠「补充信息」卡。
- **验收标准**：
  - 付款申请草稿、本机草稿、编辑重提与流转单登记/更正/自动带出未关联化验单逻辑零回归。
  - 状态降噪映射由 `finance-display.test.ts` 覆盖全部审批/付款/回票组合。
- **验证命令**：`task app:check`

---

### T08 · 详情样板页：付款申请详情（`finance/requests/[id].tsx`）
- **Blocked by**：`T05`
- **写入范围**：
  - `app/app/finance/requests/[id].tsx`
- **任务目标**：
  1. 首屏切换为紧凑深藏青 `DetailHero`（单号/类型、收款方、大号 `¥` 金额、主进度状态、4 栏资金/回票指标及超额警示条），下方纯白 `SectionCard` 轻微上叠 `-mt-3`。
  2. 删除页面私有 `InfoRow`，用 `KeyValueGroup` 统一展示申请单信息、收款账户与关联合同；审批轨迹改用 `Timeline`。
  3. 待我审批主操作（「驳回」+「同意付款」）进 `StickyActionBar`；撤回、出纳退回、催票、编辑等条件动作收口至 `DetailHero` 右上角 `OverflowMenu`。
- **验收标准**：
  - 所有角色权限（申请人/审批人/出纳/财务记账/红冲）的可见动作与后端请求零回归。
  - 审批意见输入与驳回必填校验交互清晰顺手。
- **验证命令**：`task app:check`

---

### 🚧 真机验收闸门（Wave 2 → Wave 1B 组件全面补齐 → Wave 3）
完成 `T06`、`T07`、`T08` 并经真机定调方向 2（平直深蓝头 + 首卡直接 `-mt-4` 上叠 + 纯香槟金单主按钮 + 方案 B/C 深蓝筛选顶栏）后，先执行 [Wave 1B 基础组件全面补齐计划（T14–T18）](app-component-foundation-wave1b-plan.md)，把抽屉底座、日历、分段器、筛选抽屉、列表壳、骨架屏与反馈弹窗一次升级到位，再并行展开 Wave 3 存量页迁移。

---

### T09 · 业财一体化其余二级页迁移
- **Blocked by**：`T06`、`T07`、`T08`（样板验收通过）
- **写入范围**：
  - `app/app/finance/approvals.tsx`
  - `app/app/finance/cashier.tsx`
  - `app/app/finance/dashboard.tsx`
  - `app/app/finance/accounts/index.tsx`
  - `app/app/finance/accounts/[id].tsx`
  - `app/app/finance/contracts/[id].tsx`
  - `app/app/finance/unbilled.tsx`
  - `app/app/finance/invoice-scan.tsx`
- **任务目标**：按样板页标准统一顶栏、无框分组卡、`FilterBar`、`RecordRow`、`DetailHero`（账户/合同详情）、`KeyValueGroup` 与 `StickyActionBar`，清理多余边框与静态解释文案。
- **验证命令**：`task app:check`

---

### T10 · 原粮入厂其余二级页与队列迁移
- **Blocked by**：`T06`、`T07`、`T08`（样板验收通过）
- **写入范围**：
  - `app/app/grain-intake/trips/[id].tsx`
  - `app/app/grain-intake/lab.tsx`
  - `app/app/grain-intake/exit-check.tsx`
  - `app/app/queue.tsx`
- **任务目标**：流转单详情切换为 `DetailHero` + `SectionCard` + `KeyValueGroup` + `Timeline` + `StickyActionBar` + `OverflowMenu`；化验录入与出厂核验套用表单方案 A（含未保存防误退与浅灰填充槽）；岗位待办队列统一固定顶栏与 `RecordRow`。
- **验证命令**：`task app:check`

---

### T11 · 过磅记录、酒糟员工侧与经营统计迁移
- **Blocked by**：`T06`、`T07`、`T08`（样板验收通过）
- **写入范围**：
  - `app/app/weighbridge/records.tsx`
  - `app/app/finance/grain-settlement*.tsx`（含 `[id].tsx`）
  - `app/app/finance/distiller-grains.tsx`
  - `app/app/business/{koji-stats,wood-chips,other-materials}.tsx`
  - `app/src/features/material-stats/MaterialStatsScreen.tsx`
  - `app/src/features/settlement/{BossConfirmDetailScreen,BossConfirmListScreen,SettlementFormScreen,SettlementPricingScreen,SettlementRecordsScreen,SettlementScreen}.tsx`
- **任务目标**：统一固定顶栏、无边框分组卡、`FilterBar`、`DetailHero`（结算确认详情）、表单方案 A 与 `StickyActionBar`；保留既有的过磅单全屏横屏预览与统计精简口径。
- **验证命令**：`task app:check`

---

### T12 · 账号设置与通用二级页迁移
- **Blocked by**：`T06`、`T07`、`T08`（样板验收通过）
- **写入范围**：
  - `app/app/account/{profile,change-password,appearance,drafts,about,diagnostics}.tsx`
  - `app/src/features/auth/{ProfileDetails,ChangePasswordScreen,AppearanceScreen,DraftsScreen,AboutScreen,DiagnosticsScreen}.tsx`
  - `app/app/messages.tsx`、`app/src/features/messages/index.tsx`
  - `app/app/favorites.tsx`
- **任务目标**：统一固定清爽顶栏、无边框纯白 `SectionCard`、表单方案 A（改密/个人资料）与 `StickyActionBar`（常用管理保存栏），使二级设置页与一级「我的」页无缝过渡。
- **验证命令**：`task app:check`

---

### T13 · 客户侧回归检查与全量验收收尾
- **Blocked by**：`T09`、`T10`、`T11`、`T12`
- **写入范围**：按需微调客户侧受底层组件样式升级影响的局部间距/对比度（`app/src/features/settlement/Customer*.tsx`、`app/app/customer-*.tsx`），不改动页面结构与业务闭环。
- **任务目标**：
  1. 逐项核对 [UI_REVIEW_CHECKLIST.md](../../fenchichun-app-architecture/fenchichun-design-system/ai/UI_REVIEW_CHECKLIST.md) 与根目录前端文案精简规则。
  2. 确认零新原生依赖（可走 OTA 热更新）、零硬编码色值、零分层越界。
  3. 运行完整 `task app:check` 与 Android/Web 打包验证（`pnpm --dir app run export:android`）。
- **验证命令**：`task app:check`
