# Android 应用 OTA 更新规格

## 目标与边界

员工在现场操作时，兼容当前 APK 的 JS、Hermes 字节码与静态资源可在下一次冷启动生效，或由用户在「我的 → 关于」主动检查并确认重启后立即生效。更新不得强制重启、打断填单、修改业务登录地址或清除离线数据。首次启用需同包名、同 APK 签名覆盖安装新 Release。保留 [原 APK 分发流程](../adr/0015-android-internal-apk-signing.md)。

本期只支持 Android 自托管发布。业务 API、数据库、iOS、Web 均不变。无在线上传接口、差分补丁、按用户灰度或强制更新。整包更新由客户端在应用内下载 APK 并调起系统安装器，用户确认后安装（申请 `REQUEST_INSTALL_PACKAGES` 权限）。SQLite 迁移须由发布人验证前后兼容，回滚不会还原用户数据。

可选配置整包发布源（`RELEASE_BASE_URL`）后，客户端会在联网启动、回到前台（间隔检查）及「我的 → 关于」手动检查时读取同源 `latest.json`；发现更高版本时弹出可选更新提示，用户可稍后或立即更新，下载完成后进入系统安装。版本比较优先使用 `runtimeVersion` 与 `versionCode`，缺少时回退到 `version` SemVer 比较。

## 客户端与兼容性

- 仅显式配置 HTTPS 更新源与代码签名证书时启用，缺一项应使构建失败。默认构建保持关闭。除启动时由 expo-updates 发起静默检查外，用户可在「我的 → 关于」主动点击检查并下载；新版本就绪后仅在用户点击「立即重启更新」或下一次冷启动时应用，保持等待时间为 0、保留内置包及原生错误恢复机制。
- 更新源与整包发布源在构建时固定，独立于登录页输入的 API 地址。环境与原生版本组成 runtimeVersion，如 staging-android-1 和 production-android-1。环境之间分开保管密钥与发布目录；跨环境整包元数据（`runtimeVersion` 与本地 `appEnv` 不一致）应被客户端忽略。
- app/ota-runtime.json 维护 Android 原生兼容版本。新增原生模块、权限、SDK、证书或更新源变更时，先递增该值并重打 APK。发布人负责确认原生兼容性，版本号不会自动检测原生差异。
- 同一环境同一 runtime 只保留一个当前清单。客户端不支持的版本继续使用本地可启动版本。离线、超时、下载中断或验签失败不得激活不完整更新。

## 交付与信任边界

遵循 [Expo Updates v1](https://docs.expo.dev/technical-specs/expo-updates-1/) 的 Android 客户端交互。独立 Go 进程通过 HTTPS 反向代理提供只读文件，私钥只在发布机。接口无业务令牌，访问范围由内网入口控制。发布内容视为可公开读取，不得包含凭据和业务数据。

| 请求 | 契约 |
| --- | --- |
| GET /health | 进程存活 |
| GET /ota/manifest | Expo-Protocol-Version 为 1，Expo-Platform 为 android，Expo-Runtime-Version 精确匹配。无发布或 Expo-Current-Update-ID 已是当前版本返回 204。新版本返回 200、原始签名清单和 Expo-Signature，不缓存 |
| GET /ota/assets/{sha256} | 小写十六进制内容摘要定位不可变资源。支持 gzip，解压后校验 SHA-256。不得访问历史清单或目录外文件 |

发布机从 Android 生产模式导出物生成清单。清单包含 UUID、UTC 毫秒时间、runtimeVersion、launchAsset、assets 和额外配置。对清单原始字节使用 RSA PKCS#1 v1.5 SHA-256 签名，keyid 为 main。APK 固定信任代码签名证书，证书须在有效期内并允许 digitalSignature 和 codeSigning。

先写完整资源和签名历史，再原子替换 channels/{runtime}/current.json。保留历史与旧资源供在途下载和回滚。每个目录同一时刻仅一个发布者。回滚选取同 runtime 的已知可用 UUID，以新 ID 和更晚时间重新发布。首次发布前先归档基线版本。部署和操作见 [发布手册](../deployment-app-ota.md)。

## 验收

1. 普通构建保持禁用，配置不完整及错误证书被拒绝。启用构建核对 Android 原生 URL、runtime、签名元数据、启动检查及内置包。
2. 用真实 Android 导出物发布，验证 HTTP 响应原文签名、资源哈希、gzip、重复检查 204 和环境隔离。损坏输入不得覆盖当前版本。
3. 发布两个版本再回滚，确认新 ID、新时间和旧资源。非法路径不得读取文件。无私钥的只读进程可独立提供下载。
4. 真机使用同签名 Release 覆盖安装，离线冷启动并保留登录、草稿和待同步记录。联网冷启动下载，当前页面不被重载，下一次冷启动显示新版本。分别测试中断下载、篡改清单和资源、错误 runtime、回滚，核对本地状态和启动日志。开发客户端不作为验收依据。
