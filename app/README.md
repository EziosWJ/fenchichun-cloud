# 汾池春客户端（`app/`）

面向内部员工和酒糟结算客户的客户端（Android 优先，保留 iOS 兼容性，并支持通过 Expo Web 导出网页端），基于 **Expo Development Build + React Native + TypeScript + Expo Router + NativeWind + Zustand + TanStack Query + Axios + Expo SQLite (Drizzle ORM)** 搭建。

> 当前在 `fenchichun/app/` 独立自包含孵化（独立 `package.json` 与 `package-lock.json`），设计契约与前端工程规范以 [fenchichun-design-system](../fenchichun-app-architecture/fenchichun-design-system/README.md) 及 [app/AGENTS.md](AGENTS.md) 为唯一数据源（SSOT）。

## 产品化 V1

当前员工使用工作台、应用和我的，酒糟客户登录后直达本户结算。已定稿的升级方案将为客户提供独立的首页、酒糟账单和我的，员工按岗位组织工作台。开发前查看[实施规格](../docs/requirements/app-productization-spec.md)、[定稿记录](../docs/requirements/app-prototype/README.md)和[交互原型](../docs/requirements/app-prototype/index.html)。

## 1. 目录结构

```text
app/
├── AGENTS.md                    # 移动端开发与 UI 验收强制规范入口
├── app/                         # Expo Router 路由入口（仅负责路由与页面装配）
│   ├── _layout.tsx              # 启动恢复会话与主题、全局 ErrorBoundary、认证重定向守卫
│   ├── (auth)/login.tsx         # 共用登录页（支持切换局域网/生产服务器地址）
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
task app:web:dev   # 启动 Expo Web 本地开发服务
task app:web:build # 导出生产静态网页到 app/web-build（同源 API，不污染 app/dist）

# 在 app/ 目录
cp .env.example .env.local
# 编辑 .env.local，真机联调将 EXPO_PUBLIC_API_BASE_URL 设为电脑局域网 IP（如 http://192.168.1.100:8100）
npm run export:android   # 验证 Android JS Bundle 打包
npm run export:web       # 调试导出：默认读取 .env.local 与当前环境（未设置 EXPO_PUBLIC_APP_ENV 时默认为 development）
npx expo-doctor          # 核验 Expo SDK 依赖一致性
```

### 客户端网页端静态托管要求

- **生产构建**：请使用根目录 `task app:web:build` 导出 `app/web-build`（默认注入 `EXPO_NO_DOTENV=1`、`EXPO_NO_TELEMETRY=1`、`EXPO_PUBLIC_APP_ENV=production`、`EXPO_PUBLIC_API_BASE_URL=''`，避免误带入本地 `.env.local` 中的局域网回环地址）。
- **反向代理与路由回退**：
  - `/api/v1/*`（及 `/api/*`）优先反代到 Go API，需放宽请求体上限至至少 `40 MiB`（兼容酒糟结算单次上传多张转账截图）；
  - 非静态文件路由回退到 `index.html`，确保直接访问 `/login` 或刷新深链时不返回 404。

### 酒糟过磅 Web

酒糟过磅已经从移动 APP 彻底迁出，独立为仓库根目录的 `outbound-web/` React 手机网页项目。APP 保留员工工作台和酒糟客户结算，不再包含酒糟司机页面、司机构建模式或 `GRAIN_OUT` 登录后路由。

```bash
# 仓库根目录
task outbound:dev     # 开发服务，默认 :8091
task outbound:build   # 生产构建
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

### Android OTA 热更新

默认关闭。首次接入需覆盖安装带更新源和验签证书的 Release APK。兼容更新使用 `task app:ota:publish`，回滚使用 `task app:ota:rollback`。详见[规格](../docs/requirements/app-ota-spec.md)和[发布手册](../docs/deployment-app-ota.md)。

### 本地构建 ARM64 内测 APK

内测包使用 Android Release 构建，包名为 `wang.ezio.fcc.app`，仅支持 `arm64-v8a`，JS 已内嵌，安装后可以直接启动。签名和分发约定见 [ADR-0015](../docs/adr/0015-android-internal-apk-signing.md)。

#### 准备工具链

- 使用 Node.js 24 和仓库中的 npm 锁文件。Gradle 用 JDK 21 启动，同时为 React Native Gradle 插件安装 JDK 17。
- 设置 `ANDROID_HOME`。目前验证过 SDK Platform 37（`platforms;android-37.0`）、Build-Tools 37.0.0 和 36.0.0、NDK 27.1.12297006、CMake 3.22.1 和 Platform-Tools。升级 Expo 或 React Native 后，以生成工程实际要求的版本为准。
- 依赖下载需要本机代理时，在本机 Gradle 用户目录的 `gradle.properties` 配置 `systemProp.http.proxyHost`、`systemProp.http.proxyPort`、`systemProp.https.proxyHost` 和 `systemProp.https.proxyPort`。这台构建机使用 `127.0.0.1:7890`。

#### 生成 Release APK

先在仓库根目录运行 `task app:install` 和 `task app:check`，再在 `app/` 下运行以下命令。打包前确认当前源码包含要分发的改动。

```bash
export EXPO_NO_DOTENV=1
export EXPO_PUBLIC_APP_ENV=staging
export EXPO_PUBLIC_API_BASE_URL=''
npx expo prebuild --platform android --no-install
```

检查生成的 `android/app/build.gradle`。如果 `buildTypes.release` 含有 `signingConfig signingConfigs.debug`，删除该行以生成待签名的 Release APK。保留 `buildTypes.debug` 的签名配置。原生工程重新生成后需重新确认这一设置。

将 `FCC_JDK17` 设置为本机 JDK 17 的安装目录，将 `JAVA_HOME` 设置为 JDK 21 的安装目录，然后在 `app/` 下执行：

```bash
(
  cd android
  ./gradlew :app:assembleRelease \
    -Porg.gradle.java.installations.paths="$FCC_JDK17" \
    -PreactNativeArchitectures=arm64-v8a
)
```

产物路径为 `android/app/build/outputs/apk/release/app-release-unsigned.apk`。后续构建可以复用本机 npm 和 Gradle 缓存。

#### 签名、校验与安装

从本机安全存储取得现有内测密钥。当前构建机在 `app/` 保存 `.fenchichun-internal.jks`、`.env.android-signing.local`，密钥别名为 `fenchichun-internal`，口令文件首行供 `apksigner` 读取。这两个文件均被 Git 忽略。继续使用相同的包名和签名，发布升级时提高 Android `versionCode`。

在 `app/` 下执行以下命令，示例文件名对应版本 `0.1.0`：

```bash
(
  set -euo pipefail
  mkdir -p dist
  work_dir="$(mktemp -d)"
  trap 'rm -rf -- "$work_dir"' EXIT
  tools="$ANDROID_HOME/build-tools/37.0.0"
  signed_apk="dist/fenchichun-0.1.0-android-internal-arm64.apk"
  "$tools/zipalign" -P 16 -f 4 \
    android/app/build/outputs/apk/release/app-release-unsigned.apk \
    "$work_dir/aligned.apk"
  "$tools/apksigner" sign \
    --ks .fenchichun-internal.jks \
    --ks-key-alias fenchichun-internal \
    --ks-pass file:.env.android-signing.local \
    --out "$work_dir/signed.apk" "$work_dir/aligned.apk"
  "$tools/apksigner" verify --verbose --print-certs "$work_dir/signed.apk"
  "$tools/zipalign" -c -P 16 4 "$work_dir/signed.apk"
  "$tools/aapt" dump badging "$work_dir/signed.apk" | sed -n '/^package:/p; /^native-code:/p'
  unzip -l "$work_dir/signed.apk" assets/index.android.bundle
  mv "$work_dir/signed.apk" "$signed_apk"
)
```

发包前核对包名为 `wang.ezio.fcc.app`、ABI 仅为 `arm64-v8a`，签名证书指纹与上一版一致。安装后在登录页打开「服务器地址设置」，填写手机可访问的 HTTP 或 HTTPS 地址，例如 `http://192.168.1.100:8100`。验证离开 Metro 后可正常启动、保存地址和登录。已有真机安装时再验证覆盖升级是否保留应用数据。

## 4. 后续新增业务模块指南（以财务模块为例）

1. 接口调用写在 `src/features/finance/api.ts`，统一复用 `@/services/api`（关键写操作传入 `idempotencyKey: true` 或复用草稿幂等键，自动处理 `X-Request-ID`、`Bearer` Token、409 冲突识别与 401 版本防重入）。
2. 表单与校验使用 `react-hook-form` + `zod`，配合 `FormField` 与 `ScreenScaffold`，本地草稿通过 `draftRepository` 按 `(serverUrl, userId, 'finance')` 隔离存储，状态使用统一 `SyncState`。
3. 在 `src/features/workspace/modules.ts` 将对应模块 `status` 改为 `'ready'` 并配置 `route`、`requiredRoles` / `requiredPermissions`。
4. 页面仅通过 `src/features/*` 与 `src/components/{ui,shared,feedback,business}` 协作，禁止在页面中直接导入 Axios、SQLite 或硬编码 `#HEX` 色值。
