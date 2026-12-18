# 汾池春 APP 二级页面美化与基础组件升级实施规格

日期：2026-12-18  
基线依据：[ADR-0016](../adr/0016-app-secondary-page-design-system.md) · [fenchichun-design-system](../../fenchichun-app-architecture/fenchichun-design-system/README.md) · [app/AGENTS.md](../../app/AGENTS.md)

---

## 1. 目标与边界

### 1.1 目标
把一级页面已验证的「暖灰米白画布 `#F6F5F2` + 无边框纯白大圆角分组卡 + 深藏青/香槟金品牌强调」视觉语言与单手拇指操作习惯，沉淀到 `app/src/components/ui`（Layer 2）与 `app/src/components/shared`（Layer 3）公共组件层，再通过 3 个样板页验收并分域推广至全量员工二级页面，确保未来新增功能复用基础组件即默认具备一致的高完成度质感。

### 1.2 明确 Out-of-Scope（不做）
- **不新增原生依赖**：严格纯 JS/TS 改造，不修改 `app.config.ts` 原生权限或插件，确保可直接走 `task mobile:ota` 热更新交付。
- **不修改后端 API 契约与权限模型**：完全复用现有 `/api/v1` 接口、分页字段与幂等语义。
- **不重构客户侧页面布局**：外部酒糟客户侧（`(customer)/*`、`customer-bills.tsx`、`customer-payment-detail.tsx`）已在 V1 验收闭环，仅自然继承底层基础组件（`Input`、`Button`、`StatusBadge`、`BottomSheetModal` 等）的质感升级并做回归检查。
- **不强绑宽屏主从双栏**：`Medium` / `Expanded` 宽屏本轮统一依靠 `PageContainer` 居中限宽（`form: 640px`、`content: 960px`、`workspace: 1200px`）与规整留白保证体验。

---

## 2. Layer 2（`app/src/components/ui/`）基础原语升级规格

> 依赖红线：`src/components/ui/` 仅可依赖 `src/design-system/`、`./cn` 及 RN / Lucide / CVA，禁止导入 `shared/`、`feedback/`、`navigation/`、`features/`、`stores/`。

### 2.1 `Card.tsx`（向后兼容升级）
- **改造目标**：默认去掉浅色模式外边框，与首页 `WorkspaceGroup` 视觉对齐；深色模式保留极细低对比描边防边界发糊。
- **Props 扩展**：
  ```ts
  export interface CardProps extends ViewProps {
    /** default: 纯白分组面；muted: 浅暖灰辅助面 */
    muted?: boolean;
    /** flat(默认): 浅色无外边框 + 深色微描边；outlined: 显式细边框（用于高对比提示块） */
    variant?: 'flat' | 'outlined';
    /** none / sm(p-3) / md(p-4, 默认) */
    padding?: 'none' | 'sm' | 'md';
  }
  ```
- **视觉实现**：
  - `flat`：`rounded-2xl bg-surface dark:border dark:border-border/60`（`muted` 时切 `bg-surface-secondary`）。
  - `outlined`：`rounded-2xl border border-border bg-surface`。

### 2.2 `Button.tsx`（增强层级）
- **改造目标**：新增 `tonal` 柔和次操作变体，替代页面里大量生硬的 `border-border-strong` 描边按钮。
- **Props 扩展**：
  - `variant` 新增 `'tonal'`：`bg-surface-secondary active:opacity-80`，文字 `text-foreground font-semibold`。
  - 新增可选 `leftIcon?: React.ReactNode` / `rightIcon?: React.ReactNode`（支持直接传图标而不必手写 `<View className="flex-row">` 包裹）。
  - 现有 `primary`、`secondary`、`outline`、`ghost`、`destructive` 与 `sm / md / lg` 保持向后兼容。

### 2.3 `Input.tsx`（浅灰填充槽 + 业务数字输入增强）
- **改造目标**：成为表单方案 A 的默认输入原语，消除“白卡套白框”的硬边框感，并补齐金额/重量/清空能力。
- **Props 扩展**：
  ```ts
  export interface InputProps extends TextInputProps {
    label?: string;
    error?: string;
    helperText?: string;
    /** filled(默认): 浅灰填充槽；outlined: 保留白底细框（兼容登录页等特殊场景） */
    appearance?: 'filled' | 'outlined';
    /** md(默认 48px) / hero(大号金额或重量输入，24px tabular-nums) */
    inputSize?: 'md' | 'hero';
    /** 前缀文本或节点（如 '¥'） */
    prefix?: React.ReactNode;
    /** 后缀文本或节点（如 '吨'、'%'、'元'） */
    suffix?: React.ReactNode;
    leftSlot?: React.ReactNode;
    clearable?: boolean;
    onClear?: () => void;
    tabular?: boolean;
    isPassword?: boolean;
    disabled?: boolean;
    containerClassName?: string;
  }
  ```
- **交互与状态**：
  - `filled` 默认：`border border-transparent bg-surface-secondary rounded-xl`；聚焦态：`border-brand bg-surface`；报错态：`border-danger bg-surface`；禁用态：`bg-disabled border-transparent`。
  - `clearable && Boolean(value) && isEditable && !isPassword` 时右侧显示 `X` 清空按钮（`hitSlop={10}`，点击调用 `onClear?.()` 或 `onChangeText?.('')`）。
  - `inputSize === 'hero'` 时自动开启 `tabular-nums` 与 `text-title font-semibold`。

---

## 3. Layer 3（`app/src/components/shared/`）中层页面积木规格

> 依赖红线：`src/components/shared/` 禁止导入 `business/`、`features/`、`services/`、`db/`。

### 3.1 `ScreenScaffold.tsx`（支持固定顶栏与键盘友好底栏）
- **现状问题**：`PageHeader` 放在 `children` 里会随 `ScrollView` 滚走；无内置 `FloatingActionButton` 挂载槽；底栏未区分键盘弹起状态。
- **Props 扩展（完全兼容现有调用）**：
  ```ts
  export interface ScreenScaffoldProps extends ViewProps {
    branded?: boolean;
    scroll?: boolean;
    /** 固定在滚动区上方的顶栏（TopBar / PageHeader） */
    header?: React.ReactNode;
    /** 紧贴顶栏下方的固定工具条（如列表 SearchBar + FilterBar） */
    stickySubHeader?: React.ReactNode;
    /** 右下角悬浮按钮槽（FloatingActionButton），独立于滚动内容 */
    floatingAction?: React.ReactNode;
    /** 底部固定操作栏（StickyActionBar） */
    footer?: React.ReactNode;
    /** 默认 true：软键盘弹起时自动隐藏底部 footer，避免 Android 把底栏顶到屏幕正中挤压输入区 */
    hideFooterOnKeyboard?: boolean;
    refreshing?: boolean;
    onRefresh?: () => void;
    edges?: Edge[];
    maxWidth?: PageMaxWidth;
    banner?: React.ReactNode;
    contentClassName?: string;
    scrollRef?: React.Ref<ScrollViewInstance>;
    keyboardDismissMode?: ScrollViewProps['keyboardDismissMode'];
  }
  ```
- **关键行为**：
  - 当传入 `header` 时，顶部安全区背景自动匹配顶栏底色（`branded` 为 `colors.navy`，普通二级页为 `bg-background`），`header` 固定在 `ScrollView` 之上，滚动正文时始终可见。
  - 当 `floatingAction` 存在且 `scroll={true}` 时，滚动区底部自动追加 `pb-24` 留白，确保末行记录不被 FAB 遮挡。
  - 监听 `Keyboard.addListener('keyboardDidShow' / 'keyboardDidHide')`（iOS 可用 `keyboardWillShow` / `keyboardWillHide`），`hideFooterOnKeyboard` 开启时平滑隐藏 `footer`，键盘收起立刻恢复贴底显示；同时配合 `KeyboardAvoidingView`（或系统 `adjustResize`）保证聚焦输入框滚入可视区。

### 3.2 `PageHeader.tsx` 与 `OverflowMenu.tsx`（固定清爽顶栏 + 右上角「更多」）
- **升级 `PageHeader`**：
  - 增加 `variant?: 'default' | 'sticky' | 'transparent'`：作为 `ScreenScaffold.header` 使用时采用 `sticky` 紧凑高度（`min-h-[52px]`、垂直居中、单行标题 `text-title-sm font-semibold`、无冗余下边距），左侧 44×44 返回按钮，右侧仅承载轻量图标/文字操作或 `OverflowMenu` 触发按钮。
  - 若有 `actions?: OverflowAction[]`（超过底栏容量的低频动作），右侧自动渲染 `MoreHorizontal`（`···`）按钮，点击拉起轻量底部动作清单（基于 `BottomSheetModal`）。
  ```ts
  export interface OverflowAction {
    key: string;
    label: string;
    icon?: LucideIcon;
    destructive?: boolean;
    disabled?: boolean;
    onPress: () => void;
  }
  ```

### 3.3 `DetailHero.tsx`（核心单据详情页紧凑深藏青摘要头）
- **定位**：用于付款申请详情、原粮流转单详情、结算确认详情等核心业务单据，取代普通白框概览卡，与一级 `BrandHeader` 血脉相连但无山水插画、更紧凑克制。
- **Props API**：
  ```ts
  export interface DetailHeroMetric {
    label: string;
    value: string;
    tone?: 'default' | 'accent' | 'danger';
  }

  export interface DetailHeroProps {
    /** 顶部轻导航：返回与右侧轻量动作/更多菜单 */
    onBack?: () => void;
    navTitle?: string;
    rightSlot?: React.ReactNode;
    /** 顶部对象副标（如单号 · 费用类型 / 车牌所属厂区） */
    eyebrow?: string;
    /** 主对象名（收款方 / 车牌号） */
    title: string;
    /** 核心高亮指标（大号 tabular-nums，如 ¥ 12,500.00 或 34.28 吨） */
    primaryValue?: string;
    primaryLabel?: string;
    /** 紧邻主值的轻量状态徽章或自定义状态区 */
    statusSlot?: React.ReactNode;
    /** 底部 2~4 项横排摘要指标 */
    metrics?: readonly DetailHeroMetric[];
    /** 风险警示横条（如超额说明、异常提示） */
    alertText?: string;
  }
  ```
- **视觉实现**：
  - 使用 `colors.heroStart` → `colors.heroEnd` 线性渐变（复用 `react-native-svg` `LinearGradient`，无山水线稿），文字用 `colors.onNavy` / `colors.onNavySecondary`，强调指标用 `colors.champagne`。
  - 底部 `pb-7`，正文容器以 `-mt-3 gap-3` 轻微上叠纯白 `SectionCard`。

### 3.4 `SectionCard.tsx` 与 `FormSection.tsx`（统一分组容器）
- **`SectionCard`**：全站通用的无外边框纯白分组卡（泛化首页 `WorkspaceGroup`），支持可选头部标题、右侧轻量动作、内部分割线与无内边距列表模式（`contentPadding="none"` 给 `RecordRow` / `ActionRow` 使用）。
  ```ts
  export interface SectionCardProps extends ViewProps {
    title?: string;
    meta?: string;
    action?: React.ReactNode;
    contentPadding?: 'none' | 'md';
  }
  ```
- **`FormSection`**：面向表单方案 A 的专用分组卡，内置“低频选填默认折叠”能力：
  ```ts
  export interface FormSectionProps {
    title: string;
    /** 支持折叠（如「补充信息」超过 3 个选填项时默认折叠） */
    collapsible?: boolean;
    /** 初始展开状态；当 hasValue 为 true 时强制初始展开避免隐藏已有数据 */
    defaultExpanded?: boolean;
    hasValue?: boolean;
    /** 折叠态右侧摘要（如“已填 1 项”或“选填”） */
    collapsedHint?: string;
    children: React.ReactNode;
    className?: string;
  }
  ```

### 3.5 `StickyActionBar.tsx`（固定底栏，严格 ≤ 2 按钮）
- **Props API**：
  ```ts
  export interface StickyAction {
    label: string;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
    destructive?: boolean;
  }

  export interface StickyActionBarProps {
    /** 主操作（必选，位于右侧或全宽） */
    primary: StickyAction;
    /** 次操作（可选，位于左侧，按约 1:2 比例排布，默认使用 tonal 变体） */
    secondary?: StickyAction;
    /** 可选顶部轻量提示条（如离线不可提交、合计摘要） */
    hint?: React.ReactNode;
    className?: string;
  }
  ```
- **约束**：类型层面只提供 `primary` 和 `secondary` 两个槽位，从 API 结构上根绝底栏堆砌 3 个大按钮；自动处理底部 `insets.bottom` 安全区。

### 3.6 `FloatingActionButton.tsx`（列表页右下角悬浮新建胶囊）
- **Props API**：
  ```ts
  export interface FloatingActionButtonProps {
    label: string;
    icon?: LucideIcon; // 默认 Plus
    onPress: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
  }
  ```
- **视觉实现**：绝对定位 `right-4 bottom-5`（叠加 `insets.bottom`），`min-h-[52px] rounded-full bg-brand px-5 shadow-md active:bg-brand-pressed`，白字 + 图标，单手拇指直接可触达。

### 3.7 `FilterBar.tsx`（单行横向筛选胶囊 + 高级筛选抽屉入口）
- **Props API**：
  ```ts
  export interface FilterChipOption<T extends string = string> {
    value: T;
    label: string;
    count?: number;
  }

  export interface FilterBarProps<T extends string = string> {
    options: readonly FilterChipOption<T>[];
    value: T;
    onChange: (value: T) => void;
    /** 可选：右侧高级筛选抽屉按钮，传了即展示 */
    onOpenFilterSheet?: () => void;
    activeFilterCount?: number;
    className?: string;
  }
  ```
- **视觉实现**：单行 `ScrollView horizontal showsHorizontalScrollIndicator={false}`，选中态 `bg-brand text-brand-foreground`（无硬边框），未选中态 `bg-surface text-foreground-secondary dark:border dark:border-border/60`；右侧固定「筛选」图标按钮（有已选条件时显示品牌圆点/数字角标）。

### 3.8 `StatusBadge.tsx`（降噪默认 `soft` 态）
- **改造目标**：
  - 增加 `variant?: 'soft' | 'outline'`，**默认 `'soft'`**（去掉 `border` 描边，仅用 `subtle` 底色 + `foreground` 文字）。
  - 保留 `outline` 供个别高强调警告使用，保证向后兼容。

### 3.9 `RecordRow.tsx` 与 `StepDots.tsx`（业务列表标准行 + 紧凑步骤点条）
- **`RecordRow`**：
  ```ts
  export interface RecordRowProps {
    /** 主标题（车牌号 / 收款方 / 业务对象） */
    title: string;
    /** 右上角强视觉主值（金额 / 净重，自动 tabular-nums） */
    primaryValue?: string;
    primaryValueTone?: 'default' | 'brand' | 'danger' | 'success';
    /** 最多 1 个主状态柔和徽章 */
    badge?: { label: string; tone?: StatusBadgeProps['tone'] };
    /** 仅异常时补充的警示徽章（如欠票 / 超额 / 拒收） */
    alertBadge?: { label: string; tone?: 'danger' | 'warning' };
    /** 第二行紧凑元信息（单号 · 类型 · 事由/时间） */
    subtitle?: string;
    /** 可选第三行：低调进度文本或 StepDots 步骤点条 */
    footer?: React.ReactNode;
    onPress?: () => void;
    showChevron?: boolean;
  }
  ```
- **`StepDots`**：无边框紧凑点状步骤条，供原粮 4 环节等固定节点使用：
  ```ts
  export interface StepDotItem {
    label: string;
    state: 'done' | 'pending' | 'danger';
  }
  export interface StepDotsProps {
    items: readonly StepDotItem[];
    className?: string;
  }
  ```
  视觉渲染为单行轻量圆点 + 短标签（`● 已检验 · ● 已卸粮 · ○ 待磅单 · ○ 待开证`），无外框、不拥挤。

### 3.10 `KeyValueGroup.tsx` 与 `Timeline.tsx`（详情页通用积木）
- **`KeyValueGroup`**：统一取代各页面私有 `InfoRow`。
  ```ts
  export interface KeyValueItem {
    key?: string;
    label: string;
    value?: string | React.ReactNode;
    tabular?: boolean;
    tone?: 'default' | 'secondary' | 'brand' | 'danger' | 'success';
    onPress?: () => void;
    /** 隐藏空值行，默认 false（显示 '—'） */
    hideIfEmpty?: boolean;
  }
  export interface KeyValueGroupProps {
    items: readonly KeyValueItem[];
    divided?: boolean;
  }
  ```
- **`Timeline`**：统一审批轨迹与原粮流转事件轴。
  ```ts
  export interface TimelineEntry {
    id: string | number;
    title: string;
    statusLabel?: string;
    statusTone?: StatusBadgeProps['tone'];
    actor?: string;
    time?: string;
    note?: string;
    state: 'done' | 'current' | 'pending' | 'danger';
  }
  export interface TimelineProps {
    entries: readonly TimelineEntry[];
  }
  ```

### 3.11 表单选择器视觉统一与公共表单 Hook
- **`SearchableSelect.tsx`、`Cascader.tsx`、`DateField.tsx`**：统一触发框样式为 `filled` 浅灰填充槽（`min-h-[48px] rounded-xl border border-transparent bg-surface-secondary px-3.5`，报错时 `border-danger bg-surface`），与 `Input` 100% 像素级对齐。
- **`SearchBar.tsx`**：在暖灰背景上采用无外边框纯白胶囊/圆角槽（`rounded-xl bg-surface dark:border dark:border-border/60`），在纯白卡片/抽屉内部支持 `appearance="filled"`（`bg-surface-secondary`）。
- **新增公共表单 Hook（`app/src/hooks/useUnsavedChangesGuard.ts` 与 `app/src/hooks/useFormErrorScroll.ts`）**：
  - `useUnsavedChangesGuard({ dirty, onConfirmLeave })`：统一接管左上角返回与 Android `BackHandler` 物理返回键，脏数据时拉起 `ConfirmDialog` 状态（返回 `{ confirmLeave, dialogProps }` 供页面直接挂 `<ConfirmDialog {...dialogProps} />`）。
  - `useFormErrorScroll()`：记录各字段 `onLayout` 的 `y` 坐标，提交校验失败时自动 `scrollTo` 首个错误字段上方并留出安全偏移。

---

## 4. 三大样板页改造规格（验收标杆）

### 4.1 列表样板：[原粮入厂流转](file:///home/wangjian/project/golang/company/fenchichun/app/app/grain-intake/flow.tsx)
- **顶栏与筛选**：改用 `ScreenScaffold` 的 `header={<PageHeader variant="sticky" title="原粮入厂流转" onBack={...} />}`，移除右上角实心「新建登记」按钮；`stickySubHeader` 放 `SearchBar` + 单行横向 `FilterBar`（替换原 8 胶囊多行折行）。
- **列表容器与行**：由 `ScrollView + .map()` 切换为 `FlatList` + `useInfiniteQuery` 触底加载更多 + 下拉刷新；行内改用 `RecordRow` + `StepDots`（1 个主阶段 `soft` 徽章 + 4 点步骤条，彻底去除每行 5 个带框标签）。
- **主新建入口**：有 `grain-intake:trip-edit` 权限时，通过 `floatingAction={<FloatingActionButton label="新建登记" onPress={...} />}` 挂在右下角拇指热区。
- **清理冗余文案**：去掉列表区多余说明性文字，仅保留状态与必要数量。

### 4.2 表单样板：[发起付款申请表单](file:///home/wangjian/project/golang/company/fenchichun/app/app/finance/requests.tsx) + [登记流转单](file:///home/wangjian/project/golang/company/fenchichun/app/app/grain-intake/register.tsx) 选择器收口
- **付款申请表单**：
  - 拆分为独立清晰分组卡（`FormSection`）：
    1. 「付款对象与合同」（付款主体、费用类型、收款方与关联合同、收款银行账户 + 合同额度提示条）
    2. 「金额与事由」（`Input inputSize="hero" prefix="¥" tabular` 大号金额输入 + 付款事由）
    3. 「补充信息」（超额说明等低频选填项，支持折叠且超额/已有值自动展开）
  - 底部 `StickyActionBar` 放「存草稿」（次）+「提交审批」（主）；「保存到本机」收口至顶栏右上角 `OverflowMenu`（`···`）。
  - 接入失焦校验 + `useFormErrorScroll` 定位首个错误字段 + `useUnsavedChangesGuard` 防误退。
  - 同步升级同页的付款申请列表视图：改用 `FlatList` 触底加载（移除「上一页 / 下一页」按钮）、单行 `FilterBar` 与 `RecordRow`（1 主状态 `soft` 徽章 + 欠票警示徽章，替代 3 边框胶囊）。
- **登记/更正流转单（`register.tsx`）**：
  - 删除页面内手写的 `Pressable` + `BottomSheetModal` 厂区/粮种/供应商选择器，统一替换为 `FormField` + `SearchableSelect`。
  - 按「车辆与粮种（必填）」+「补充信息（供应商/司机/电话/合同号/备注，默认折叠、编辑有值自动展开）」拆为 2 张 `FormSection`，提交按钮移入 `StickyActionBar`，接入 `useUnsavedChangesGuard`。

### 4.3 详情样板：[付款申请详情](file:///home/wangjian/project/golang/company/fenchichun/app/app/finance/requests/[id].tsx)
- **首屏摘要头**：用 `DetailHero` 展示单号/费用类型、收款方名称、大号 `¥` 金额、主进度状态、`metrics` 4 栏（已实付 / 待付款 / 已回票 / 当前欠票）及超额警示条；下方纯白 `SectionCard` 以 `-mt-3` 上叠。
- **明细与轨迹**：删除私有 `InfoRow`，用 `SectionCard` + `KeyValueGroup` 展示基础信息、收款账户与合同信息；审批轨迹改用 `Timeline`；实付流水与发票核销明细放入无边框 `SectionCard`。
- **操作分层**：
  - 有待我审批任务时，底部 `StickyActionBar` 放「驳回」（次）+「同意付款」（主），审批意见通过轻量化弹窗/底部抽屉或紧贴操作卡承载；
  - 其余低频/条件动作（撤回、出纳退回、催票、编辑重提）统一收口至 `DetailHero` 右上角 `OverflowMenu`（`···`）。

---

## 5. 全量存量二级页迁移清点（按域分波）

| 波次 | 业务域 | 涵盖路由/页面 | 主要套用积木 |
|---|---|---|---|
| **Wave 1** | 基础组件与测试 | `src/components/ui/*`、`src/components/shared/*`、`src/hooks/*` | 全套 Layer 2/3 原语、积木与公共表单 Hook |
| **Wave 2** | 3 个样板页（验收闸门） | `grain-intake/flow.tsx`、`finance/requests.tsx`、`grain-intake/register.tsx`、`finance/requests/[id].tsx` | 验证列表、表单、详情全链路并真机走查 |
| **Wave 3A** | 业财一体化其余页面 | `finance/approvals.tsx`、`finance/cashier.tsx`、`finance/dashboard.tsx`、`finance/accounts/index.tsx`、`finance/accounts/[id].tsx`、`finance/contracts/[id].tsx`、`finance/unbilled.tsx`、`finance/invoice-scan.tsx` | 固定 `TopBar`、`FilterBar`、`RecordRow`、`DetailHero`、`KeyValueGroup`、`StickyActionBar` |
| **Wave 3B** | 原粮入厂其余页面 | `grain-intake/trips/[id].tsx`、`grain-intake/lab.tsx`、`grain-intake/exit-check.tsx`、`queue.tsx` | `DetailHero`、`FormSection`、`Timeline`、`KeyValueGroup`、`StickyActionBar` |
| **Wave 3C** | 过磅、酒糟员工侧与统计 | `weighbridge/records.tsx`、`finance/grain-settlement*.tsx`、`finance/distiller-grains.tsx`、`business/koji-stats.tsx`、`business/wood-chips.tsx`、`business/other-materials.tsx` | 统一无框 `SectionCard`、`FilterBar`、`RecordRow`、`DetailHero` |
| **Wave 3D** | 账号设置与通用页 | `account/{profile,change-password,appearance,drafts,about,diagnostics}.tsx`、`messages.tsx`、`favorites.tsx` | 固定 `TopBar`、`SectionCard`、`FormSection`、`StickyActionBar` |
| **Wave 4** | 客户侧回归与收尾 | `(customer)/*`、`customer-bills.tsx`、`customer-payment-detail.tsx` + 全量检查 | 验证底层组件升级在客户侧深浅色/字体缩放下零破坏 |

---

## 6. 测试 Seam 与验收标准

### 6.1 单元测试 Seam（Vitest，无须重量级 RN 渲染）
将以下纯逻辑抽为独立函数并在 `app/tests/` 编写单元测试：
1. **状态降噪映射**（如付款申请主进度 + 异常警示推导、原粮 4 环节 `StepDotItem[]` 推导）。
2. **表单选填折叠逻辑**（超过阈值且无值默认折叠，已有值或有报错自动展开）与**首个错误字段定位排序**。
3. **未保存返回拦截状态机**（`dirty === false` 直接放行、`dirty === true` 拦截并弹确认框、确认后放行）。
4. **`cn()` 与 Token/样式变体覆盖**（`Card`、`Button tonal`、`Input filled/hero`、`StatusBadge soft`）。

### 6.2 必过校验命令与真机走查
- 每个 Ticket 完成后执行根目录 `task app:check`（包含 `eslint .` + `tsc --noEmit` + `vitest run`）。
- Wave 2 样板页完成与 Wave 4 收尾时，按 [UI_REVIEW_CHECKLIST.md](../../fenchichun-app-architecture/fenchichun-design-system/ai/UI_REVIEW_CHECKLIST.md) 检查：Light / Dark 双主题、1.3x 字体缩放、软键盘弹起、Android 物理返回键、离线态与错误重试态。
