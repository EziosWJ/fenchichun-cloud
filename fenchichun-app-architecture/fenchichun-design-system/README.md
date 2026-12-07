# 汾池春移动端 Design System & Frontend Contract

版本：1.1  
日期：2026-12-05  
状态：项目设计基线（待仓库核验与视觉验收）

## 已确认的项目决策

| 项目 | 决策 |
|---|---|
| 主要视觉语言 | Microsoft Fluent 2 |
| 信息密度 | Balanced |
| 设备适配 | Adaptive：手机、平板、折叠屏（分阶段交付） |
| UI 基础组件 | React Native Reusables |
| 样式系统 | NativeWind |
| 开发语言 | TypeScript |
| 平台策略 | Android 优先，保留 iOS 扩展 |
| 主题 | Light / Dark |
| 原生扩展 | Expo Modules API |

## 唯一数据源（SSOT）约定

为避免多文档重复维护导致规范漂移，本包采用**主文档定原则与架构、子目录定明细与清单**的唯一数据源结构：

- 颜色、字号、间距、动效与主题明细：以 [`tokens/`](tokens/) 为准。
- 断点、导航与页面骨架明细：以 [`layout/`](layout/) 为准。
- 组件分层、状态与清单：以 [`components/`](components/) 为准。
- 表单、列表、反馈与 Camera/OCR 交互模式：以 [`patterns/`](patterns/) 为准。
- 无障碍与现场可读性标准：以 [`accessibility/accessibility.md`](accessibility/accessibility.md) 为准。
- AI Agent 规则与 P0/P1 验收清单：以 [`ai/`](ai/) 为准。
- 仓库接入配置草案（CSS 变量、Tailwind 映射、ESLint 边界规则）：见 [`templates/`](templates/)。

## 文档导航

- [Design System Specification](DESIGN_SYSTEM_SPEC.md)：设计目标、Fluent 2 视觉原则、体系总览与设计治理。
- [Frontend Engineering Contract](FRONTEND_CONTRACT.md)：技术栈约束、工程分层、状态/离线/API 契约、原生模块与分阶段 DoD。
- [Changelog](CHANGELOG.md)：v1.0 → v1.1 修订记录。
- [References](REFERENCES.md)：官方设计与技术参考资料。

## 使用方式

1. 新页面开发前先阅读 `DESIGN_SYSTEM_SPEC.md` 与 `FRONTEND_CONTRACT.md`。
2. 查阅对应子目录的明细规范（Tokens / Layout / Components / Patterns）。
3. 检查仓库中是否已有对应组件和页面模式，优先复用。
4. 页面完成后按 `ai/UI_REVIEW_CHECKLIST.md`（P0 阻断项 + P1 抽检项）验收。
5. 规范变更必须说明原因、影响范围、迁移方式和验收方法。

## 重要说明

本包是项目设计与工程基线，不代表已对现有代码仓库进行扫描，也不代表所有建议目录、依赖版本和 API 已在当前项目验证。实施时必须先检查现有 Expo SDK、React Native、NativeWind、React Native Reusables 版本及实际目录结构，再制定迁移计划。`templates/` 中的配置文件为接入参考草案，品牌最终 HEX 色值须由产品负责人确认并通过对比度测试后冻结。
