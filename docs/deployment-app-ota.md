# Android OTA 发布手册

适用于 [Android OTA 规格](requirements/app-ota-spec.md)。从仓库根目录操作。默认未配置时保持 OTA 关闭。测试环境先走完整流程，再用独立目录、域名和证书打生产包。

## 准备发布机

使用仓库要求的 Go、Node.js 24、Task 和 OpenSSL。首次安装依赖执行 `task app:install`。下例的域名需替换成手机能访问且信任其 HTTPS 证书的域名。更新签名证书与 HTTPS 证书、APK 签名密钥分别管理。

```bash
export EXPO_PUBLIC_APP_ENV=staging
export EXPO_PUBLIC_API_BASE_URL=''
export OTA_BASE_URL=https://updates.example.com
export RELEASE_BASE_URL=https://fcc.release.jianwang.de
export OTA_ROOT="$HOME/fcc-releases/$EXPO_PUBLIC_APP_ENV"
export OTA_CERT_PATH="$HOME/fcc-signing/$EXPO_PUBLIC_APP_ENV/certificate.pem"
export OTA_KEY_PATH="$HOME/fcc-signing/$EXPO_PUBLIC_APP_ENV/private.pem"
mkdir -p "$OTA_ROOT"
```

首次创建签名文件时运行以下命令。已有密钥请从受控存储恢复，保留加密备份。此处私钥为发布工具读取的无口令 PEM，严禁放到仓库、更新目录或客户端下载路径。

```bash
(
  set -eu
  umask 077
  mkdir -p "$(dirname "$OTA_CERT_PATH")"
  test ! -e "$OTA_KEY_PATH" && test ! -e "$OTA_CERT_PATH" || exit 1
  openssl req -x509 -newkey rsa:3072 -nodes -days 1825 \
    -subj "/CN=FCC OTA $EXPO_PUBLIC_APP_ENV" \
    -addext basicConstraints=critical,CA:FALSE \
    -addext keyUsage=critical,digitalSignature \
    -addext extendedKeyUsage=critical,codeSigning \
    -keyout "$OTA_KEY_PATH" -out "$OTA_CERT_PATH"
)
```

## 首次安装与后续发布

1. 使用 [Android 构建工具链和现有内部 APK 签名](../app/README.md#本地构建-arm64-内测-apk)，在上述环境执行 `task app:apk`。检查 app/dist 下名称含 ota-staging 或 ota-production 的 Release APK。同一包名、同一签名才可覆盖安装，内测和生产包不能并存。正式分发若使用其他签名，沿用原分发渠道签名。构建机只需 OTA 公钥证书；若需客户端「我的 → 关于」支持整包升级提示，需在构建环境同时提供 `RELEASE_BASE_URL`（或 `EXPO_PUBLIC_RELEASE_BASE_URL`）。
2. 在相同代码及环境下执行 `task app:ota:publish`。它运行 app:check、导出 Android Hermes 包和公开配置、签名、压缩并更新本地 OTA_ROOT。保存输出 UUID 作为首次回滚基线。以后兼容改动重复此任务。使用显式环境变量，任务不读取 app/.env。保持 API 配置与 APK 一致。
3. 发布目录已挂载到服务端时，原子切换 current.json 即生效。分机部署时先同步 assets/ 和对应 channels/<runtime>/history/，完成后将 current.json 写到目标同目录临时文件再重命名。禁止直接覆盖线上文件、同步私钥或删除旧资源。服务账号只需读取目录与文件的权限。同步失败时恢复上一份指针或重新同步完整发布，保留历史。
4. 安装带 OTA 的 APK 后，使用联网冷启动拉取，保持运行直到下载完成，退出进程后重新打开（或在「我的 → 关于」点击「检查更新」并确认「立即重启更新」）。首次接入和每次原生变更按[验收清单](requirements/app-ota-spec.md#验收)在真机验证。

发布目录包含所有历史版本，按容量定期备份和检查。原生能力、更新源、证书发生变化时递增 app/ota-runtime.json 的 android 数字和 APK versionCode，重新打包。提前规划证书到期前覆盖安装。旧 runtime 不会收到新 runtime 的更新，仍需支持的旧版本用对应源码分支发布。

### 整包元数据（`latest.json`）扩展契约

整包 APK 发布目录（`{RELEASE_BASE_URL}/releases/{slug}/latest.json`）在既有 `version`、`timestamp`、`commit`、`size` 基础上，支持由内网打包机（`192.168.1.71:/data/expo-builder`）追加以下字段以支持客户端主动整包提示：

- `versionCode`（正整数）：与 `app.config.ts` 中 `android.versionCode` 对齐，客户端优先通过 `runtimeVersion` 与 `versionCode` 判断是否需要覆盖安装整包。
- `runtimeVersion`（如 `staging-android-1`、`production-android-1`）：用于环境隔离与跨原生兼容版本判断；当发布端的 `android` 编号大于客户端时直接触发整包提示。
- `apkUrl`（可选 HTTPS URL，须与 `RELEASE_BASE_URL` 同源）：省略时默认拼接 `{RELEASE_BASE_URL}/releases/{slug}/latest.apk`。
- `notes`（可选短文本）：在「我的 → 关于」发现新安装包时展示。

## 启动只读服务

在仓库构建独立二进制并复制到服务器。服务器无需 Node、数据库、签名私钥或业务 API 凭据。以只读账号运行并交给进程管理器托管。示例使用本机反向代理，限制 8110 仅代理可访问。命令省略 -addr 时监听 0.0.0.0:8110。

```bash
(cd server && go build -o ../bin/ota-server ./cmd/ota-server)
bin/ota-server -addr 127.0.0.1:8110 -root /srv/fcc/ota/staging
```

创建对应目录后再启动。用 `curl -fsS http://127.0.0.1:8110/health` 检查存活。将以下内容放到已有的内网 HTTPS Nginx 虚拟主机，保留完整路径和 Expo 请求头。不要对清单做缓存或改写。Go 已负责 gzip 和资源缓存。

```nginx
location /ota/ {
    proxy_pass http://127.0.0.1:8110;
    proxy_cache off;
    proxy_set_header Accept-Encoding $http_accept_encoding;
}
```

首次发布后，在装有 app 依赖并配置相同环境和公钥证书的客户端运行 `node scripts/verify-app-ota.mjs`。它校验线上清单签名、环境、全部资源解压后的 SHA-256 及已安装版本 204。仅在服务所在机器验证代理前的进程时，可追加参数 `http://127.0.0.1:8110`。服务存活不代表更新可用。

## 回滚

在发布机选取同一环境和 runtime 下已验证的历史 UUID。先确认旧代码仍兼容当前数据库与 API。

```bash
export OTA_ROLLBACK_ID='替换为历史 UUID'
task app:ota:rollback
```

重新同步并验证新清单。重发会生成新 UUID 和时间，保留旧资源。直接把指针改回旧版本可能被已更新设备忽略。回滚需要客户端成功检查并重新启动，不能立即撤销离线设备上的代码。无法启动或证书失效时改走覆盖安装。

若出现发布锁错误，先确认没有其他发布任务，再检查对应 channels/<runtime>/.publishing 是否为异常退出遗留的空目录。若签名校验失败，核对设备时间、证书、runtime、代理是否改写内容，勿关闭验签。
