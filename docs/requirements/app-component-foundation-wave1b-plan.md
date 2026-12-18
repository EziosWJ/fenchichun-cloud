# 汾池春 APP 基础组件全面补齐升级计划（Wave 1B · Wave 3 前置）

日期：2026-12-18  
前置基线：[ADR-0016](../adr/0016-app-secondary-page-design-system.md) · [总实施规格](app-secondary-page-upgrade-spec.md) · [主任务清单](app-secondary-page-upgrade-tickets.md) · [app/AGENTS.md](../../app/AGENTS.md)

---

## 1. 当前已完成状态（交接基线）

已完成 **Wave 1A 基础件** 与 **Wave 2 四屏样板页**，并经用户真机验收确认视觉方向：
- **已定型视觉语言（方向 2 + 方案 B/C）**：
  - 暖灰宣纸画布 `#F6F5F2` + 无硬边框纯白大圆角卡片 `rounded-2xl` 配温润微投影（深色模式微描边 `dark:border-border/60`）。
  - **平直深藏青头部衔接（重要）**：`HeroFormStage` / `DetailHero` 底部保持**平直边界**（不要再额外包裹大圆角暖白底板 `rounded-t-3xl`），由下方第一张纯白卡片直接 `-mt-4` 往上叠压深蓝底边。
  - **悬浮底岛（`FloatingActionDock`）**：单主操作为**纯香槟金全圆角胶囊 + 深藏青字与箭头**（无外层粗黑框）；双操作为纤细深藏青悬浮胶囊底岛（`p-1`），左次操作 + 右香槟金主胶囊。
  - **列表顶部（方案 B + C）**：深藏青吸顶头（居中标题 + `SearchBar appearance="navy"` 毛玻璃胶囊）+ 3~4 个高频文字主 Tab（配香槟金短指示横条）+ 右侧「筛选 ▾」抽屉入口；右下角深藏青配香槟金圆形 `+` 徽标的 `FloatingActionButton`。
- **已验证样板页**：
  - `app/app/grain-intake/flow.tsx`（原粮流转列表）
  - `app/app/finance/requests.tsx`（付款申请列表 + 方向 2 无灰框表单）
  - `app/app/grain-intake/register.tsx`（流转单登记方向 2 表单）
  - `app/app/finance/requests/[id].tsx`（付款申请详情）
- **当前验证状态**：`task app:check` 全绿（ESLint 0 error / 0 warning、`tsc --noEmit` 0 error、Vitest 23/23 文件 167/167 用例通过），纯 JS/TS 无新增原生依赖，支持 OTA。

---

## 2. 本阶段目标（Wave 1B：P0 + P1 基础组件一次拉齐）

在进入 Wave 3 全量迁移存量二级页前，把目前仍停留在旧视觉风格（硬边框、方砖按钮、白抽屉套白阴影框、缺通用列表/筛选/骨架/开关组件）的 **表单、查询筛选、列表展示、反馈弹层** 四大类公共组件一次性全部补齐升级，确保点进每一个抽屉、日历、弹窗和未来新增功能都与方向 2 保持 100% 统一的高完成度质感。

### 严格约束
- 严守 [app/AGENTS.md](../../app/AGENTS.md) 5 层单向依赖与 ESLint 边界（禁止业务层硬编码 `#HEX`、禁止反向导入）。
- 严格纯 JS/TS，不引入新原生依赖（保障 OTA 热更新）。
- 客户侧已验收闭环（`(customer)/*`、`customer-bills.tsx`、`customer-payment-detail.tsx`）保持结构稳定，仅自然继承底层组件质感升级并确保零破坏。
- 所有改动必须通过 `task app:check`（ESLint + `tsc --noEmit` + Vitest）。

---

## 3. 任务拆解（T14 – T18）

### T14 · P0 反馈与弹层底座统一（`BottomSheetModal`、`ConfirmDialog`、`Toast`、`Empty/Error/Offline`）
- **写入范围**：
  - `app/src/components/shared/BottomSheetModal.tsx`
  - `app/src/components/feedback/ConfirmDialog.tsx`
  - `app/src/components/feedback/Toast.tsx`
  - `app/src/components/feedback/EmptyState.tsx`
  - `app/src/components/feedback/ErrorState.tsx`
  - `app/src/components/feedback/OfflineBanner.tsx`
- **具体升级**：
  1. `BottomSheetModal`：升级为 `rounded-t-3xl`、去掉外层生硬 `border-t border-border`、顶部增加居中柔和拖拽把手条（`h-1 w-10 rounded-full bg-border-strong/50`）、圆形浅灰关闭按钮、居中/清晰标题区与干净的底栏承托。
  2. `ConfirmDialog`：改 `rounded-3xl` 无硬框柔影、底部按钮改为全圆角胶囊（左 `tonal` 取消 + 右深藏青或危险红主确认）。
  3. `Toast`：去掉生硬彩色边框方条，升级为精致悬浮圆角白卡微阴影（深色模式用 `surface-elevated` 微描边）+ 柔和彩色状态图标圆底，确保飘在深藏青顶栏上也和谐克制。
  4. `EmptyState` / `ErrorState` / `OfflineBanner`：去掉硬外框（`border-danger-border` / `border-offline-border`），使用柔和底色 + `rounded-2xl`，操作按钮改为 `tonal` 圆角胶囊。

---

### T15 · P0 选择器 / 级联抽屉内部与日期组件升级
- **写入范围**：
  - `app/src/components/shared/SearchableSelect.tsx`
  - `app/src/components/shared/Cascader.tsx`
  - `app/src/components/shared/DateField.tsx`
  - `app/src/components/shared/DatePickerModal.tsx`
- **具体升级**：
  1. `SearchableSelect` 与 `Cascader` 抽屉内部：
     - 内部 `SearchBar` 改为 `appearance="filled"`（消除白抽屉里套白阴影框的违和感）。
     - `Cascader` 面包屑改为无框细底线文字 Tab 风格（选中深蓝加粗 + 底部短条）。
     - 多选/级联底部按钮改用全圆角胶囊（左 `tonal` 清空/重置 + 右主色确定）。
  2. `DateField`：新增 `renderTrigger?: (ctx: { open: () => void; clear: () => void; displayValue: string; hasValue: boolean }) => React.ReactNode`，使其与 `SearchableSelect` / `Cascader` 一样能无缝接入无灰框 `FormRow`。
  3. `DatePickerModal`：选中日期改深藏青圆点、今天配香槟金/品牌细圈标识；顶部增加「今天 / 昨天 / 本月初」快捷日期轻胶囊行（尊重 `minDate` / `maxDate` 禁用约束）。

---

### T16 · P0 查询与筛选积木（`SegmentedControl`、`FilterSheet`、`PeriodBar`）
- **写入范围**：
  - `app/src/components/ui/SegmentedControl.tsx`
  - `app/src/components/shared/FilterSheet.tsx`（新增：`FilterSheet` + `FilterOptionGroup`）
  - `app/src/components/shared/PeriodBar.tsx`（新增：常用时段切换「今天 / 本周 / 本月 / 自定义」+ 自定义日期条）
  - `app/src/components/shared/periodUtils.ts`（新增纯逻辑 helper 供单测）
- **具体升级**：
  1. `SegmentedControl`：去掉外层 `border-border` 与选中项 `border-brand-text/50` 硬框，升级为全圆角滑块胶囊（`rounded-full`）：浅色底用纯白浮影滑块，深色/深蓝头支持 `variant="navy"` 毛玻璃滑块，保持全部旧 Props 向后兼容。
  2. `FilterSheet` & `FilterOptionGroup`：抽离通用的多维筛选抽屉与 2/3 列无边框柔和选项网格（支持单选、可选多选与底栏「重置 + 查看结果」圆角胶囊），替代各列表页重复手写的抽屉网格与老式带框椭圆胶囊。
  3. `PeriodBar`：统一过磅、经营统计、酒糟结算高频复用的时段切换与自定义起止日期入口（支持 `tone="navy" | "default"`）。

---

### T17 · P1 表单与列表高复用积木（`FormChoiceRow` / `FormSwitchRow`、`GroupedList`、`ListSkeleton`、`MetricSummaryStrip`）
- **写入范围**：
  - `app/src/components/shared/FormChoiceRow.tsx`（新增：`FormChoiceRow` 行内 2~4 项轻选 + `FormSwitchRow` 统一样式开关/勾选行）
  - `app/src/components/shared/GroupedList.tsx`（新增：标准业务虚拟列表壳，自动处理首尾 `rounded-t-2xl / rounded-b-2xl` 连续浮影白卡、总数小条、下拉刷新、触底加载、空/错/骨架态与 FAB 避让）
  - `app/src/components/feedback/ListSkeleton.tsx`（新增：匹配 `RecordRow` 轮廓的柔和骨架占位卡片）
  - `app/src/components/shared/MetricSummaryStrip.tsx`（新增：`surface` 纯白无框微影 / `navy` 毛玻璃双态 2~4 栏等宽指标条，带竖向细分割线）
  - `app/src/components/shared/index.ts` & `app/src/components/feedback/index.ts`（统一导出）

---

### T18 · P1 业务组件对齐、样板页反哺复用、单测与文档同步
- **写入范围**：
  - `app/src/components/business/ApprovalRiskCard.tsx`（去硬边框、改微影纯白卡、接入暖铜 `ProgressBar` 与 `tabular` 金额）
  - `app/src/components/business/WeighingRecordItem.tsx`（同步无框柔和风格与等宽排版）
  - `app/app/grain-intake/flow.tsx`、`app/app/finance/requests.tsx`、`app/app/grain-intake/register.tsx`（反哺验证新抽出的 `GroupedList`、`FilterSheet`、`ListSkeleton`、`FormSwitchRow`）
  - `app/tests/wave1b-components.test.ts`（新增纯逻辑单元测试：日期快捷计算、`PeriodBar` 区间计算、`FilterOptionGroup` 状态辅助等）
  - `fenchichun-app-architecture/fenchichun-design-system/components/component-inventory.md` & `CHANGELOG.md`（登记新增组件）
- **验收标准**：
  - `task app:check` 全部绿灯（ESLint 0 error/warning、TypeScript 0 error、Vitest 全部通过）。
  - 完成后停在 **Wave 1B 验收节点**，向用户汇报改动清单与真机重点核对项，待用户确认后再启动 Wave 3（`T09`–`T13`）。
