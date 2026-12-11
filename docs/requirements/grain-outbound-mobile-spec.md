# 酒糟手机过磅业务规格与 API 契约

本文档描述酒糟出库（`grainoutbound`）自助扫码过磅的业务规则、称重台互斥保护、适老化交互流程与 REST API 契约。

> 2026-12 起司机端已从 `app/` 迁移到独立的 `outbound-web/` 手机网页。新网页不经过员工账号登录，使用站点入口 key 换取短期匿名会话 token，仅保留首磅码与回磅码两种二维码，不再展示身份核验码；客户从已有客户资料中选择，回磅按车牌自动带出首磅客户。页面固定为“车牌与客户 → 首磅称重 → 回磅称重 → 过磅出单”四步，整页不滚动，完成页不提供“重新开始”。`/grain-outbound/me` 等 JWT 账号接口仅为旧 APP 兼容保留，新网页使用 `/api/v1/grain-outbound/web/*`。

---

## 1. 业务规则

### 1.1 动态车牌（单车串行）

1. **账号与车牌解耦**：`grain_outbound_account.plate` 仅作为可选默认车牌；同一账号同一时间只允许一趟进行中的过磅（单车串行），每次首磅前可选定或输入实际车辆车牌。
2. **首磅前选车牌**：
   - 手机端优先从云端代理接口获取地磅端摄像头最新识别候选（未手动选择过时自动预填并提示核对）；
   - 若地磅端未识别出候选或离线，平滑降级为账号历史常用车牌快捷点选 + 手动录入（省份简称点选 + 字母数字输入）；
   - 车牌规范化规则：去除空白与 `·`、`•`、`-`，字母转大写；校验标准中国大陆 7 位普通车牌与 8 位新能源车牌。
3. **首磅确认后锁定**：
   - 厂端扫描首磅二维码并确认后，本趟车牌锁定在 `grain_outbound_weighing.plate`，不可在回磅阶段更改；
   - 回磅自动沿用首磅车牌，防止首回磅错配。

### 1.2 称重台操作权互斥保护

1. **按 `厂区 + 地磅` 独占租约**：同一物理地磅同一时间只允许一个 `grain_outbound_scale_hold`（状态 `held` 或 `claimed`）。
2. **选车牌前置**：手机端在展示第 1 步「身份核验码」前引导先选好车牌，消除扫码后慢速选车牌导致的互斥真空期。
3. **首磅待扫态原地改车牌不释锁**：在 `first_qr_ready` 状态（首磅码已生成、厂端尚未扫码）修改车牌时，云端在同一数据库事务内**原地更新** `grain_outbound_weighing.plate`、`first_weight_milli_tonne` 与同一条 `grain_outbound_scale_hold`，保持 `status = 'held'` 与原 `expires_at` 不变，绝不先释放再重占。
4. **固定核验码解耦**：`grain_outbound_admission`（`Admission`、`ClaimAdmission`、`consumeAdmission`）仅校验 `user_id + party_code + site_code + scale_code`，不再因车牌切换而报错或失效。
5. **防误触释放**：APP 切后台、锁屏、切换 Tab、返回页面或网络抖动绝不自动调用取消接口；仅在用户主动点击弱化的「取消本次过磅」并二次确认、厂端完成/终止或租约超时后释放。

### 1.3 适老化扫码称重流程（面向年长货车司机）

1. **顶部双行大号身份区**：客户名称独占首行大号展示；次行大号等宽显示车牌号、来源徽标及「换车牌 / 选车牌」大按钮。
2. **3 步进度条与全程实时重量**：顶部清晰展示 `1. 选车牌 → 2. 扫核验码 → 3. 扫称重码`；亮核验码时仍常驻实时地磅读数，方便司机上磅确认车停稳。
3. **双码强视觉区分**：第 1 步「身份核验码」（信息色边框）与第 2 步「首磅/回磅称重码」（品牌色边框，附带锁定车牌与重量摘要）在标题、颜色与引导文案上明确区分。
4. **简化操作链路**：核验通过后，主卡片直接汇总车牌与重量（回磅附预计净重），点击超大按钮直接生成称重码，移除多余二次确认弹窗；全部提示采用大白话。

---

## 2. REST API 契约

旧 APP 手机端接口挂在 `/api/v1/grain-outbound` 下，要求登录态及 `GRAIN_OUT` 角色；独立网页使用 `/api/v1/grain-outbound/web/*`，除 `POST /web/sessions` 外的接口均要求匿名会话 Bearer token。响应统一为 `{ code, message, data }`。

### 2.1 获取车牌识别候选与历史常用车牌

- **路径**：`GET /api/v1/grain-outbound/plate-candidates`
- **上游对接**：云端 `ScaleClient` 匿名调用厂端 `GET /api/weighing/plate-candidates?scale={scaleCode}`（支持旧版 401 Bearer fallback），按 `serverTime` 过滤过期候选并去重。
- **降级策略**：地磅端未配置、超时或返回非 200 时，`available` 返回 `false`，`items` 返回 `[]`，仍正常返回 `recentPlates` 与 `defaultPlate`。
- **响应 `data`**：

```json
{
  "available": true,
  "message": "识别候选可用",
  "serverTime": "2026-12-10T11:30:00Z",
  "items": [
    {
      "id": "cand-1",
      "plate": "晋A88888",
      "firstReceivedAt": "2026-12-10T11:29:40Z",
      "lastReceivedAt": "2026-12-10T11:29:55Z",
      "expiresAt": "2026-12-10T11:34:55Z",
      "sourceEvents": [
        {
          "eventRecordId": 101,
          "cameraId": 1,
          "cameraName": "北门入口相机",
          "recognizedAt": "2026-12-10T11:29:55Z",
          "receivedAt": "2026-12-10T11:29:55Z"
        }
      ]
    }
  ],
  "recentPlates": ["晋A88888", "晋B66666"],
  "defaultPlate": "晋A88888"
}
```

### 2.2 生成或原地刷新首磅二维码

- **路径**：`POST /api/v1/grain-outbound/weighings/first-qr`
- **请求体**（可选，兼容空体 `{}`）：

```json
{
  "plate": "晋A88888"
}
```

- **行为**：
  1. 优先取请求体 `plate`（经规范化与格式校验），为空时回退账号 `defaultPlate`；若均为空返回 HTTP `400`（`请先选择或输入车牌号`）；格式不合法返回 HTTP `400`（`车牌号格式不正确`）。
  2. 若当前地磅已被其他账号占用，返回 HTTP `409`（`称重台使用中，剩余 X 分 Y 秒`）。
  3. 若当前地磅已由本账号持有 `first_qr_ready` 占用，**原地更新** `weighing.plate`、`first_weight_milli_tonne` 与同一条 `scale_hold` 锁定值（保持原 `expires_at` 与 `held` 状态），作废旧 handoff token 并签发新二维码返回。
  4. 新建首磅记录时消费本次 `admission.admitted` 状态并建立新的独占 `scale_hold`。

### 2.3 其他相关接口（保持兼容）

- `GET /api/v1/grain-outbound/me`：返回账号信息、`admission`、`hold`、`current`（其中 `plate` 为可选默认车牌）。
- `GET /api/v1/grain-outbound/current`：轮询当前过磅状态、`admission` 与 `hold`。
- `POST /api/v1/grain-outbound/weighings/second-qr`：生成或刷新回磅二维码（自动沿用首磅锁定车牌）。
- `DELETE /api/v1/grain-outbound/weighings/pending`：仅用户主动取消未扫码的占用时调用。
- `POST /api/v1/grain-outbound/admissions/claim`：厂端扫描固定核验码；若存在活跃过磅则返回该过磅车牌，否则返回账号默认车牌。

### 2.4 独立网页匿名会话接口

- `POST /api/v1/grain-outbound/web/sessions`：用站点入口 key 换取短期匿名 Bearer token；这是唯一不需要 token 的网页接口，且不返回业务数据。
- `GET /web/customers`：返回启用的已有客户（`is_customer = true`），支持 `keyword` 搜索。
- `GET /web/weight`：返回会话绑定地磅的实时读数。
- `GET /web/plate-candidates`：返回地磅车牌识别候选。
- `GET /web/current?plate=`：按车牌定位新首磅、待回磅或当前占用；不返回历史。
- `GET /web/weighings/:id`：轮询当前趟状态；完成态仅会话所有者可读。
- `POST /web/weighings/first-qr`：请求体 `{ plate, partyCode }`，生成首磅码，不要求身份核验码。
- `POST /web/weighings/second-qr`：请求体 `{ plate }`，按首磅记录带出客户并生成回磅码。
- `DELETE /web/weighings/pending?plate=`：取消未扫码的占用。
- `GET /web/weighings/:id/print-status`、`POST /web/weighings/:id/print`、`/print-scan`、`/print-verify`：完成页手动打印与补打。
- 以上 `/web/*` 接口全部要求 `Authorization: Bearer <匿名会话 token>`；厂端 `handoffs/*`、`factory/*` 仍使用二维码 token，不接受匿名会话 token。
