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

- **Button Variant**：`primary`、`secondary`、`outline`、`ghost`、`destructive`。
- **通用尺寸**：`sm`、`md`、`lg`（其中触控高度须满足无障碍最低触控区域要求，小尺寸按钮需通过 `hitSlop` 补足可点击区域）。

## 4. Card 使用规则

Card 不是列表或导航入口的默认容器。优先使用排版、分组、间距和分割线建立层次。禁止在 Card 内多层嵌套 Card，禁止仅为视觉装饰使用 Card。

## 5. 组件视觉状态

涉及交互的组件统一从以下集合声明适用状态：`Default`、`Pressed`、`Focused`、`Disabled`、`Loading`、`Error`、`Selected`。
- `Loading` 状态必须禁用重复点击触发。
- 异步提交后的 `Success` 等结果提示使用 Feedback 模式（Toast / Inline Alert / Dialog），不混入基础组件视觉状态。
