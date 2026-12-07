# 架构决策登记表

| ADR | 主题 | 最终决策 | 状态 |
|---|---|---|---|
| ADR-001 | 平台 | Android 优先，保留 iOS 兼容性 | 已确认 |
| ADR-002 | 框架 | React Native + Expo + Development Build | 已确认 |
| ADR-003 | 语言 | TypeScript 主导，Kotlin 按需扩展，未来 Swift | 已确认 |
| ADR-004 | UI | React Native Reusables + NativeWind | 已确认 |
| ADR-005 | 导航 | Expo Router，Tabs + Stack | 已确认 |
| ADR-006 | 状态 | Zustand + TanStack Query + React Hook Form | 已确认 |
| ADR-007 | 网络 | Axios + TanStack Query + REST API | 已确认 |
| ADR-008 | 存储 | Expo SQLite + Drizzle ORM + SecureStore + SQLite KV Store + FileSystem | 已确认 |
| ADR-009 | 离线 | 在线优先；缓存、草稿、本地 OCR；正式操作必须服务端确认 | 已确认 |
| ADR-010 | 认证 | 复用 Go JWT + RBAC；当前无 Refresh Token，401 后重新登录 | 已确认 |
| ADR-011 | 原生能力 | Expo Modules API；Android 优先；第一阶段 Camera、Plate、OCR | 已确认 |
| ADR-012 | 发布升级 | 企业 APK；GitHub Actions；Cloudflare R2；版本 API；第一阶段无 OTA | 已确认 |
| ADR-013 | 可观测性 | 自有日志与诊断链路；暂不接 Sentry | 已确认 |
| ADR-014 | 项目组织 | 独立仓库；Feature-based；严格类型和分层 | 已确认 |
| ADR-015 | CI/CD | 本地可构建；GitHub Actions 验证和发布；R2 分发 | 已确认 |

## 变更规则

任何 ADR 的替代或修订，应保留原决策历史，更新状态、日期和关联 Spec。不得直接删除已被实施或引用的决策记录。
