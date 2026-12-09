---
name: fenchichun-android-apk
description: 用于在本机为汾池春 Expo App 构建、签名或验证安卓 ARM64 内测 APK，以及排查该构建的 Gradle、JDK 和 Android SDK 问题。
---

# 汾池春 Android 内测打包

从仓库根目录开始。用 [本地打包说明](../../../app/README.md#本地构建-arm64-内测-apk) 获取工具链、构建和签名命令。用 [ADR-0015](../../../docs/adr/0015-android-internal-apk-signing.md) 核对包名、签名和分发约定。

1. 确认本次应打包的源码，再检查已安装的 Node、Android SDK、JDK 和 Gradle 缓存。当前 React Native Gradle 插件声明 `jvmToolchain(17)`。用本机 JDK 21 启动 Gradle，同时通过 `org.gradle.java.installations.paths` 指定 JDK 17 的本地路径。若 `settings-plugin:compileKotlin` 报缺 Java 17，先确认工具链是否可用，再重跑。需要联网下载且本机代理可用时，将代理显式传给 Gradle。
2. 按说明执行 App 检查和 Expo prebuild，确认 Release 的签名配置，再构建 `arm64-v8a` 单架构 APK。使用 `staging` 环境，服务器地址由测试人员在登录页填写。尽量复用 SDK 和 Gradle 缓存，每次出包核对其 JS 与选定源码一致。
3. 使用现有内测密钥签名，口令通过受保护的本机文件传入。需要覆盖升级时核对上一版签名证书指纹及 Android `versionCode`。按说明验证签名、包名、ABI 和内置 JS 后交付 `app/dist/` 中的 APK，报告文件路径、大小和实际完成的验证。
