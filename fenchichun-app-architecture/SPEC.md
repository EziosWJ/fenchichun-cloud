# 汾池春管理客户端总体技术架构规格说明

> 文档版本：1.0  
> 基线日期：2026-12-05  
> 状态：架构基线已确认，实施细节待验证  
> 客户端仓库：`EziosWJ/fenchichun-app`（规划名称）  
> 后端仓库：`EziosWJ/fenchichun-cloud`

## 1. 项目目标与范围

### 1.1 项目目标

建设面向汾池春酒业内部员工的移动管理客户端，服务于原粮入厂相关现场协作。客户端优先适配 Android 手机，保留未来 iOS 扩展能力。现场用户可能在厂门、化验区域、粮仓和卸粮现场单手操作，因此应强调操作效率、信息辨识度、异常反馈和弱网下的数据保护。

客户端不是 Web 管理后台的简单缩小版。移动端需要独立的导航、表单、相机和设备交互体验，并通过现有 Go 后端 API 完成身份认证和业务操作。

### 1.2 第一阶段范围

第一阶段技术底座包括：

- React Native + Expo Development Build 工程。
- Android APK 本地构建、签名、内部发布和升级检查。
- 账号登录、当前用户信息、菜单及权限加载。
- 统一 API、网络异常处理、状态管理。
- SQLite 本地存储、业务草稿和缓存基础设施。
- 摄像头、通用 OCR、车牌识别能力的技术集成。
- 本地日志、诊断导出和后端上报接口的预留/配套设计。
- 手机优先、平板自适应的 UI 组件体系。

具体门卫、化验、库管等业务页面应在业务流程和 API 契约明确后分阶段实现。本文不替代原粮入厂业务规则文档。

### 1.3 非目标

第一阶段不包括：

- Android 与 iOS 同步交付。
- 完整离线业务办理或双向数据库同步。
- 第一阶段 OTA 热更新。
- 强制引入 Redux。
- 自研 OCR 或车牌识别算法。
- 在客户端复制后端 RBAC 权限判定。
- 将所有业务数据完整复制到本地。
- 为未确认的硬件需求提前开发 USB、BLE、NFC 原生模块。

## 2. 已确认的技术选型

| 层次 | 技术 | 职责 |
|---|---|---|
| 移动应用框架 | React Native + Expo | 跨平台 UI 和应用生命周期 |
| 开发运行方式 | Expo Development Build | 加载自定义原生模块 |
| 业务语言 | TypeScript | 页面、业务逻辑、API 和数据模型 |
| Android 原生扩展 | Kotlin + Expo Modules API | 必要的系统和硬件能力 |
| 未来 iOS 扩展 | Swift | 未来按需实现 |
| UI 组件 | React Native Reusables | 可定制基础组件 |
| 样式 | NativeWind | 统一样式和 Design Tokens |
| 图标 | Lucide React Native | 图标体系 |
| 路由 | Expo Router | 文件路由、Tabs + Stack |
| 客户端状态 | Zustand | 登录态、配置和设备状态 |
| 服务端状态 | TanStack Query | 请求缓存、刷新和请求状态 |
| HTTP | Axios | 请求封装、拦截器和错误处理 |
| 表单 | React Hook Form + Zod | 表单状态与校验 |
| 本地数据库 | Expo SQLite + Drizzle ORM | 结构化数据和迁移 |
| 敏感凭据 | Expo SecureStore | Token 等凭据 |
| 简单 KV | expo-sqlite/kv-store | 普通配置和偏好 |
| 文件 | Expo FileSystem | 图片、附件、日志、APK 临时文件 |
| 网络状态 | NetInfo | 网络连接状态辅助判断 |
| 动画/手势 | Reanimated + Gesture Handler | 复杂交互按需使用 |
| 长列表 | FlashList | 经性能验证后按需引入 |
| 单元测试 | Vitest | 纯逻辑测试 |
| 组件测试 | React Native Testing Library | 组件交互测试 |
| E2E | Maestro | 真机/模拟器流程测试 |
| CI/CD | GitHub Actions | 自动检查和构建 |
| 安装包存储 | Cloudflare R2 | APK 分发 |
| 服务端 | 现有 Go/Gin API | 认证、权限和业务数据 |

所有具体依赖版本应以选定 Expo SDK 的兼容矩阵为准，通过 `npx expo install` 或官方推荐方式安装兼容版本，并提交锁文件。表格列出的是架构选型，不表示所有依赖在当前基线日都已完成兼容性验证。

## 3. 总体架构

```mermaid
flowchart TB
  UI["React Native 页面与组件"]
  ROUTE["Expo Router：Tabs + Stack"]
  APP["业务 Feature 模块"]
  SERVICES["公共服务层：Auth / API / Storage / Logger"]
  STATE["Zustand + TanStack Query + React Hook Form"]
  REPO["Repository / Drizzle ORM"]
  SQLITE[("Expo SQLite")]
  SECURE[("SecureStore")]
  FILES[("FileSystem")]
  NATIVE["统一原生能力接口"]
  EXPO["现成 RN / Expo 模块"]
  KOTLIN["自定义 Expo Modules：Kotlin"]
  GO["Go 后端 REST API"]
  PG[("PostgreSQL")]

  UI --> ROUTE --> APP
  APP --> SERVICES
  APP --> STATE
  SERVICES --> GO
  APP --> REPO --> SQLITE
  SERVICES --> SECURE
  SERVICES --> FILES
  APP --> NATIVE
  NATIVE --> EXPO
  NATIVE --> KOTLIN
  GO --> PG
```

### 3.1 分层职责

**表现层**：负责页面、组件、交互和导航，不直接访问 Axios、SQLite 或原生 SDK。

**业务功能层**：按门卫、化验、库管、出门证等业务能力拆分，管理页面级状态、业务校验和流程编排。

**公共服务层**：封装认证、API、权限映射、存储、日志、文件、网络状态等横向能力。

**数据访问层**：通过 API Client 访问服务端，通过 Repository 访问本地 SQLite。页面不直接拼接 SQL。

**原生能力层**：对 Camera、OCR、Plate Recognition 提供统一 TypeScript 接口；Android 具体实现可使用 Expo 模块或经验证的第三方 RN 库。

## 4. 项目组织与模块边界

建议独立仓库：`github.com/EziosWJ/fenchichun-app`。

```text
fenchichun-app/
├── app/                         # Expo Router 路由入口
│   ├── (auth)/
│   ├── (tabs)/
│   ├── grain-intake/
│   └── _layout.tsx
├── src/
│   ├── components/
│   │   ├── ui/
│   │   └── business/
│   ├── features/
│   │   ├── auth/
│   │   ├── gate/
│   │   ├── inspection/
│   │   ├── warehouse/
│   │   ├── grain-intake/
│   │   └── permits/
│   ├── services/
│   │   ├── api/
│   │   ├── storage/
│   │   ├── logger/
│   │   └── permissions/
│   ├── native/
│   │   ├── camera/
│   │   ├── ocr/
│   │   └── plate/
│   ├── stores/
│   ├── hooks/
│   ├── constants/
│   ├── types/
│   ├── theme/
│   └── utils/
├── modules/                     # 自定义 Expo Modules
├── drizzle/                     # SQLite schema/migrations
├── assets/
├── tests/
├── app.config.ts
├── package.json
└── tsconfig.json
```

约束：

1. `app/` 只做路由组织和页面入口，不放业务实现。
2. `src/features/<feature>/` 管理本业务 API、页面、组件、Schema 和类型。
3. Feature 不应随意依赖其他 Feature 的内部文件；共享能力放公共模块或通过明确接口协作。
4. 页面不得直接调用 Axios。
5. 页面不得直接访问 SQLite。
6. 页面不得直接调用 Kotlin SDK 或第三方 OCR SDK。
7. 服务端 DTO 与客户端 UI ViewModel 必要时通过 Mapper 转换。

## 5. 导航与权限

采用 Expo Router，一级导航使用 Tabs，业务详情和办理页面使用 Stack。登录流程与主应用路由分组隔离。

客户端根据 `/auth/menus` 和 `/auth/permissions` 显示可用入口、按钮和操作提示。Web 菜单中的 `component`、`path` 不应直接作为移动端页面路径；客户端维护移动端路由注册表，并通过权限编码映射。

**安全边界**：隐藏页面或按钮不构成安全控制。所有业务权限和数据范围必须由 Go 后端 API 再次验证。

## 6. 状态管理

| 状态类别 | 技术 | 示例 |
|---|---|---|
| 全局客户端状态 | Zustand | 登录初始化状态、当前用户、设置、设备状态 |
| 服务端状态 | TanStack Query | 车辆列表、待办、化验记录 |
| 表单状态 | React Hook Form | 登记表单、化验录入 |
| 页面局部状态 | React `useState` | 弹窗、筛选器展开 |
| 持久化业务草稿 | SQLite | 未提交表单、待用户确认草稿 |
| 敏感凭据 | SecureStore | JWT Token |

不将服务端查询结果复制到 Zustand。Query Cache 不是离线业务数据库。

## 7. 网络与 API 设计

### 7.1 通信方式

第一阶段以 HTTPS REST API 为主。WebSocket、SSE、MQTT 暂不引入，除非实时通知等明确需求出现。

请求链路：

```text
Screen -> Feature Hook -> TanStack Query -> API Module -> Axios Client -> Go API
```

### 7.2 HTTP Client 约定

- Axios 统一实例和拦截器。
- 普通请求默认超时建议 10 秒；文件上传建议 60 秒，按接口调整。
- 可安全重试的查询请求最多重试 2 次；Mutation 默认不自动重试。
- 使用 AbortController 取消不再需要的请求。
- NetInfo 仅作为网络状态提示，实际 API 可达性以请求结果为准。
- 服务器地址可配置；生产环境使用 HTTPS。
- 更换服务器地址时清理旧服务器会话和 Query Cache，避免数据串用。
- 所有业务 Mutation 需评估幂等性；对会创建记录或推进状态的接口，建议后端支持幂等键或业务状态防重。

### 7.3 提交超时

请求超时不代表服务端没有执行。对业务提交发生超时的情况，不应直接盲目重发。应根据后端业务编号、幂等键或状态查询接口确认处理结果。

### 7.4 错误映射

统一处理网络断开、超时、401、403、409、5xx 和业务校验错误。用户提示应说明可执行的下一步，不向普通用户展示原始堆栈或内部 SQL。

## 8. 身份认证与 Go 后端集成

后端仓库：`https://github.com/EziosWJ/fenchichun-cloud`。

根据本次架构讨论期间检查的后端代码和 Swagger：

- 后端技术栈为 Go、Gin、GORM、PostgreSQL、Goose。
- 已有 JWT 认证和会话管理。
- 登录接口返回 `tokenName`、`tokenValue`、`expiresIn`。
- `tokenValue` 当前包含 `Bearer ` 前缀，客户端不要重复拼接。
- 当前配置默认 JWT TTL 为 2 小时（以部署配置为准）。
- 当前未发现 Refresh Token 或刷新接口。
- 已有当前用户、菜单、权限和退出登录相关接口：`/api/v1/auth/me`、`/api/v1/auth/menus`、`/api/v1/auth/permissions`、`/api/v1/auth/logout`。
- 检查时发现 `/auth/permissions` 已有 Handler/Service/Repository 实现，但未出现在当时读取的 Swagger 文档中；需要补齐文档并以实际部署版本验证。
- JWT 角色/菜单权限由后端读取，不应在客户端自行构造权威权限。

客户端行为：

1. 登录后保存服务端返回的完整 Token 值及 Token 名称。
2. Token 使用 Expo SecureStore 保存。
3. 启动时通过 `/auth/me` 验证现有会话。
4. 收到 401 时，按当前后端能力清理登录态并要求重新登录；第一阶段不实现 Refresh Token 客户端流程。
5. 退出登录调用后端接口，并清除本地凭据、用户级缓存和可清理的会话数据。
6. 切换服务器或账号时隔离本地数据。
7. 未提交草稿应在退出前提示用户，不能静默丢弃。

**注意**：仓库配置中的 TTL 是默认值，生产环境可能不同。客户端应以登录响应中的 `expiresIn` 为准，不能硬编码 2 小时。

## 9. 本地数据持久化

### 9.1 存储分工

| 数据 | 存储 |
|---|---|
| JWT Token | SecureStore |
| 简单偏好和配置 | SQLite KV Store |
| 结构化缓存/业务草稿 | Expo SQLite + Drizzle |
| 图片、附件、诊断日志 | FileSystem |
| 服务端查询缓存 | TanStack Query 内存缓存 |

不在普通 KV 或 SQLite 明文保存密码、Token 等凭据。

### 9.2 SQLite 规范

- 启用 WAL 模式并评估其对目标设备的行为。
- 启用外键约束。
- 关键写操作使用事务。
- 数据库 Schema 和 Migration 纳入版本控制。
- 使用 Drizzle ORM 定义类型和迁移。
- 数据库访问集中在 Repository。
- 升级前评估迁移失败策略；失败时阻止继续使用依赖新结构的页面，不允许直接删除数据库重建。
- 按服务器、用户和业务域隔离本地草稿。
- SQLCipher 作为后续安全评估项，未列为第一阶段强制项。

### 9.3 文件生命周期

临时 OCR 图片在不再需要时清理；尚未上传或仍被草稿引用的附件必须保留。缓存清理不得删除未提交业务数据。日志保留策略见 ADR-013。

## 10. 离线与弱网策略

采用 **在线优先（Online First）**：

允许：
- 查看已有缓存，并显示数据更新时间。
- 查看必要基础字典缓存。
- 填写表单并自动保存本地草稿。
- 拍照和本地 OCR/车牌识别。
- 暂存业务附件。

不允许：
- 断网时正式提交业务。
- 断网时办理审批或推进服务端业务状态。
- 将本地草稿视为服务端已受理记录。

网络恢复后刷新数据，用户确认后再提交草稿。不得默认自动提交可能改变业务状态的草稿。业务状态、磅单、化验结论和出门证等权威数据以服务端为准。

## 11. 原生能力

采用 Expo Modules API 作为自定义原生模块扩展机制，Android 优先，保留 iOS 扩展空间。

第一阶段优先能力：
- Camera：优先使用成熟 Expo/RN 摄像头能力。
- OCR：评估 ML Kit 本地文字识别。
- Plate Recognition：评估 HyperLPR3 等中国车牌专用模型。

通用 OCR 与车牌识别是不同能力，应提供独立服务接口。业务页面只依赖 TypeScript 接口，不依赖具体模型实现。

车牌识别引擎、RN 封装库、模型许可、中文/新能源/特殊车牌覆盖率、夜间和倾斜场景性能均需用现场样本验证。不得将“ML Kit 通用文字识别”描述为专用车牌识别引擎。

USB 串口、BLE、NFC 不纳入第一阶段实现，只保留未来扩展空间。

## 12. UI 与交互规范

- React Native Reusables + NativeWind。
- Lucide React Native 图标。
- React Hook Form + Zod。
- 统一 Design Tokens：颜色、间距、圆角、字号、阴影。
- 手机优先，平板自适应；不将 PC 表格直接缩小到手机。
- 现场操作按钮需便于单手点击，重要状态必须同时有文字，不只依赖颜色。
- 统一加载、空数据、断网、错误、权限不足和提交成功状态。
- 默认浅色主题，预留深色主题。
- 适配安全区域、键盘、横竖屏和 Android 返回键。
- 具体视觉规范应与汾池春品牌及业务原型进一步统一。

## 13. 应用发布与更新

### 13.1 分发方式

企业内部 APK 分发，不要求第一阶段上架应用商店。员工通过二维码或下载链接安装。

### 13.2 构建与存储

- 本地 Gradle 可构建 Debug 和 Release APK。
- GitHub Actions 执行自动验证和正式构建。
- 正式 APK 使用固定 Android Keystore 签名。
- Keystore 必须离线备份；GitHub Secrets 只存构建所需副本。
- APK 上传 Cloudflare R2。
- 每个版本目录不可覆盖历史 APK。
- 发布时生成 SHA-256 校验值。

### 13.3 版本检查 API

需要 Go 后端新增或确认版本服务。建议响应包含：

`latestVersion`、`versionCode`、`minSupportedVersion`、`downloadUrl`、`sha256`、`mandatory`、`releaseNotes`。

这是**建议新增接口**，不是当前已确认存在的后端能力。

客户端比较 `versionCode`，下载后校验 SHA-256，再调用 Android 安装流程。普通应用安装 APK 更新通常需要用户确认；不得承诺普通权限下静默安装。

### 13.4 OTA

第一阶段不启用 OTA。未来若引入 Expo Updates，应设置 runtimeVersion、发布渠道、回滚和兼容性验证，并评估自建更新服务的协议实现成本。

## 14. 日志与故障诊断

采用自有系统优先，不在第一阶段依赖 Sentry 等第三方监控服务。

- JS 层自建 Logger。
- 日志采用 JSON 结构化格式。
- 日志级别：DEBUG、INFO、WARN、ERROR、FATAL。
- 正式构建默认关闭 DEBUG。
- 本地日志使用 FileSystem，建议单文件 5 MB、保留 7 天，实际容量可配置。
- 统一记录 appVersion、platform、module、errorCode、timestamp、requestId。
- 通过 `X-Request-ID` 将客户端请求与 Go 后端日志关联。
- 诊断日志上传接口需由 Go 后端新增或确认。
- 诊断日志禁止记录密码、Token、完整车牌、供应商敏感信息、图片内容和不必要的个人信息。
- Error Boundary 不能捕获所有原生崩溃；如未来要求崩溃率统计，需另行评估原生 Crash Reporting。

## 15. 测试策略

| 层次 | 工具/方式 | 重点 |
|---|---|---|
| 纯业务逻辑 | Vitest | 校验、Mapper、状态规则 |
| React 组件 | React Native Testing Library | 表单、按钮、状态展示 |
| API | Mock/集成测试 | Token、错误码、幂等 |
| SQLite | Expo SQLite 测试 | Repository、事务、迁移 |
| Kotlin 模块 | Kotlin 单元测试 | 原生适配层 |
| E2E | Maestro | 登录、核心业务流程、升级 |
| 真机验收 | Android 手机/平板 | 相机、OCR、弱网、后台恢复 |

必须真机验证：
- 相机权限拒绝/恢复。
- OCR 和车牌识别在现场光线、角度和距离下的准确率。
- 网络断开与恢复。
- App 后台/被系统回收后的草稿恢复。
- APK 覆盖升级、签名一致性和数据库迁移。

## 16. CI/CD 与开发环境

### 16.1 本地开发

推荐 Windows + WSL2 Ubuntu，项目放在 WSL2 Linux 文件系统中，避免在 `/mnt/c` 下安装大量 Node 依赖导致文件 I/O 变慢。

使用 Node.js 24.x（锁定具体补丁版本）、npm、Expo CLI、JDK、Android SDK、Gradle。JDK 和 Android SDK Build Tools 的具体版本由所选 Expo SDK 确定，不在当前文档提前猜定。

本地必须能独立完成：
- `npm ci`
- `npx expo-doctor`
- Android Debug 构建
- Android Release 构建（使用受保护的本地签名配置）

### 16.2 GitHub Actions

PR 检查建议包含：
- 依赖安装和锁文件检查。
- Expo Doctor。
- ESLint。
- TypeScript。
- 单元/组件测试。
- Expo Export 或对应 JS 构建检查。
- Android Debug 编译验证。

正式发布由受保护的 Git Tag/Environment 触发：
1. 执行全部质量检查。
2. 构建 Release APK。
3. 使用正式 Keystore 签名。
4. 生成 SHA-256。
5. 上传 R2。
6. 发布版本元数据或触发 Go 后端版本信息更新。

PR 工作流不得访问生产签名密钥或 R2 写权限。GitHub Secrets 与 Environment 应按最小权限配置。

## 17. 实施阶段建议

### Phase 0：工程验证
- 创建独立客户端仓库。
- 初始化 Expo SDK 和 Development Build。
- 在目标 Android 设备上完成最小应用构建。
- 验证 Reusables、NativeWind、Router 和原生模块兼容性。

### Phase 1：基础工程
- 建立目录结构、主题、导航和公共组件。
- 建立 Axios、TanStack Query、Zustand。
- 对接 Go 登录、me、menus、permissions、logout。
- 建立 SQLite、SecureStore、Logger。

### Phase 2：原生视觉能力
- 相机拍照和图片选择。
- ML Kit 通用 OCR 原型。
- 中国车牌专用识别引擎对比与样本测试。
- 形成统一 Camera/OCR/Plate TypeScript 接口。

### Phase 3：业务 MVP
- 根据已确认原粮入厂流程实现岗位工作台和业务流程。
- 明确每个业务动作对应的后端 API、权限编码和状态约束。
- 加入草稿、弱网和重复提交保护。

### Phase 4：发布与验收
- GitHub Actions 正式构建。
- Keystore 管理和 R2 发布。
- Go 版本检查 API。
- 真机升级、日志诊断和现场验收。

## 18. 架构验收标准

- Android 可在本地独立构建和安装。
- iOS 相关业务层不因 Android 原生实现而被整体锁死。
- 登录和权限完全复用 Go 后端。
- 页面不直接访问 Axios、SQLite 和原生 SDK。
- 断网时不会误显示正式业务办理成功。
- 草稿在应用被系统回收后仍可恢复。
- APK 使用固定签名密钥升级。
- 安装包可通过 SHA-256 校验。
- 日志不包含凭据和不必要的业务敏感信息。
- 所有第三方原生依赖均经过目标 Android 真机验证。
