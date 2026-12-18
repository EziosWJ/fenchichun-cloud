# Component Guidelines

## 1. 组件层级

1. **Primitive**：React Native Reusables 基础组件（`components/ui`）。
2. **Shared**：项目通用 UI 组件（`components/shared`、`components/feedback`、`components/navigation`）。
3. **Business**：业务领域组件（`components/business` 或 `features/*/components`）。
4. **Page**：页面组合与路由（`app/`）。

## 2. 公共组件要求

- TypeScript Props 明确且提供合理默认值。
- `variant` / `size` 有限且语义明确，禁止通过透传任意颜色、字号、圆角 Props 绕过 Design Tokens。
- 支持 Light / Dark 主题、响应式与可访问性属性。
- 不直接依赖业务 API，不包含业务流程决策。

## 3. Variant 与尺寸约定

- **Button Variant**：`primary`、`tonal`（浅灰无框次操作）、`secondary`、`outline`、`ghost`、`destructive`。
- **Input 质感与能力**：默认采用 `filled` 浅灰填充槽（`bg-surface-secondary` + 透明默认边框，聚焦显现 `border-brand`、报错显现 `border-danger`）；支持 `prefix`/`suffix` 单位槽、一键清空与大号等宽金额/重量变体（`size="hero"`）。
- **StatusBadge Variant**：默认 `soft`（无边框柔和色块），按需提供 `outline`。
- **通用尺寸**：`sm`、`md`、`lg`（其中触控高度须满足无障碍最低触控区域要求，小尺寸按钮需通过 `hitSlop` 补足可点击区域）。

## 4. Card 与分组容器使用规则

- 分组容器（`SectionCard` / `FormSection`）在浅色模式下采用无外边框纯白 `rounded-2xl` 浮于暖灰画布上，深色模式保留极细低对比描边（`border-border/60`）。
- 禁止为每个列表项单独套 Card，优先将同类记录放进同一分组容器并用细分割线分隔；禁止在 Card 内多层嵌套 Card 或堆叠重复边框。

## 5. 组件视觉状态

涉及交互的组件统一从以下集合声明适用状态：`Default`、`Pressed`、`Focused`、`Disabled`、`Loading`、`Error`、`Selected`。
- `Loading` 状态必须禁用重复点击触发。
- 异步提交后的 `Success` 等结果提示使用 Feedback 模式（Toast / Inline Alert / Dialog），不混入基础组件视觉状态。
