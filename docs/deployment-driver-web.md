# 酒糟过磅独立网页生产部署（fcc.jiuzao.ezio.wang）

面向酒糟客户的独立手机网页，项目目录 `outbound-web/`。它不再复用 `app/` 的 Expo Web，也不经过员工账号登录。

## 1. 生产拓扑

```text
浏览器 https://fcc.jiuzao.ezio.wang/#key=<站点入口key>
  └─ Caddy :443
       ├─ 静态页面 → /var/www/fcc-jiuzao/current
       └─ /api/*、/health、/ready → 127.0.0.1:8100（fenchichun）
```

- 静态目录：`/var/www/fcc-jiuzao/current`，每次发布放在 `releases/<时间戳>` 并切换软链。
- Caddy 配置：`/etc/caddy/conf.d/04-fcc-jiuzao-ezio-wang.caddy`。
- 证书由 Caddy 自动申请/续期。
- 司机网页与云端 API 同源，浏览器不跨域；仍需把域名加入后端 CORS 白名单（POST 会带 `Origin`）。

## 2. 后端匿名网页会话配置

生产 `/opt/fenchichun/configs/config.prod.yaml` 同级的环境配置或 systemd 环境变量中必须设置：

```bash
GRAIN_OUTBOUND_WEB_ENTRY_KEY=<随机长字符串>
GRAIN_OUTBOUND_WEB_SITE_CODE=FCC02
GRAIN_OUTBOUND_WEB_SCALE_CODE=WB01
# 可选，默认 12 小时，范围 10 分钟–7 天
GRAIN_OUTBOUND_WEB_SESSION_TTL_MINUTES=720
```

- `GRAIN_OUTBOUND_WEB_ENTRY_KEY` 是站点入口凭证，不是用户密码；用于换取短期匿名会话 token。
- 页面上的所有 `/api/v1/grain-outbound/web/*` 业务请求都需要该 token。
- 入口 key 泄露或轮换时，更新后重新生成司机链接即可；旧链接立即失效。
- 客户必须在云端 `wb_cloud_party` 中启用且 `is_customer = true`，并已同步到厂端，否则首磅会被厂端拒绝。

## 3. 构建

```bash
cd fenchichun-cloud
task outbound:install
task outbound:build
```

产物为 `outbound-web/dist`。生产构建默认同源 API，不需要设置 API 地址。

站点入口 key 建议放在链接 fragment 中，例如：

```text
https://fcc.jiuzao.ezio.wang/#key=<GRAIN_OUTBOUND_WEB_ENTRY_KEY>
```

fragment 不会发送到服务器日志；页面换取 token 后会保存在浏览器，后续访问裸域名也能继续使用，直到 token 过期或浏览器清理缓存。

如果希望裸域名 `https://fcc.jiuzao.ezio.wang/` 对首次访问者直接可用，可在构建时注入入口 key：

```bash
VITE_WEB_ENTRY_KEY=<GRAIN_OUTBOUND_WEB_ENTRY_KEY> task outbound:build
```

当前生产采用这种方式，入口 key 同时保存在服务器
`/opt/fenchichun/configs/outbound-web-entry-key.txt`。轮换 key 时必须同时更新
systemd 环境变量和静态包，否则页面会继续使用旧 key。

## 4. 上传与切换

```bash
REL=$(date +%Y%m%d-%H%M%S)

ssh ubuntu@82.157.101.92 \
  "sudo install -d -o ubuntu -g caddy -m 750 /var/www/fcc-jiuzao /var/www/fcc-jiuzao/releases"

tar -C outbound-web/dist -czf - . | ssh ubuntu@82.157.101.92 \
  "sudo mkdir -p /var/www/fcc-jiuzao/releases/$REL && \
   sudo tar -xzf - -C /var/www/fcc-jiuzao/releases/$REL && \
   sudo chown -R ubuntu:caddy /var/www/fcc-jiuzao/releases/$REL && \
   sudo chmod -R u=rwX,g=rX,o= /var/www/fcc-jiuzao/releases/$REL && \
   sudo ln -sfn /var/www/fcc-jiuzao/releases/$REL /var/www/fcc-jiuzao/current"
```

保留上一版 release 目录，便于回滚。

## 5. Caddy 配置

`/etc/caddy/conf.d/04-fcc-jiuzao-ezio-wang.caddy`：

```caddy
# 酒糟过磅独立网页（独立子域名）
fcc.jiuzao.ezio.wang {
	encode zstd gzip
	log

	@api path /api/* /health /ready
	handle @api {
		reverse_proxy 127.0.0.1:8100
	}

	@assets path /assets/*
	handle @assets {
		root * /var/www/fcc-jiuzao/current
		file_server
	}

	handle {
		root * /var/www/fcc-jiuzao/current
		try_files {path} /index.html
		file_server
	}

	@immutable path /assets/*
	header @immutable Cache-Control "public, max-age=31536000, immutable"
	@html not path /assets/* /api/*
	header @html Cache-Control "no-cache"
	header {
		X-Content-Type-Options nosniff
		X-Frame-Options DENY
		Referrer-Policy same-origin
		X-Robots-Tag noindex
	}
}
```

应用：

```bash
sudo /opt/caddy/bin/caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```

## 6. 后端 CORS

```yaml
cors:
  allowed_origins:
    - https://fcc.jiuzao.ezio.wang
    - https://fcc.admin.ezio.wang
```

修改后重启：

```bash
sudo systemctl restart fenchichun
curl -s http://127.0.0.1:8100/ready
```

## 7. 厂端地磅与扫码枪接入

生产厂端主机 `10.126.126.2`（`fcc-com-02`）的本厂身份为 `FCC02 / WB01`。

- 云端通过 EasyTier `wangjian-net` 直连厂端地磅。
- 厂端 `fcc-serial-agent.service` 负责扫码枪；扫码枪只发 `\r` 结束符。
- 云端 `WEIGHBRIDGE_API_URL=http://10.126.126.2/api`。
- 扫码枪扫描首磅/回磅二维码时，会把自己的 `siteCode + scaleCode` 上报云端；云端校验一致后才推进过磅。因此用户端不需要选择厂区/地磅。

## 8. 验收清单

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://fcc.jiuzao.ezio.wang/
curl -sS https://fcc.jiuzao.ezio.wang/ready
curl -sS -o /dev/null -w '%{http_code}\n' https://fcc.jiuzao.ezio.wang/assets/missing.js
```

预期：首页 200，`/ready` 200，缺失静态资源 404。

浏览器打开带 `#key=` 的链接后：

1. 页面不出现登录页，直接进入酒糟过磅；
2. 可选已启用客户、选车牌、看到实时重量；
3. 生成首磅码，厂端扫码后进入首磅成功等待页；
4. 回场后按车牌带出客户，生成回磅码，厂端扫码后显示完整磅单；
5. 手动打印按钮可触发厂端打印，并显示打印状态。

## 9. 回滚

1. 静态站：把 `current` 软链切回上一版 release 目录。
2. Caddy：删除/还原 `04-fcc-jiuzao-ezio-wang.caddy`，重新 validate + reload。
3. 后端：恢复上一版二进制和 `GRAIN_OUTBOUND_WEB_*` 环境变量。
4. 本次迁移新增 `grain_outbound_web_session` 表及网页会话字段；旧账号接口保留兼容，可先不回滚数据库。
