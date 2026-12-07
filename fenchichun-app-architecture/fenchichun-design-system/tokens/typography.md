# Typography Tokens

## 1. 字体原则

- 优先使用 Android / iOS 系统默认字体（中文不依赖未经确认的第三方字体）。
- 支持系统字体缩放，文本容器允许自然换行，禁止以固定高度裁切业务内容。
- 同层级文字必须复用同一 Token，禁止为了“塞进一行”而随意缩小字号。

## 2. 字号基线

| Token | NativeWind 类名 | Font Size | Line Height | 默认字重 | 用途 |
|---|---|---:|---:|---|---|
| `caption` | `text-caption` | 12 | 16 | Regular (400) | 辅助信息、时间戳、字段说明 |
| `body-sm` | `text-body-sm` | 14 | 20 | Regular (400) | 次要内容、列表副标题、表格字段 |
| `body` | `text-body` | 16 | 24 | Regular (400) | 正文、输入框文本 |
| `body-strong` | `text-body-strong` | 16 | 24 | Medium (500) | 强调正文、列表主标题、表单标签 |
| `title-sm` | `text-title-sm` | 20 | 28 | Semibold (600) | 页面分组标题、Dialog 标题 |
| `title` | `text-title` | 24 | 32 | Semibold (600) | 页面主标题 |
| `title-lg` | `text-title-lg` | 28 | 36 | Semibold (600) | 重要页面标题、工作台欢迎头 |
| `display` | `text-display` | 32 | 40 | Bold (700) | 关键核心数值（如净重/毛重主展示） |

## 3. 字体缩放分级（`maxFontSizeMultiplier`）

为兼顾无障碍与极端系统字号（1.5x–2.0x）下不破坏导航骨架，统一约定缩放上限：

- **导航栏标签、Badge、紧凑操作按钮**：`maxFontSizeMultiplier={1.3}`（避免底部 Tab 或状态标签换行错位）。
- **页面标题、表单标签、正文、列表内容**：`maxFontSizeMultiplier={1.8}` 或 `2.0`，且容器必须允许换行或纵向撑开。
- 禁止全局设置 `allowFontScaling={false}`。

## 4. 业务数字与截断规则

- **等宽数字（`tabular-nums`）**：过磅毛重、皮重、净重、水分/杂质百分比、扣重、单价与金额必须启用 `fontVariant: ['tabular-nums']`（NativeWind `tabular-nums`），确保列表与明细纵向对齐、数值刷新时不抖动。
- **车牌号与单据编号**：优先使用清晰可辨的字距与等宽数字，避免 `0/O`、`1/I` 视觉混淆。
- **截断策略**：截断必须是有意设计；单号、车牌、重量、状态等关键业务值不得因 `numberOfLines={1}` 截断到无法识别。
