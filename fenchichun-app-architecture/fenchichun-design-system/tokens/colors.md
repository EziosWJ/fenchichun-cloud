# Color Tokens

## 1. 目标与分层

颜色必须表达语义，而不是由页面作者临时挑选。业务页面只消费语义 Token，不直接消费原始色值。

1. **Primitive Palette**：基础色板，仅在主题定义文件（`global.css` / `themes/`）中使用。
2. **Semantic Tokens**：表达 UI 实际用途的语义变量，供所有组件与页面使用。
3. **Component Tokens**：仅当某组件确有独立语义时定义，并映射到 Semantic Tokens。

## 2. 核心规则

- **MUST**：业务页面禁止硬编码十六进制或 RGB 颜色。
- **MUST**：Light / Dark 下同一语义 Token 保持一致的层级和含义。
- **MUST**：状态不能只靠颜色表达，必须配合文本、图标或形状。
- **SHOULD**：控制强调色面积，避免大面积高饱和背景；品牌主色仅用于主操作与必要强调。
- **MAY**：当前默认采用“深蓝 `#1B4965` + 暖灰 `#F6F5F2`”（Dark 模式 `#1E5678` + `#141413`）作为商务沉稳定位基线；如需调整最终 HEX，须通过 WCAG 对比度验证（普通文字 >= 4.5:1，大号文字/交互边界 >= 3:1）后更新。

## 3. 完整语义 Token 清单（含配对色与交互态）

### 3.1 基础表面、文字与边框

| Token | NativeWind 类名示例 | 用途 |
|---|---|---|
| `background` | `bg-background` | 页面主底色 |
| `surface` | `bg-surface` | 默认内容表面 |
| `surface-secondary` | `bg-surface-secondary` | 次级分组/输入底色 |
| `surface-elevated` | `bg-surface-elevated` | 弹窗、Sheet、菜单等浮层表面 |
| `paper` | `bg-paper` | 纸质单据、打印预览的固定白纸表面（Light/Dark 均不反转） |
| `paper-foreground` | `text-paper-foreground` | 纸质单据上的固定深色文字 |
| `paper-border` | `border-paper-border` | 纸质单据表格与签字栏边框 |
| `foreground` | `text-foreground` | 主要文字 |
| `foreground-secondary` | `text-foreground-secondary` | 次要文字 |
| `foreground-tertiary` | `text-foreground-tertiary` | 辅助文字、占位符 |
| `border` | `border-border` | 默认低强调分割线与边框 |
| `border-strong` | `border-border-strong` | 强调边框、输入框聚焦外框 |

### 3.2 品牌色与交互态

| Token | NativeWind 类名示例 | 用途 |
|---|---|---|
| `brand` | `bg-brand` | 品牌主色、实心主按钮底色 |
| `brand-pressed` | `active:bg-brand-pressed` | 品牌主按钮按压态 |
| `brand-subtle` | `bg-brand-subtle` | 选中项浅底色、高亮提示底色 |
| `brand-foreground` | `text-brand-foreground` | `brand` 实心底色上的文字与图标（始终保持高对比度白字） |
| `brand-text` | `text-brand-text` | 表面/浅底上的品牌文字、图标、链接与激活导航项（Dark 模式下使用亮品牌色以保证可读性） |

### 3.3 状态语义配对（Badge / Alert / Banner / 危险按钮统一消费）

每个状态语义提供**主色（base）**、**浅底色（subtle）**、**浅底/表面上的前景色（foreground）**与**边框色（border）**，禁止业务页自行拼接任意透明度（如 `bg-danger/15`）。其中实心危险按钮底色使用 `danger` 配纯白前景（`brand-foreground` / `destructive-foreground`），暗底或浅底上的危险文本与轮廓按钮文字使用 `danger-foreground`。

| 状态族 | Tokens | 典型用途 |
|---|---|---|
| **Success** | `success`, `success-subtle`, `success-foreground`, `success-border` | 已完成、服务端确认成功 |
| **Warning** | `warning`, `warning-subtle`, `warning-foreground`, `warning-border` | 待复核、待同步、弱网警告 |
| **Danger** | `danger`, `danger-pressed`, `danger-subtle`, `danger-foreground`, `danger-border` | 校验失败、同步失败、危险/删除操作 |
| **Info** | `info`, `info-subtle`, `info-foreground`, `info-border` | 系统提示、操作引导 |
| **Offline** | `offline`, `offline-subtle`, `offline-foreground`, `offline-border` | 离线横幅、本地草稿标识 |
| **Disabled** | `disabled`, `disabled-foreground`, `disabled-border` | 不可操作控件底色、文字与边框 |

## 4. React Native Reusables（shadcn/ui）命名桥接约定

React Native Reusables 默认使用 shadcn/ui 变量名（`primary`、`card`、`muted`、`destructive`、`popover`）。为避免两套命名在业务代码中混用，采取以下桥接规则：

1. **业务代码与 Shared/Business 组件**：只允许使用本规范的 Fluent 语义名（`brand`、`surface`、`foreground-secondary`、`danger` 等）。
2. **主题 CSS 层只读别名**：在 `global.css` 中将 shadcn 变量以只读别名指向本规范变量（例如 `--primary: var(--brand)`、`--card: var(--surface)`、`--muted: var(--surface-secondary)`、`--destructive: var(--danger)`、`--popover: var(--surface-elevated)`），确保引入 RN Reusables 原始组件时开箱即用且视觉统一。
3. 具体配置草案见 [`templates/global.css`](../templates/global.css) 与 [`templates/tailwind.config.js`](../templates/tailwind.config.js)。

## 移动端 V1 品牌语义

原生 SVG、图标与顶部组件使用 useThemeColors() 的成对令牌。两种主题的 navy 为 #0B192D，onNavy 为 #FFFFFF，onNavySecondary 为 #C6D5E3，champagne 为 #F3D28D。金色仅用于深底主操作和线描细节，金底文字使用 navy。正文沿用现有主题。

| 图标语义 | 浅色 | 深色 |
|---|---|---|
| moduleFinance | #326AC8 | #91BEFF |
| moduleSite | #138270 | #6FD6BF |
| moduleSettlement | #B16A18 | #FFBE74 |
| moduleStats | #7656C2 | #C3ABFF |

同一应用在常用、最近、分组和编辑页复用 ModuleIcon。状态另配文字，图标颜色不承担状态区分。
