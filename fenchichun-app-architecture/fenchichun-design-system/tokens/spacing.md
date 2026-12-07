# Spacing, Radius, Border, Elevation & Layout Tokens

## 1. Spacing（4dp/pt 基础网格）

NativeWind 中直接复用 Tailwind 原生 4px 间距刻度（`p-4`、`gap-3`、`px-6`），**不额外定义冗余的 `p-space-4` 前缀**，但只允许使用下表白名单档位：

| 语义档位 | 数值 (dp/pt) | NativeWind 类名 | 典型用途 |
|---|---:|---|---|
| space-1 | 4 | `1`（如 `gap-1`） | 紧凑图标与文字间距 |
| space-2 | 8 | `2`（如 `gap-2`） | 相关元素内部间距 |
| space-3 | 12 | `3`（如 `p-3`） | 列表项内边距、表单项间距 |
| space-4 | 16 | `4`（如 `px-4`） | Compact 页面边距、标准区块内边距 |
| space-5 | 20 | `5`（如 `gap-5`） | 次级分组间距 |
| space-6 | 24 | `6`（如 `px-6`） | Medium 页面边距、大分组间距 |
| space-8 | 32 | `8`（如 `px-8`） | Expanded 页面边距、页面级区块分隔 |
| space-10 | 40 | `10` | 顶部/底部大留白 |
| space-12 | 48 | `12` | 最小 Android 触控高度基准 |

禁止随意使用 `13`、`17`、`23` 等非标准像素值。组件内部图标对齐允许少量微调（如 `2px`），但不得扩散为页面布局规则。

## 2. Radius

| Token | 数值 | NativeWind 类名 | 用途 |
|---|---:|---|---|
| radius-sm | 4 | `rounded` | 小型控件、Checkbox、紧凑标签 |
| radius-md | 8 | `rounded-lg` | 按钮、输入框、列表选中高亮 |
| radius-lg | 12 | `rounded-xl` | Card、内容分组容器 |
| radius-xl | 16 | `rounded-2xl` | Dialog、Bottom Sheet 等大型浮层 |
| radius-full | 9999 | `rounded-full` | 圆形头像、状态圆点、胶囊（克制使用） |

禁止所有元素统一使用大圆角。

## 3. Border Width

- `border-hairline`（`StyleSheet.hairlineWidth` 或 `border` 1dp）：列表分割线、默认容器边框。
- `border-2`（2dp）：输入框聚焦态、重要选中态。

## 4. Elevation（跨平台阴影基线）

优先使用背景表面色差（`background` / `surface` / `surface-secondary`）和 `border` 表达层次，克制使用阴影。Android 与 iOS 阴影渲染差异大，必须真机核验：

| Level | Android `elevation` | iOS Shadow（示意） | 适用场景 |
|---|---:|---|---|
| Level 0 | `0` | 无 | 默认页面内容、列表 |
| Level 1 | `2` | `offset(0,1) radius:2 opacity:0.08` | 轻微浮起的交互区、固定底部操作条 |
| Level 2 | `6` | `offset(0,4) radius:8 opacity:0.12` | 菜单、Dropdown、Popover |
| Level 3 | `12` | `offset(0,8) radius:16 opacity:0.16` | Dialog、Bottom Sheet、紧急阻断浮层 |

Dark 主题下优先通过 `surface-elevated` 提亮和 `border` 区分层级，而非加重阴影。

## 5. Z-Index 层级

| 层级 | 值 | 用途 |
|---|---:|---|
| Base | `0` | 普通页面内容 |
| Sticky | `10` | 吸顶分组头、固定底部操作区 |
| Navigation | `20` | 顶部 Header、底部 Tab、侧边导航 |
| Banner | `30` | 离线横幅、全局同步状态条 |
| Overlay / Sheet | `40` | Bottom Sheet、下拉菜单、遮罩 |
| Dialog | `50` | 确认弹窗、阻断性提示 |
| Toast | `60` | 顶部/底部短暂轻提示 |

## 6. 内容最大宽度（Expanded / 宽屏限制）

防止平板和宽屏窗口下内容过度横向拉伸：

| 场景 | 最大宽度 (dp/pt) | NativeWind 类名 |
|---|---:|---|
| 表单页 / 确认流 | 640 | `max-w-form`（640px） |
| 常规列表 / 详情正文 | 960 | `max-w-content`（960px） |
| 工作台 / 多栏主从容器 | 1200 | `max-w-workspace`（1200px） |
