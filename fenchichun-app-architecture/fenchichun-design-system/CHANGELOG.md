# Changelog

## 2026-12-12 简化物料统计

酒糟、木片、酒曲和粮食统计取消筛选区下方的重复汇总，保留每日小计。时段标签去掉方向，详细查询分配更多宽度，窄屏应单行显示。接口不变，无需迁移。

## 2026-12-12 过磅单全屏预览

为适配横向票据，物料统计和过磅详情共用的预览默认全屏，窄屏竖向窗口顺时针旋转 90°。轻点关闭，长单可滚动。沿用原接口，无需迁移。验收覆盖手机横竖屏、平板和桌面端，以及失败重试和返回关闭。

## v1.2.0 (2026-12-05)

### 确立「深蓝 + 暖灰」商务沉稳定位基线
- **原因**：原 Fluent 默认蓝（`#0F6CBD`）与冷灰底（`#F8FAFC`）偏通用工程模板，缺少面向酒业内部交付的专属沉稳质感。
- **变更内容**：
  - Light 模式采用暖灰底色（`--background: #F6F5F2`、`--surface-secondary: #EFECE6`、`--border: #E5E2DC`）配合沉稳商务深蓝（`--brand: #1B4965`、`--brand-pressed: #14384E`、`--brand-subtle: #E8F0F5`、`--brand-text: #1B4965`）。
  - Dark 模式采用深暖炭灰（`--background: #141413`、`--surface: #1E1E1C`、`--surface-secondary: #2A2926`、`--border: #3B3A36`）配合沉稳深蓝（`--brand: #1E5678`、`--brand-pressed: #174460`、`--brand-subtle: #182A38`、`--brand-text: #6CB4E4`）。
  - `info` 语义家族同步对齐深蓝/暖灰基线。

## v1.1.1 (2026-12-05)

### Dark 模式实心按钮与危险语义配色修订（对齐 Fluent 2 Dark Theme）
- **原因**：原 `.dark:root` 将 `--brand`（`#479EF5`）与 `--danger`（`#E37D80`）同时用于实心按钮底色与暗底文字，导致深色模式下实心按钮呈现浅粉/浅蓝配黑字，视觉发粉且不够沉稳；`--danger-foreground`（`#F3B6BA`）在暗底上偏灰白。
- **变更内容**：
  - 在 `tokens/colors.md`、`templates/global.css` 与 `templates/tailwind.config.js` 新增 `brand-text` Token，将「表面/浅底上的品牌文字与图标」与「实心主按钮底色 `brand`」解耦。
  - Dark 模式下实心主按钮调整为 `#115EA3`（`--brand`）/ `#0F548C`（`--brand-pressed`）配纯白 `#FFFFFF`（`--brand-foreground`）；暗底品牌文字与图标使用 `#479EF5`（`--brand-text`）。
  - Dark 模式下实心危险按钮调整为 `#C50F1F`（`--danger`）/ `#A40D1A`（`--danger-pressed`）配纯白 `#FFFFFF`；暗底危险文本使用 `#F87171`（`--danger-foreground`），边框使用 `#B91C1C`（`--danger-border`）。
- **迁移与验收**：表面或浅底上的品牌文字/图标类（如 `Text`、`outline`/`ghost` 按钮、`StatusBadge`、激活 Tab）迁移至 `text-brand-text` / `colors.brandText`；实心按钮保持 `bg-brand text-brand-foreground` 与 `bg-danger text-brand-foreground`。

## v1.1 (2026-12-05)

基于 v1.0 审查结果进行工程可落地性与一致性修订：

### 1. 确立唯一数据源（SSOT）并消除跨文档冲突
- 主文档（`DESIGN_SYSTEM_SPEC.md`、`FRONTEND_CONTRACT.md`）改为原则与索引，明细表统一归口至 `tokens/`、`layout/`、`components/`、`patterns/`，避免多处复制漂移。
- 统一组件视觉状态为 `Default / Pressed / Focused / Disabled / Loading / Error / Selected`；将异步结果 `Success` 明确归入反馈模式（Feedback）。
- 统一 Primitive / Shared / Business 组件清单，明确 `PageContainer` 与 `ScreenScaffold` 的职责边界。
- 将 `InboundOrderCard` 更名为 `InboundOrderItem`，消除与“反卡片化”原则的命名冲突。
- 清理 `REFERENCES.md` 中重复的 Fluent 2 首页链接。

### 2. 补齐可执行 Token 体系与 NativeWind / RN Reusables 桥接
- 在 `tokens/colors.md` 补齐状态色配对（`base / subtle / foreground / border`）与品牌交互态（`brand-pressed / brand-subtle`）。
- 明确 Fluent 语义 Token 与 React Native Reusables（shadcn/ui）默认变量之间的只读别名桥接方案，禁止业务层混用两套命名。
- 在 `tokens/spacing.md` 明确 NativeWind 直接使用 Tailwind 4px 网格类名，并补齐 `Border`、`Elevation`（Android/iOS）、`Z-Index` 与 `Expanded` 内容最大宽度数值。
- 新增 `tokens/motion.md`，补齐动效时长、缓动与 `Reduce Motion` 规范。
- 新增 `templates/` 目录，提供 `global.css`、`tailwind.config.js` 与 `eslint-boundaries.example.js` 接入草案。

### 3. 补齐 React Native 工程与原粮入厂现场契约
- 在 `tokens/typography.md` 补充 `maxFontSizeMultiplier` 分级策略，以及重量/水分/金额等数值的 `tabular-nums` 等宽数字要求。
- 在 `FRONTEND_CONTRACT.md` 与 `patterns/` 中补充软键盘与底部安全区、Android Edge-to-Edge、`Sheet` 选型、长列表虚拟化性能基线、Go REST API 幂等键（`Idempotency-Key`）与离线冲突处理、统一错误结构。
- 在 `accessibility/accessibility.md` 与 `patterns/forms.md` 补充原粮入厂现场要求（户外强光对比度、单手/戴手套触控、Android 物理返回键防误退、扫码枪/蓝牙地磅外设边界）。
- 将 DoD 的三断点要求拆分为 Phase 1（必选）与 Phase 2（按需增强），并将 `ai/UI_REVIEW_CHECKLIST.md` 拆分为 P0 阻断项与 P1 抽检项。

## 2026-12-12 · APP 产品化 V1

补充藏蓝金与分组图标令牌、双身份导航、BrandHeader、LeadAction、ActionRow 及响应式 ModuleGrid。导航按字体与安全区预留高度，系统减少动态效果时关闭栈转场和公共弹层动画。详见[界面对照与验收](../../docs/acceptance/app-productization-v1.md)。
