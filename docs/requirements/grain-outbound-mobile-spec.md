# 酒糟手机过磅业务规格与 API 契约

本文档描述酒糟出库（`grainoutbound`）自助扫码过磅的业务规则、称重台互斥保护、适老化交互流程与 REST API 契约。

> 2026-12 起司机端已完全迁移到独立的 `outbound-web/` 手机网页，不再使用员工账号登录。新网页通过站点入口 key 换取短期匿名会话 token，仅保留首磅码与回磅码两种二维码，已移除旧版固定身份核验码、账号车牌绑定表（`grain_outbound_account`、`grain_outbound_admission`）及 `/grain-outbound/admissions/claim` 与 `/grain-outbound/me` 等旧账号接口；客户从已有客户资料中选择，回磅按车牌自动带出首磅客户。页面固定为“车牌与客户 → 首磅称重 → 回磅称重 → 过磅出单”四步，整页不滚动，完成页不提供“重新开始”。

---

## 1. 业务规则

### 1.1 动态车牌（按车牌 + 客户组织过磅）

1. **按车牌与客户定位**：取消早期的账号车牌固定绑定；每次首磅从云端已有启用客户中选择客户，并选定或输入实际车辆车牌。
2. **首磅前选车牌**：
   - 手机网页优先从云端代理接口获取地磅端摄像头最新识别候选（未手动选择过时自动预填并提示核对）；
   - 若地磅端未识别出候选或离线，降级为手动录入（省份简称点选 + 字母数字输入）；
   - 车牌规范化规则：去除空白与 `·`、`•`、`-`，字母转大写；校验标准中国大陆 7 位普通车牌与 8 位新能源车牌。
3. **首磅确认后锁定**：
   - 厂端扫描首磅二维码并确认后，本趟车牌锁定在 `grain_outbound_weighing.plate`，不可在回磅阶段更改；
   - 回磅按车牌自动定位待回磅记录并沿用首磅客户，防止首回磅错配。

### 1.2 称重台操作权互斥保护

1. **按 `厂区 + 地磅` 独占租约**：同一物理地磅同一时间只允许一个 `grain_outbound_scale_hold`（状态 `held` 或 `claimed`）。
2. **直接首磅扫码**：移除第 1 步固定身份核验码；在选定客户与车牌后直接生成首磅码并建立独占 `scale_hold`。
3. **首磅待扫态原地改车牌不释锁**：在 `first_qr_ready` 状态（首磅码已生成、厂端尚未扫码）修改车牌或客户时，云端在同一数据库事务内**原地更新** `grain_outbound_weighing` 与同一条 `grain_outbound_scale_hold`，保持 `status = 'held'` 与原 `expires_at` 不变，绝不先释放再重占。
4. **防误触释放**：网页切后台、锁屏、刷新或网络抖动绝不自动调用取消接口；仅在用户主动点击「取消本次过磅」并二次确认、厂端完成/终止或租约超时后释放。

---

## 2. REST API 契约

独立网页使用 `/api/v1/grain-outbound/web/*`，除 `POST /web/sessions` 外的接口均要求匿名会话 Bearer token；厂端扫码枪使用 `/api/v1/grain-outbound/handoffs/*`、`/holds/*` 与 `/factory/*`。响应统一为 `{ code, message, data }`。

### 2.1 独立网页匿名会话接口

- `POST /api/v1/grain-outbound/web/sessions`：用站点入口 key 换取短期匿名 Bearer token；这是唯一不需要 token 的网页接口，且不返回业务数据。
- `GET /web/customers`：返回启用的已有客户（`is_customer = true`），支持 `keyword` 搜索。
- `GET /web/weight`：返回会话绑定地磅的实时读数。
- `GET /web/plate-candidates`：返回地磅车牌识别候选（`ScaleClient` 代理厂端 `GET /api/weighing/plate-candidates?scale={scaleCode}`）。
- `GET /web/current?plate=`：按车牌定位新首磅、待回磅或当前占用；不返回历史。
- `GET /web/weighings/:id`：轮询当前趟状态；完成态仅会话所有者可读。
- `POST /web/weighings/first-qr`：请求体 `{ plate, partyCode }`，生成首磅码并建立地磅租约；同车牌待扫态支持原地刷新重量、客户或车牌而不延长租约。
- `POST /web/weighings/second-qr`：请求体 `{ plate }`，按首磅记录带出客户并生成回磅码。
- `DELETE /web/weighings/pending?plate=`：取消未扫码的占用。
- `GET /web/weighings/:id/print-status`、`POST /web/weighings/:id/print`、`/print-scan`、`/print-verify`：完成页手动打印与补打。
- `GET /web/history`、`POST /web/history/:id/reprint`：站点/地磅维度近期已出单补打。
- 以上 `/web/*` 接口全部要求 `Authorization: Bearer <匿名会话 token>`；厂端 `handoffs/*`、`factory/*` 仍使用二维码 token，不接受匿名会话 token。
