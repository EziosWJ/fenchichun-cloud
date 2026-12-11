# 酒糟过磅独立网页（outbound-web）

面向酒糟客户的免登录手机网页。它只做一件事：选车牌、选已有客户、确认地磅重量、生成首磅码/回磅码、展示磅单并手动打印。

- 不再复用 `app/` 的 Expo Web；
- 不经过员工账号登录；
- 统一网址，通过站点入口 key 换取短期匿名会话 token；
- 只有首磅码和回磅码，没有身份核验码/称重码；
- 不做底部 Tab、历史列表、我的、修改密码；
- 本地只缓存当前这一趟，刷新/锁屏后快速恢复；服务端按车牌定位新首磅或待回磅；
- 页面按 4 步组织：车牌与客户 → 首磅称重 → 回磅称重 → 过磅出单，整页固定视口、不滚动；
- 完成页不显示“重新开始”，只保留打印；本地完成态保留 10 分钟，超过后重新打开自动回到第一步；
- 开发环境才有“本地测试：开始新的一趟”和“本地模拟厂端扫码”按钮，生产构建不会包含。

## 本地启动完整链路

前置：Node.js 22+、pnpm 10+、Go 1.26+、本机 PostgreSQL。本地链路必须是：

```text
outbound-web :8091
  → 云端 API :8101 /web/weight
  → 厂端 weigh-bridge API :8900
  → device:lab 开发 Agent（联调台 :8093）
  → D12 虚拟串口 /dev/pts/N 与车牌识别模拟
```

### 1. 厂端 weigh-bridge 与设备联调台

```bash
cd /home/rfv159/projectcode/weigh-bridge
task api          # 厂端 API：:8900
task web          # 厂端工作台：:5174（可选）
task device:lab   # 设备联调台：:8093（D12 串口 + 车牌模拟 + 开发 Agent）
```

`task device:lab` 会在同一个进程里提供 D12 虚拟串口和车牌识别模拟，并自动用临时 `agent.env` 与状态目录启动开发 Agent，页面地址 <http://127.0.0.1:8093>。联调台每次启动会打印实际虚拟串口，例如：

```text
设备联调台 http://127.0.0.1:8093
INFO printer Agent connected queue="" scale=WB01 agent=agent-WB01 serial=/dev/pts/10
```

启动后：

- 联调台页面显示 Agent 已连接、串口读取端已打开
- 不要同时启动 `agent-mock`、`task agent` 或 `task device:d12`，同一地磅只能有一个 Agent 在线
- 根目录 `agent.env` 无需预先配置

设置稳定重量：

```bash
curl -s -X POST http://127.0.0.1:8093/d12/api/control \
  -H 'Content-Type: application/json' \
  -d '{"action":"set_weight","weight":"9.500"}'
```

模拟上磅波动后稳定：

```bash
curl -s -X POST http://127.0.0.1:8093/d12/api/control \
  -H 'Content-Type: application/json' \
  -d '{"action":"up","weight":"31.500"}'
```

上报车牌识别：

```bash
curl -s -X POST http://127.0.0.1:8093/camera/api/control \
  -H 'Content-Type: application/json' \
  -d '{"action":"report_plate","plate":"晋A12345"}'
```

`set_weight` 立即稳定；`up` 约 4 秒后稳定；`down` 回零。也可以直接在联调台页面上输入重量和车牌操作。

### 2. 本地云端 API

```bash
cd /home/rfv159/projectcode/fenchichun-cloud
task db:migrate:schema       # 首次需要，创建网页会话表
task outbound:api            # 云端 API：:8101，WEIGHBRIDGE_API_URL 指向本机 8900
```

厂端数据库首次也需要执行迁移，尤其是 `mobile_locked` 来源约束；否则真实厂端扫码会在写 `wb_weigh_record` 时被约束拦截：

```bash
cd /home/rfv159/projectcode/weigh-bridge
task db:migrate:schema
```

验证厂端确实生成了任务和磅单：

```bash
docker exec -i postgres psql -U postgres -d weighbridge -c \
  "select task_no,plate,status from wb_transport_task order by id desc limit 3;"

docker exec -i postgres psql -U postgres -d weighbridge -c \
  "select ticket_no,task_id,status from wb_ticket order by id desc limit 3;"
```

验证云端确实读到了 D12 重量：

```bash
curl -s http://127.0.0.1:8101/api/v1/grain-outbound/web/sessions \
  -H 'Content-Type: application/json' \
  -d '{"entryKey":"fc-web-local-entry"}'
# 取 token 后：
curl -s http://127.0.0.1:8101/api/v1/grain-outbound/web/weight \
  -H 'Authorization: Bearer <token>'
```

返回的 `weightMilliTonne` 应与联调台页面重量一致；此时 `mock` 应为 `false`。

### 3. 独立网页

```bash
cd /home/rfv159/projectcode/fenchichun-cloud
task outbound:dev            # 网页：:8091
```

打开 `http://<局域网IP>:8091/`。开发环境默认入口 key 为 `fc-web-local-entry`，也可以用链接片段指定：

```text
http://<局域网IP>:8091/#key=fc-web-local-entry
```

开发环境在二维码下方会显示“本地模拟厂端扫码（仅开发环境）”按钮，方便没有扫码枪时走通首磅、回磅、完成和打印页面；生产构建不会包含该按钮。

这个按钮不是直接改云端状态，而是由 Vite 开发插件调用厂端原有的 `weighbridge-serial-agent -stdin`，再走厂端内部扫码接口，因此会真实创建厂端 `wb_transport_task` 和 `wb_ticket`。需要：

- `weigh-bridge/bin/weighbridge-serial-agent` 已构建；
- 厂端 API 已监听 `/tmp/weighbridge-serial-agent.sock`；
- 厂端数据库迁移到最新版本（包含 `mobile_locked` 来源约束）。

如果厂端二进制不存在，可先执行：

```bash
cd /home/rfv159/projectcode/weigh-bridge/server
go build -trimpath -o ../bin/weighbridge-serial-agent ./cmd/serial-agent
```

真实称重链路验证：在联调台选择或上报车牌 → 选客户 → 页面显示地磅重量 → 生成首磅码 → 点“本地模拟厂端扫码”或让真实扫码枪扫码 → 首磅成功 → 在联调台把重量改到更大值 → 生成回磅码 → 扫码 → 完成页显示净重和磅单。

> 注意：`outbound-web` 的开发代理默认指向 `:8101`。生产部署时网页与云端 API 同源，由 Caddy 把 `/api` 反代到 `:8100`，不需要这个代理。

## 构建

```bash
task outbound:check
task outbound:build
```

产物在 `outbound-web/dist`。

## 生产入口 key

生产 API 设置：

```bash
GRAIN_OUTBOUND_WEB_ENTRY_KEY=<随机长字符串>
GRAIN_OUTBOUND_WEB_SITE_CODE=FCC02
GRAIN_OUTBOUND_WEB_SCALE_CODE=WB01
GRAIN_OUTBOUND_WEB_SESSION_TTL_MINUTES=720
```

司机链接：

```text
https://fcc.jiuzao.ezio.wang/#key=<GRAIN_OUTBOUND_WEB_ENTRY_KEY>
```

入口 key 不是用户密码，但它是创建匿名会话的凭证；请按站点保管并定期轮换。轮换后旧链接立即失效。

## 目录

```text
outbound-web/
├── src/
│   ├── App.tsx          # 单页状态机：选车/客户 → 首磅 → 等待回磅 → 回磅 → 完成
│   ├── api.ts           # 匿名会话 + 网页过磅接口
│   ├── components/      # 车牌、客户、打印、通用弹窗/底部面板
│   ├── plate.ts         # 车牌规范化与校验
│   ├── format.ts        # 重量、时间、状态格式化
│   ├── storage.ts       # 当前趟本地缓存
│   └── styles.css       # 移动端视觉与安全区适配
└── vite.config.ts       # 开发代理默认 :8101
```
