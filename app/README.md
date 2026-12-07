# 汾池春移动客户端（`app/`）

面向公司内部员工的统一移动工作台（Android 优先，保留 iOS 兼容性），基于 **Expo Development Build + React Native + TypeScript + Expo Router + NativeWind + Zustand + TanStack Query + Axios + Expo SQLite (Drizzle ORM)** 搭建。

> 当前在 `fenchichun/app/` 独立自包含孵化（独立 `package.json` 与 `package-lock.json`），设计契约与前端工程规范以 [fenchichun-design-system](../fenchichun-app-architecture/fenchichun-design-system/README.md) 及 [app/AGENTS.md](AGENTS.md) 为唯一数据源（SSOT）。

## 1. 目录结构

```text
app/
├── AGENTS.md                    # 移动端开发与 UI 验收强制规范入口
├── app/                         # Expo Router 路由入口（仅负责路由与页面装配）
│   ├── _layout.tsx              # 启动恢复会话与主题、全局 ErrorBoundary、认证重定向守卫
│   ├── (auth)/login.tsx         # 员工登录页（支持切换局域网/生产服务器地址）
│   └── (tabs)/                  # 工作台 / 应用 / 我的
├── src/
│   ├── design-system/           # Layer 1: Tokens、Light/Dark 双主题 Provider、唯一响应式断点
│   ├── components/
│   │   ├── ui/                  # Layer 2: Primitive 基础组件（Button/Text/Input/Card/Separator）
│   │   ├── shared/              # Layer 3: 公共骨架与通用 UI（ScreenScaffold/PageHeader/StatusBadge 等）
│   │   ├── feedback/            # Layer 3: 反馈与异常态（Loading/Empty/Error/OfflineBanner/ConfirmDialog）
│   │   ├── navigation/          # Layer 3: 统一导航适配配置（AppNavigation）
│   │   └── business/            # Layer 4: 业务领域组件出口
│   ├── config/env.ts            # 环境配置与生产 HTTPS 校验
│   ├── db/                      # SQLite Drizzle Schema 与幂等迁移
│   ├── features/                # 业务域（auth / workspace / finance / grain-intake / business）
│   ├── hooks/                   # 通用 React Hooks（如网络状态监听）
│   ├── lib/query.ts             # TanStack QueryClient 配置
│   ├── services/                # api（含 Idempotency-Key / 409 冲突） / logger / permissions / storage
│   ├── stores/                  # auth / workspace / theme Zustand 状态机
│   └── types/                   # 全局公共类型（如 SyncState）
└── tests/                       # Vitest 单元测试
```

## 2. 本地环境与命令

前置条件：Node.js 24+、npm；若需本地编译 Android Development Build APK，另需安装 JDK 17/21 与 Android SDK（设置 `ANDROID_HOME`）。

```bash
# 在仓库根目录
task app:install   # 或 cd app && npm ci
task app:check     # 运行 lint（含分层边界与禁止硬编码 #HEX）+ typecheck + test

# 在 app/ 目录
cp .env.example .env.local
# 编辑 .env.local，真机联调将 EXPO_PUBLIC_API_BASE_URL 设为电脑局域网 IP（如 http://192.168.1.100:8100）
npm run export:android   # 验证 Android JS Bundle 打包
npx expo-doctor          # 核验 Expo SDK 依赖一致性
```

## 3. 与 Go 后端联调及 Android 真机构建

1. 在仓库根目录启动后端：`task api`（默认监听 `:8100`）。
2. 安装 Android SDK 后，在 `app/` 生成原生工程并构建 Debug Development Build APK：

```bash
npx expo prebuild --platform android
npx expo run:android
# 或直接用 Gradle 打 Debug APK：
cd android && ./gradlew assembleDebug
```

3. 启动开发服务器：`task app:dev`，在真机安装好的 `汾池春` Development Build 中扫码连接即可测试登录、权限过滤、双主题切换与重启会话恢复。

## 4. 后续新增业务模块指南（以财务模块为例）

1. 接口调用写在 `src/features/finance/api.ts`，统一复用 `@/services/api`（关键写操作传入 `idempotencyKey: true` 或复用草稿幂等键，自动处理 `X-Request-ID`、`Bearer` Token、409 冲突识别与 401 版本防重入）。
2. 表单与校验使用 `react-hook-form` + `zod`，配合 `FormField` 与 `ScreenScaffold`，本地草稿通过 `draftRepository` 按 `(serverUrl, userId, 'finance')` 隔离存储，状态使用统一 `SyncState`。
3. 在 `src/features/workspace/modules.ts` 将对应模块 `status` 改为 `'ready'` 并配置 `route`、`requiredRoles` / `requiredPermissions`。
4. 页面仅通过 `src/features/*` 与 `src/components/{ui,shared,feedback,business}` 协作，禁止在页面中直接导入 Axios、SQLite 或硬编码 `#HEX` 色值。
