# 汾池春移动端设计系统规范
**Design System Specification**

- 文档编号：DS-001
- 版本：1.1
- 状态：基线规范
- 日期：2026-12-05
- 设计语言：Microsoft Fluent 2
- 信息密度：Balanced
- 适配策略：Adaptive
- UI 技术：React Native Reusables + NativeWind

> **SSOT 说明**：本文档定义总体设计目标、视觉语言与治理原则。具体的 Token 清单、断点数值、组件明细和页面交互模式分别由 `tokens/`、`layout/`、`components/`、`patterns/`、`accessibility/` 维护，修改明细时仅更新对应子文档。

## 1. 设计目标

本设计系统用于统一汾池春原粮入厂管理客户端的视觉语言、交互行为、页面布局及组件实现。它同时作为多人协作、AI Agent 和 Vibe Coding 的统一设计依据。

### 1.1 核心目标

1. 建立稳定、统一、专业的企业级移动端视觉语言。
2. 减少不同开发人员和 AI Agent 产生的视觉差异。
3. 保证 Android、iOS、平板和折叠屏的一致性与适配能力。
4. 让业务页面通过组合标准组件完成，而不是重复设计。
5. 保证页面在原粮入厂（地磅、扦样、化验、入库等）真实作业场景下的可读性与操作效率。

### 1.2 设计原则

- **Clarity — 清晰：** 用户应迅速理解页面用途、当前状态和可执行操作。
- **Consistency — 一致：** 相同业务含义必须使用相同的视觉表达、组件和交互方式。
- **Focus — 聚焦：** 减少无意义的装饰、容器、边框和视觉干扰。
- **Efficiency — 效率：** 优化业务操作路径，避免不必要的点击和页面跳转。
- **Adaptive — 自适应：** 根据实际可用窗口空间调整布局，不简单放大手机页面。
- **Accessibility — 可访问：** 保证字体缩放、户外可读性、对比度、触控区域和辅助技术支持。

## 2. 设计语言

### 2.1 主要设计依据

采用 Microsoft Fluent 2 作为主要视觉设计依据，借鉴其 Design Tokens、Typography、Color System、Layout and Spacing、Component States、Interaction Patterns 和 Accessibility。

不要求直接复刻 Microsoft 产品界面，也不引入 Fluent UI React 组件库作为本项目的基础组件库。本项目使用 React Native Reusables 实现基础组件，并通过本规范的 Token 映射形成统一的产品设计语言。

### 2.2 视觉风格

总体风格：现代企业级、简洁、专业、克制，以内容和业务操作为中心，通过留白建立层次，减少不必要的卡片化设计。

卡片不是页面布局的默认单位。优先使用排版、间距、分组、分割线和对齐建立信息层次。只有内容确实需要形成独立视觉区域时才使用 Card。

避免：
- 每个列表项都使用独立卡片。
- 大量重复圆角容器、边框、阴影和胶囊标签。
- 仅为“看起来丰富”而添加渐变、装饰图形或动画。
- 用颜色代替清晰的文字和状态语义。
- 所有页面采用完全相同的模板结构而不考虑业务差异。

## 3. Design Tokens 总览

所有视觉样式必须通过统一 Design Tokens 管理。禁止业务页面直接定义任意颜色、字号、间距和圆角。明细定义见各子文档：

- **Color System & Pairing**：见 [`tokens/colors.md`](tokens/colors.md)（基础语义、状态色 `base/subtle/foreground/border` 配对、RN Reusables 别名桥接与 NativeWind 类名规则）。
- **Theme Contract**：见 [`tokens/themes.md`](tokens/themes.md)（Light / Dark 切换、系统栏与 Edge-to-Edge）。
- **Typography**：见 [`tokens/typography.md`](tokens/typography.md)（系统字体优先、字号/行高/字重层级、`maxFontSizeMultiplier` 分级、`tabular-nums` 等宽数字）。
- **Spacing, Radius, Border, Elevation & Max-Width**：见 [`tokens/spacing.md`](tokens/spacing.md)（4dp/pt 网格、圆角、边框、跨平台阴影与宽屏最大宽度）。
- **Motion**：见 [`tokens/motion.md`](tokens/motion.md)（动效时长、缓动与 `Reduce Motion` 降级）。
- **Iconography**：统一采用 `lucide-react-native`；默认尺寸 20，次级操作 16，重要导航 24；同一页面统一线条风格，重要操作图标必须配有可访问名称，禁止混用多套风格不一致的图标库。

## 4. Responsive Layout & Navigation 总览

布局依据应用当前可用窗口宽度（逻辑 dp/pt），而非设备型号或物理像素，同时兼顾横竖屏、分屏、折叠展开、安全区域和系统字体缩放。

- **断点、边距与适配行为**：见 [`layout/responsive-layout.md`](layout/responsive-layout.md)（Compact `<600` / Medium `600–839` / Expanded `>=840`）。
- **导航自适应**：见 [`layout/navigation.md`](layout/navigation.md)（底部 Tab / Navigation Rail / 侧边导航及路由一致性）。
- **标准页面区域**：见 [`layout/page-structure.md`](layout/page-structure.md)。

## 5. Component & Pattern 总览

### 5.1 组件体系与交互状态

- **组件分层与 API 规则**：见 [`components/component-guidelines.md`](components/component-guidelines.md)。
- **组件目标清单**：见 [`components/component-inventory.md`](components/component-inventory.md)。
- **统一组件视觉状态**：涉及交互的组件统一采用 `Default`、`Pressed`、`Focused`、`Disabled`、`Loading`、`Error`、`Selected`（按组件适用范围声明）。异步提交的 `Success` 等结果态属于 Feedback 反馈模式，不混作组件基础视觉状态。
- **状态语义分离**：开发状态与业务状态必须分离。生产环境不得用“待接入”标签暴露未实现模块；权限不可用、功能未开放、业务待处理不得共用同一标签。

### 5.2 核心页面与交互模式

- **工作台**：展示当前岗位、当前待办、关键业务入口、最近操作和必要的系统状态；禁止无差别平铺所有入口。
- **应用中心**：按业务领域组织功能入口，优先采用紧凑列表或分组布局，禁止将所有入口做成统一大型白色圆角卡片。
- **列表与详情**：见 [`patterns/lists.md`](patterns/lists.md)。
- **表单**：见 [`patterns/forms.md`](patterns/forms.md)。
- **反馈机制**：见 [`patterns/feedback.md`](patterns/feedback.md)（Toast / Inline Alert / Banner / Dialog / Loading / Skeleton / Empty / Error）。
- **Camera / Plate / OCR**：见 [`patterns/camera-ocr.md`](patterns/camera-ocr.md)。

## 6. Accessibility 总览

最低对比度、触控目标、字体缩放、屏幕阅读器与原粮入厂户外作业可读性标准统一维护在 [`accessibility/accessibility.md`](accessibility/accessibility.md)。

## 7. Design Governance

所有新增组件、页面模式和 Token 必须遵循本规范。修改设计规范时必须按以下流程执行：

1. 提交变更原因。
2. 说明影响范围与兼容/迁移方式。
3. 检查已有页面与公共组件。
4. 更新对应 SSOT 子文档与 `CHANGELOG.md`。
5. 更新组件实现与 `templates/` 配置。
6. 更新验收标准。

不允许只在某个页面临时修改公共设计规则。重大设计变化应记录 ADR。

## 8. 验收标准

页面必须通过 [`ai/UI_REVIEW_CHECKLIST.md`](ai/UI_REVIEW_CHECKLIST.md) 中的全部 **P0 阻断项** 及适用的 **P1 视觉抽检项**，才可标记为 Design QA Approved。
