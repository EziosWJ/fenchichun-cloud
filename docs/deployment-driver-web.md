# 酒糟司机 Web 生产部署（fcc.jiuzao.ezio.wang）

面向酒糟客户的独立移动工作台，复用 `app/` 的 Expo Web 构建；域名 `fcc.jiuzao.ezio.wang` 指向生产服务器 `82.157.101.92`。

## 1. 生产拓扑

```text
浏览器 https://fcc.jiuzao.ezio.wang
  └─ Caddy :443
       ├─ /_expo/*、页面 → /var/www/fcc-jiuzao/current
       └─ /api/*、/health、/ready → 127.0.0.1:8100（fenchichun）
```

- 静态目录：`/var/www/fcc-jiuzao/current`，每次发布放在 `releases/<时间戳>` 并切换软链。
- Caddy 配置：`/etc/caddy/conf.d/04-fcc-jiuzao-ezio-wang.caddy`。
- 证书由 Caddy 自动申请/续期。
- 司机 Web 与云端 API 同源，浏览器不跨域；仍需把域名加入后端 CORS 白名单（POST 会带 `Origin`）。

## 2. 构建

```bash
cd fenchichun-cloud
task app:web:build:prod
```

产物为 `app/dist`，包含：

- 司机模式：`EXPO_PUBLIC_DEPLOY_TARGET=driver`
- 生产环境：`EXPO_PUBLIC_APP_ENV=production`
- 同源 API：不设置 `EXPO_PUBLIC_API_BASE_URL`
- 微信验证文件：`app/public/b2e35c21693cee673d907611ac51b5c8.txt`

验证文件内容（40 字节，不要带 BOM/换行）：

```text
e6374b895e86e5a06cc1ef6d29705648e85d6476
```

`app/public/` 下的文件会被 Expo 导出复制到 `dist/` 根目录。

## 3. 上传与切换

```bash
REL=$(date +%Y%m%d-%H%M%S)

ssh ubuntu@82.157.101.92 \
  "sudo install -d -o ubuntu -g caddy -m 750 /var/www/fcc-jiuzao /var/www/fcc-jiuzao/releases"

tar -C app/dist -czf - . | ssh ubuntu@82.157.101.92 \
  "sudo mkdir -p /var/www/fcc-jiuzao/releases/$REL && \
   sudo tar -xzf - -C /var/www/fcc-jiuzao/releases/$REL && \
   sudo chown -R ubuntu:caddy /var/www/fcc-jiuzao/releases/$REL && \
   sudo chmod -R u=rwX,g=rX,o= /var/www/fcc-jiuzao/releases/$REL && \
   sudo ln -sfn /var/www/fcc-jiuzao/releases/$REL /var/www/fcc-jiuzao/current"

# 校验 Caddy 用户可读
ssh ubuntu@82.157.101.92 \
  "sudo -u caddy head -c 20 /var/www/fcc-jiuzao/current/index.html; echo"
```

保留上一版 release 目录，便于回滚；确认稳定后再清理旧目录。

## 4. Caddy 配置

`/etc/caddy/conf.d/04-fcc-jiuzao-ezio-wang.caddy`：

```caddy
# 酒糟司机 Web（独立子域名）
fcc.jiuzao.ezio.wang {
	encode zstd gzip
	log

	@api path /api/* /health /ready
	handle @api {
		reverse_proxy 127.0.0.1:8100
	}

	# 静态资源独立处理：缺失时返回 404，不回退成 index.html。
	@assets path /_expo/* /assets/*
	handle @assets {
		root * /var/www/fcc-jiuzao/current
		file_server
	}

	# 页面路由做 SPA 回退；微信验证 txt 等真实文件仍按文件返回。
	handle {
		root * /var/www/fcc-jiuzao/current
		try_files {path} /index.html
		file_server
	}

	@immutable path /_expo/* /assets/*
	header @immutable Cache-Control "public, max-age=31536000, immutable"
	@html not path /_expo/* /assets/* /api/*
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

## 5. 后端 CORS

生产配置 `/opt/fenchichun/configs/config.prod.yaml`：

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

同源部署也需要该配置，因为浏览器 POST 会携带 `Origin: https://fcc.jiuzao.ezio.wang`。

## 6. 厂端地磅与扫码枪接入

生产厂端主机 `10.126.126.2`（`fcc-com-02`）的本厂身份为 `FCC02 / WB01`。

### 地磅读数

云端通过 EasyTier `wangjian-net` 直连厂端地磅，不再使用 SSH 反向隧道：

- 厂端 `easytier-core.service`：`10.126.126.2/24`，初始节点 `tcp://82.157.101.92:11010`
  - 已固定为静态地址：`ET_IPV4=10.126.126.2/24`，不再使用 `--dhcp`
  - systemd drop-in：`/etc/systemd/system/easytier-core.service.d/static-ip.conf`
- 云端 `easytier-core-wangjian-gw.service`
  - 实例名 `wangjian-gw`，TUN `wjtun`
  - 虚拟地址 `10.126.126.253/24`
  - 初始节点 `tcp://82.157.101.92:11010`
  - 明细路由：`10.126.126.2/32 dev wjtun`
  - 整段路由 `10.126.126.0/24 dev wjtun metric 500`，ty 网络 `tun0` 使用 `metric 100` 优先
- 云端服务 drop-in：`/etc/systemd/system/fenchichun.service.d/weighbridge.conf`
  - `WEIGHBRIDGE_API_URL=http://10.126.126.2/api`

注意：云端 `10.126.126.254` 已被 ty 网络网关 `easytier-core-tygw.service` 占用，不能重复使用；`wangjian-net` 网关使用 `.253`，并只给厂端 `.2` 加 `/32` 明细路由，避免影响 ty 网络。EasyTier 会把 `/32` 虚拟地址规范回 `/24`，因此需要用路由 metric 而不是修改地址前缀来处理重叠网段。

验证：

```bash
ssh ubuntu@82.157.101.92 \
  'curl -sS http://10.126.126.2/api/weighing/scales/WB01/device'
```

原厂端反向隧道 `fcc-scale-tunnel.service` 已停止并禁用。若直连异常需要临时回退，可重新启用该服务，并把云端 `WEIGHBRIDGE_API_URL` 改回 `http://127.0.0.1:18900/api`。

### 扫码枪

- 厂端服务：`fcc-serial-agent.service`
- 串口设备：`/dev/ttyACM0`
- 波特率：`9600`
- 结束符：`\r`（该扫码枪只发 CR，不是 CRLF）
- 云端扫码枪配置版本：`v3`

```bash
systemctl status fcc-serial-agent
journalctl -u fcc-serial-agent -n 50 --no-pager
```

## 7. 酒糟账号配置

账号绑定在云端 `grain_outbound_account`，生产账号当前为：

| 账号 | 客户编码 | 车牌 | 厂区 | 地磅 |
| --- | --- | --- | --- | --- |
| 张帅 | C-P-0031 | 晋A25KR3 | FCC02 汾池春酒业二厂 | WB01 |
| 郝耀忠 | C-P-0066 | 晋A6U3A9 | FCC02 汾池春酒业二厂 | WB01 |
| 闫永斌 | C-P-0067 | 晋A6Z8R6 | FCC02 汾池春酒业二厂 | WB01 |
| 韩胜利 | C-P-0082 | 晋AL86U0 | FCC02 汾池春酒业二厂 | WB01 |

- 必须拥有 `GRAIN_OUT` 角色。
- 厂端本厂身份必须与账号的 `site_code + scale_code` 一致。
- 目前账号绑定没有后台页面，由云端数据库维护；变更后司机刷新/重新登录，旧二维码失效。

## 7. 微信验证文件

- 路径：网站根目录 `b2e35c21693cee673d907611ac51b5c8.txt`
- 内容：`e6374b895e86e5a06cc1ef6d29705648e85d6476`（40 字节，无换行）
- 已在 `/var/www/fcc-jiuzao/current/` 下验证可读，HTTP 308 跳转 HTTPS 后返回原文。

## 8. 验收清单

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://fcc.jiuzao.ezio.wang/
curl -sS https://fcc.jiuzao.ezio.wang/ready
curl -sS https://fcc.jiuzao.ezio.wang/b2e35c21693cee673d907611ac51b5c8.txt
curl -sS -o /dev/null -w '%{http_code}\n' https://fcc.jiuzao.ezio.wang/login
curl -sS -o /dev/null -w '%{http_code}\n' https://fcc.jiuzao.ezio.wang/_expo/static/js/web/missing.js
```

预期：首页/登录 200，`/ready` 返回 200，验证文件内容一致，缺失静态资源 404。

## 9. 回滚

1. 静态站：把 `current` 软链切回上一版 release 目录。
2. Caddy：删除/还原 `04-fcc-jiuzao-ezio-wang.caddy`，重新 validate + reload。
3. 后端 CORS：恢复 `/opt/fenchichun/configs/config.prod.yaml.bak-*`，重启 `fenchichun`。
4. 本次未替换 API 二进制，未执行数据库迁移；回滚只涉及静态文件、Caddy 和 CORS 配置。
