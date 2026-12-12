#!/usr/bin/env bash
# 从仓库根目录调用。私钥仅传给离线签名命令。
set -euo pipefail
cd "$(dirname "$0")/.."
: "${OTA_ROOT:?请设置 OTA_ROOT 发布目录}"
: "${OTA_BASE_URL:?请设置 HTTPS 更新源}"
: "${OTA_CERT_PATH:?请设置 OTA_CERT_PATH 证书路径}"
: "${OTA_KEY_PATH:?请设置 OTA_KEY_PATH 私钥路径}"
: "${EXPO_PUBLIC_APP_ENV:?请显式指定 staging 或 production}"
case "$EXPO_PUBLIC_APP_ENV" in
  staging|production) ;;
  *) echo '仅支持 staging 或 production' >&2; exit 1 ;;
esac
for path in "$OTA_ROOT" "$OTA_CERT_PATH" "$OTA_KEY_PATH"; do
  [[ "$path" == /* ]] || { echo '请使用绝对路径' >&2; exit 1; }
done

OTA_BASE_URL="${OTA_BASE_URL%/}"
key="$OTA_KEY_PATH"
unset OTA_KEY_PATH
export EXPO_NO_DOTENV=1
export EXPO_PUBLIC_API_BASE_URL="${EXPO_PUBLIC_API_BASE_URL:-}"
runtime="$EXPO_PUBLIC_APP_ENV-android-$(node -p 'require("./app/ota-runtime.json").android')"
args=(-root "$OTA_ROOT" -runtime "$runtime" -base-url "$OTA_BASE_URL" -key "$key" -cert "$OTA_CERT_PATH")
case "${1:-}" in
  publish)
    work="$(mktemp -d)"
    trap 'rm -rf -- "$work"' EXIT
    (
      cd app
      node_modules/.bin/expo export --platform android --output-dir "$work/export" --max-workers 2 >&2
      node_modules/.bin/expo config --type public --json > "$work/export/expoConfig.json"
    )
    args+=(-export "$work/export")
    ;;
  rollback)
    args+=(-rollback "${OTA_ROLLBACK_ID:?请指定要恢复的历史版本 UUID}")
    ;;
  *) echo '用法 bash scripts/app-ota.sh publish|rollback' >&2; exit 1 ;;
esac
(cd server && go run ./cmd/ota-publish "${args[@]}")
