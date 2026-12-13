# 汾池春管理客户端：架构决策与总体设计文档

> 文档版本：1.0  
> 基线日期：2026-12-05  
> 项目代号：`fenchichun-app`  
> 规划仓库：`https://github.com/EziosWJ/fenchichun-app`  
> 配套后端：`https://github.com/EziosWJ/fenchichun-cloud`

## 文档目的

本目录记录汾池春管理客户端的技术架构基线。它由 15 份独立架构决策记录（ADR）和一份总体技术架构规格说明（Spec）组成，用于指导客户端仓库初始化、开发、测试、发布及后续维护。

本文档反映的是已讨论并确认的架构方向，不代表所有功能已经开发完成。具体第三方库版本、设备兼容性、后端接口契约和性能指标，仍需在实施阶段通过验证确定。

## 产品化 V1

2026-12-12 定稿的[移动端产品实施规格](../docs/requirements/app-productization-spec.md)覆盖员工工作台和酒糟客户独立导航。对照[交互原型](../docs/requirements/app-prototype/index.html)落实页面，组件、令牌和工程分层遵循[移动端设计系统](fenchichun-design-system/README.md)。

## 文档目录

- [`SPEC.md`](./SPEC.md)：总体技术架构规格说明。
- [`adr/`](./adr/)：15 份独立架构决策记录。
- [`appendices/backend-integration.md`](./appendices/backend-integration.md)：与现有 Go 后端的集成基线。
- [`appendices/open-questions.md`](./appendices/open-questions.md)：实施前需要验证或补充确认的事项。
- [`DECISION-REGISTER.md`](./DECISION-REGISTER.md)：ADR 决策状态总表。

## ADR 索引

| 编号 | 决策主题 | 状态 |
|---|---|---|
| [ADR-001](./adr/ADR-001-platform.md) | 目标运行平台 | 已确认 |
| [ADR-002](./adr/ADR-002-framework.md) | 客户端开发框架 | 已确认 |
| [ADR-003](./adr/ADR-003-languages.md) | 编程语言与原生扩展边界 | 已确认 |
| [ADR-004](./adr/ADR-004-ui-system.md) | UI 组件库与样式体系 | 已确认 |
| [ADR-005](./adr/ADR-005-navigation.md) | 页面路由与导航 | 已确认 |
| [ADR-006](./adr/ADR-006-state-management.md) | 状态管理 | 已确认 |
| [ADR-007](./adr/ADR-007-networking.md) | 网络请求与 API 通信 | 已确认 |
| [ADR-008](./adr/ADR-008-persistence.md) | 本地数据持久化 | 已确认 |
| [ADR-009](./adr/ADR-009-offline.md) | 离线与弱网策略 | 已确认 |
| [ADR-010](./adr/ADR-010-auth-rbac.md) | 登录认证与权限管理 | 已确认（对齐现有后端） |
| [ADR-011](./adr/ADR-011-native-capabilities.md) | 原生能力扩展机制 | 已确认 |
| [ADR-012](./adr/ADR-012-release-update.md) | 应用发布与更新 | 已确认 |
| [ADR-013](./adr/ADR-013-observability.md) | 日志与故障诊断 | 已确认 |
| [ADR-014](./adr/ADR-014-project-structure.md) | 项目结构与代码规范 | 已确认 |
| [ADR-015](./adr/ADR-015-ci-cd.md) | 构建、测试与 CI/CD | 已确认 |

## 决策状态说明

- **已确认**：用户已在架构讨论中明确接受。
- **待验证**：方向已确定，但具体库、版本、性能或设备行为需原型验证。
- **建议新增**：现有后端尚未确认具备，需要后续另行开发或评审。
- **非本阶段范围**：明确不作为第一阶段交付目标。

## 重要实施原则

1. 客户端独立仓库，与 Go 后端仓库通过 API 协作。
2. Android 优先，业务层尽量保持跨平台，保留未来 iOS 扩展空间。
3. React Native + Expo Development Build；不以 Expo Go 作为正式项目运行容器。
4. TypeScript 承担 UI 和业务逻辑；Kotlin 只用于必要的 Android 原生能力。
5. 现有 Go 后端是身份认证、RBAC 和业务状态的权威来源。
6. 第一阶段采用在线优先策略：允许缓存和草稿，不允许断网正式办理业务。
7. 先交付可独立安装升级的 APK；第一阶段不启用 OTA。
8. 任何未核实的接口、第三方 SDK 能力和兼容性，不得在实现中当作既有事实。

## 推荐使用方式

开发人员或 AI Agent 开始任务前，先阅读 `SPEC.md` 和相关 ADR。若实现与 ADR 冲突，应先提出 ADR 修订，不应静默改变架构基线。
