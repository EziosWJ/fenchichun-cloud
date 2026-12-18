# 酒糟结算 PC Web 重构与旧过磅账号表清理规格

> 状态：已确认（2026-12-17）；覆盖 `web/` 管理后台、`server/` 后端鉴权/接口/迁移与过磅废表清理。核心账务口径沿用 [酒糟结算](grain-settlement.md)。

---

## 1. 角色边界与端分工

| 角色 / 身份 | 端分工与核心定位 | PC Web 菜单与权限范围 |
|---|---|---|
| **外部客户** (`DG_CUSTOMER`) | **仅限手机 APP**；管理后台拦截登录，后端所有内部查询/导出/建号接口返回 `403` | 无管理后台菜单；仅保留 `/grain-settlement/ledger`（本人视野）、`/proofs/:id`（本人）、`/commands`（`submit`/`withdraw`）、`/messages*` |
| **总经理** (`GM`) | **酒糟定价/调价操作仅在手机 APP 界面提供**（`grain-settlement:price`）；**收款确认（`grain-settlement:confirm`）在 APP 与 PC 端均支持** | `客户账务汇总`、`结算磅单`、`收款确认`（含 `grain-settlement:confirm` 查看凭证、确认收款与退回，隔离内部收款账户标识）、`价格查询` |
| **财务** (`FINANCE`) | **PC Web 主力对账角色**：启用初始化、账期配置、查看凭证、对账催收、按银行流水和收款账户做账导出、只读查价 | `客户账务汇总`、`结算磅单`、`收款确认`（查看凭证、备注与收款账户，无确认收款/退回按钮）、`实收流水`、`价格查询`（只读）、`启用与期初` |
| **管理员** (`ADMIN`) | 负责 `DG_CUSTOMER` 客户账号开户与绑定、系统账期及全量兜底 | 全部 7 个菜单与操作权限 |
| **自定义只读查看者** | 仅授予 `grain-settlement` 或对应只读子菜单，不授予 `audit` / `bind` | 查看所授权的汇总、磅单、凭证进度与价格查询，隔离银行流水号、内部收款账户与转账截图 |

---

## 2. 独立一级目录与 7 菜单树（一菜单一职责）

将原「业财管理 → 酒糟结算」单页升级为独立一级目录 **「酒糟结算」**（`DIR`，`sort_order = 6`，原「门卫巡更」调为 `7`、「统计分析」调为 `8`）：

| 类型 | 名称 | 路径 / 挂靠 | 组件标识 | 权限码 | 图标 | 排序 |
|---|---|---|---|---|---|---|
| `DIR` | 酒糟结算 | `/grain-settlement` | — | `grain-settlement` | `receipt-text` | 6 |
| `BUTTON` | 酒糟定价 | 挂「酒糟结算」目录（专供 APP） | — | `grain-settlement:price` | — | 1 |
| `MENU` | 客户账务汇总 | `/grain-settlement/summary` | `grain-settlement/summary/index` | `grain-settlement:summary` | `layout-dashboard` | 1 |
| `MENU` | 结算磅单 | `/grain-settlement/tickets` | `grain-settlement/tickets/index` | `grain-settlement:tickets` | `clipboard-list` | 2 |
| `MENU` | 收款确认 | `/grain-settlement/payments` | `grain-settlement/payments/index` | `grain-settlement:payments` | `clipboard-check` | 3 |
| `BUTTON` | 结算审核与核销 | 挂「收款确认」 | — | `grain-settlement:audit` | — | 1 |
| `MENU` | 实收流水 | `/grain-settlement/receipts` | `grain-settlement/receipts/index` | `grain-settlement:receipts` | `receipt-text` | 4 |
| `MENU` | 价格查询 | `/grain-settlement/prices` | `grain-settlement/prices/index` | `grain-settlement:prices` | `table-2` | 5 |
| `MENU` | 客户账号 | `/grain-settlement/accounts` | `grain-settlement/accounts/index` | `grain-settlement:accounts` | `users` | 6 |
| `BUTTON` | 客户账号绑定 | 挂「客户账号」 | — | `grain-settlement:bind` | — | 1 |
| `MENU` | 启用与期初 | `/grain-settlement/opening` | `grain-settlement/opening/index` | `grain-settlement:opening` | `sliders-horizontal` | 7 |

### 2.1 兼容性与内置角色映射

- **手机 APP 兼容**：`server/internal/auth/mobile.go` 继续以 `grain-settlement`（满足父目录或任意子菜单权限时下发）和 `grain-settlement:price` 推导 `moduleIds`，移动 APP 员工端 4 个模块零影响。
- **入口重定向**：保留前端隐藏路由 `/grain-settlement`（`SettlementEntryPage`），自动重定向至当前用户首个有权限的子菜单；若账号具有 `audit` 权限且尚未启用结算，优先跳往 `/grain-settlement/opening`。
- **内置角色默认授权**：
  - `ADMIN`：全量菜单与按钮。
  - `FINANCE`：`grain-settlement` 目录 + `summary`、`tickets`、`payments`、`grain-settlement:audit`、`receipts`、`prices`、`opening`。
  - `GM`：`grain-settlement` 目录 + `grain-settlement:price`（APP 定价） + `summary`、`tickets`、`payments`（只读）、`prices`（只读）。

---

## 3. PC Web 7 个页面职责与交互规格

### 3.1 客户账务汇总（`/grain-settlement/summary`）
- **核心职责**：按客户查看应收、待确认、结清、逾期及实际到账汇总，完成催收下钻与对账单生成。
- **页面要素**：
  - 顶部状态条（未启用提醒跳「启用与期初」、未归并临时主体酒糟单提醒跳「临时往来主体」）。
  - 6 张核心指标卡（待付应收、逾期金额、待审核凭证数、待定价车次、区间实收、总吨数），点击带参跳转对应列表页。
  - 快捷日期筛选（全部 / 近 7 天 / 本月 / 上月 / 自定义）+ 客户搜索。
  - 可排序汇总表（按逾期、待付、待确认、结清、实收、总吨数排序），点击客户/金额直接钻取 `结算磅单`；行内「对账单」打开单客户对账抽屉（支持分段小计、逐车明细、一键复制微信文本、导出 `.xlsx`）；顶栏「导出汇总 (.xlsx)」。

### 3.2 结算磅单（`/grain-settlement/tickets`）
- **核心职责**：按车次排查磅单定价、逾期及凭证归属状态。
- **页面要素**：
  - 状态筛选（全部 / 待定价 / 待付款 / 待确认 / 已结清）、`仅看逾期` 开关、厂区、客户、日期区间、车牌/磅单号搜索。
  - 筛选汇总条（车次、净重吨数、应收金额）。
  - 支持勾选同一客户的多张**待付款**（`open`）磅单生成对账单（复制与导出前均校验状态）；点击关联凭证号跳转 `/grain-settlement/payments?paymentId={id}` 自动展开审单抽屉；顶栏「导出明细 (.xlsx)」。

### 3.3 收款确认（`/grain-settlement/payments`）
- **核心职责**：与 APP 端 v2 收款确认流程完全对齐，由具备 `grain-settlement:confirm` 权限的负责人（总经理/管理员）查看客户凭证并直接确认收款或退回，财务与只读角色按权限查看凭证、备注与收款进度。
- **页面要素**：
  - 与 APP 对齐的 4 个状态分栏：`待确认`（`submitted`，具备 `confirm` 权限时默认）、`已收款`（`confirmed` 与历史 `paid`）、`已退回/撤回`（`returned` / `withdrawn`）、`全部`（同时兼容历史 URL `tab=paid/submitted/review` 参数）。
  - 支持客户、凭证号、日期区间与 `仅看磅单已变化` 筛选；存在异常变动的单据在列表行突出标记；列表展示应收总额、确认人与确认时间。
  - **大屏双栏收款确认抽屉**：
    - **左栏**：抬头汇总（客户、状态标签、应收总额、提交人/时间、确认人/时间、财务可见收款账户）、客户备注（`remark`）、退回原因（`reason`）、`dg_proof` 多图凭证网格预览（`confirm` 或 `finance` 权限可见）、历史 v1 银行流水只读兼容标签；具备 `confirm` 权限且处于 `submitted` 时显示「确认收款」（不可撤销二次确认，磅单变化时禁用）、「退回」（快捷原因 + 退回原因输入）与「下一笔待确认」。
    - **右栏**：按「业务日 + 单价」分段小计表 + 逐车磅单明细表（单行 `state === 'changed'` 整行标红并标注「已变化」）+ 基于 `dg_event` 的操作时间线。

### 3.4 实收流水（`/grain-settlement/receipts`）
- **核心职责**：专供财务/管理员按实际到账自然日、内部收款账户标识与银行流水号对账及导出。
- **页面要素**：
  - 按内部收款账户汇总卡片（笔数 + 实收总金额）。
  - 到账日期快捷筛选、内部收款账户筛选、客户筛选、银行流水号搜索。
  - 银行流水明细表（实际到账日、银行流水号、内部收款账户标识、客户、到账金额、关联凭证号[点击跳转]、对应车次与净重、确认人、确认时间）+ 顶栏「导出实收流水 (.xlsx)」。

### 3.5 价格查询（`/grain-settlement/prices` · 纯只读）
- **核心职责**：供财务核对结算单价、回应客户核价疑问，以及管理员/GM 在 PC 端只读查价。**严禁提供任何定价或调价表单/按钮**。
- **页面要素**：
  - 待定价提醒条（显示当前待定价车次与吨数，点击跳 `结算磅单?state=unpriced`）。
  - 当前生效统一价与未来预约统一价展示卡。
  - 客户当前生效价列表（客户、当前生效单价、来源标签 `专属价`/`沿用统一价`/`未定价`、生效起始日、未来预约价），支持客户搜索与 `仅看专属价` / `仅看未定价` 过滤。
  - 历史查价区（两个只读 Tab）：
    - `生效价区间`：按适用对象（统一价或任意客户）生成完整生效价时间轴并按时间倒序展示，覆盖预约未来价（待生效）、当前生效区间与全部历史区间，展示生效区间、持续天数、适用单价（元/吨）、价格类型（统一价/专属价）与状态；支持生效日期范围筛选（匹配与所选区间有交集的区间）与任意业务日按日查价（展示该对象在该业务日的生效单价、价格类型、生效起始日或未定价状态）；表格支持分页（10/15/20/50，默认 15）。计价口径与结算 SQL 一致：专属价优先，客户专属价生效后后续统一价调整不再覆盖专属价。
    - `历史调价记录`：支持适用对象（全部 / 仅统一价 / 指定客户搜索）、生效日期范围筛选与重置，通过分页接口展示完整调价记录与准确总数，不再受 200 条静默截断。

### 3.6 客户账号（`/grain-settlement/accounts`）
- **核心职责**：供管理员管理 `DG_CUSTOMER` 客户账号开户、客户绑定与内部收款账户标识。
- **页面要素**：
  - 未开户活跃客户提醒条（列出有有效酒糟出库记录但尚未绑定 APP 账号的正式客户，点击行内按钮直接打开「新建并绑定」抽屉并预填该客户）。
  - 绑定状态（全部/已绑定/未绑定）、收款账户标识、关键字筛选。
  - 客户账号列表（登录名、姓名、手机号、账号状态、绑定正式客户、内部收款账户标识、最近登录时间、绑定/修改操作）。
  - 「绑定客户」抽屉（客户选择标注已占用客户；收款账户支持从已有标识下拉选择或新建，防拼写分裂）。
  - 「新建客户账号并绑定」抽屉（页内一步创建 `DG_CUSTOMER` 账号并绑定正式客户与收款账户；打开抽屉自动生成每账号独立随机初始密码，支持重新生成与创建后复制，**无共享默认密码**）。

### 3.7 启用与期初（`/grain-settlement/opening`）
- **核心职责**：财务/管理员初始化启用结算、就地维护付款账期配置、以及启用后调整启用日与期初未结磅单。
- **页面要素**：
  - **未启用态**：前置体检（未归并临时主体酒糟单数、初始统一价/专属价状态）、就地修改付款账期（直接读写 `sys_config.grain.settlement-days`，财务与管理员可改）→ 选择启用日 → 按客户/车牌/单号筛选与按客户一键全选历史未结清磅单 → 实时已选汇总条 → 二次确认完成初始化。
  - **已启用态**：展示启用日、启用人、启用时间、最近调整记录、期初补入车次与吨数、当前账期（财务与管理员可就地修改，读写同一张 `sys_config` 表），以及期初补入磅单明细与当前结算状态（基于 `dg_opening` 保留后来作废或变化的历史单据状态标识）。
  - **调整启用日与期初**：财务与管理员启用后可点击「调整启用日与期初」修改 `dg_start.day` 并同步调整启用日前的 `dg_opening` 磅单集合；若非期初磅单已存在有效付款记录（`dg_line.active = true`），启用日禁止后调至最早有效付款业务日之后；已有有效付款记录的期初磅单在启用日未覆盖前锁定保留、禁止移出期初。

---

## 4. 后端增量接口与安全边界

沿用 `/api/v1/grain-settlement` 前缀与 `POST /commands` 核心记账状态机，增量补充如下（`DG_CUSTOMER` 全部拦截返回 `403`）：

1. **`GET /api/v1/grain-settlement/ledger`**
   - 按细粒度子菜单与按钮授权裁剪字段：仅持有对应页面权限时返回 `summary`/`tickets`/`payments`/`prices` 数据；仅当角色持有 `grain-settlement` 且未配置明确子菜单或按钮时按旧只读权限兼容。
   - 非财务角色屏蔽内部 `reverse` 撤销原因（仅财务或退回 `returned` 状态可见原因）与银行流水号；非财务员工同时屏蔽逐笔 `transfers[].received`。
   - 财务/管理员额外返回 `accounts`（已有收款账户标识列表）；管理员额外返回扩展后的 `bindings`（姓名、手机号、状态、最近登录时间）与 `unboundActiveParties`。
   - 新增 `?opening=true`（仅拥有 `audit` + 期初查看权限者可调）：直接以 `dg_opening` 关联 `wb_cloud_ticket` 返回补入历史磅单明细及状态（含作废 `void` / 变化 `changed`）；`?history=true` 在启用前后均按日期上限返回候选历史有效磅单，供初始化与调整期初勾选。`startInfo` 额外返回最近调整人/时间（`updatedBy`/`updatedAt`）与最晚可调启用日（`maxDay`）。
   - `POST /api/v1/grain-settlement/commands` 新增 `set_days`（财务/管理员直接读写 `sys_config.grain.settlement-days`，1–36500 天）与 `update_start`（财务/管理员调整已启用的 `dg_start.day` 并同步更新 `dg_opening`，拦截后调越过已有付款记录与移出已付款期初磅单）。
2. **`GET /api/v1/grain-settlement/payments/:id/events`**（仅持有 `payments` 或 `audit` 的内部查看者）：返回指定付款凭证的操作时间线（基于 `dg_event`）；非 `audit` 权限者脱敏内部撤销原因。
3. **`GET /api/v1/grain-settlement/receipts`**（仅限 `grain-settlement:audit` 且具备 `receipts` 或旧父权限兼容）：按 `from`、`to`（到账自然日）、`party`、`account`、`serial` 过滤已结清银行流水，返回明细、按账户分组汇总与累计笔数/金额。
4. **`GET /api/v1/grain-settlement/price-history`**（仅限非客户且持有 `grain-settlement:prices` 或 `grain-settlement:price` 者，与 `/ledger` 价格历史权限一致）：分页查询 `dg_price` 历史调价记录，支持 `party`（客户编码）、`scope`（`all` / `uniform` 仅统一价 / `exclusive` 仅专属价）、`from`、`to`（生效业务日区间）、`page`、`pageSize`（1–100，默认 20），返回 `records`、`total`、`page`、`pageSize` 与对应录入人；`/ledger` 的 `priceHistory` 字段保持兼容且不再截断。
5. **`POST /api/v1/grain-settlement/customer-accounts`**（仅限 `grain-settlement:bind`，必传 UUID `Idempotency-Key`）：初始密码必填（6–50 字符且 UTF-8 不超过 72 字节）；在单事务内原子创建 `sys_user`（bcrypt 密码哈希）、授予唯一 `DG_CUSTOMER` 角色并写入 `dg_customer` 绑定；用户名或客户已被占用返回 `409`；使用带域分隔的服务端 HMAC 指纹校验幂等，重放按原建号绑定快照返回；`dg_event` 仅记录最小非敏感身份摘要（严禁记录明文密码、哈希或手机号）。
6. **标准 Excel（`.xlsx`）导出接口**（复用公共 `platform/xlsx` 构建，车次/净重/单价/金额输出为带数字格式的原生数值单元格，文本单元格防公式注入，按对应页面权限拦截）：
   - `GET /api/v1/grain-settlement/exports/summary`（需汇总权限）
   - `GET /api/v1/grain-settlement/exports/tickets`（需磅单权限）
   - `GET /api/v1/grain-settlement/exports/receipts`（需 `audit` + 实收权限）
   - `GET /api/v1/grain-settlement/exports/statement`（需汇总或磅单权限，`party` 必填，显式传入 `ticketIds` 时仅允许全部处于 `open` 待付款状态的磅单，否则返回 `409`）

---

## 5. 旧酒糟过磅账号-车牌绑定表清理规范

早期为 APP/小程序过磅设计的 `grain_outbound_account`（账号-客户-车牌-厂区地磅绑定）与 `grain_outbound_admission`（固定身份核验码）已随独立免登录过磅网页 `outbound-web/`（[酒糟手机过磅规格与 API 契约](grain-outbound-mobile-spec.md)）彻底退役：

1. **后端清理**：移除 `POST /api/v1/grain-outbound/admissions/claim` 路由及 `server/internal/grainoutbound/` 中所有 `Account` / `Admission` 相关结构体、查询、旧账号过磅方法和错误类型；**保留** `grain_outbound_weighing`、`grain_outbound_scale_hold`、`wb_cloud_print_*` 上可空的 `user_id` 历史列。
2. **迁移清理**：新增 Goose schema 迁移 `00052_drop_grain_outbound_legacy_account.sql` 删除 `grain_outbound_admission` 与 `grain_outbound_account`（`Down` 迁移保留空表结构重建以保障全库回滚测试）。
3. **测试迁移**：将 `grain_outbound_*_integration_test.go` 中的 4 个集成测试改由 `CreateWebSession` + `CreateWebFirstQR` / `CreateWebSecondQR` 驱动，继续覆盖地磅占秤互斥、原地改重不续期、锁定重量校验与超时释放。
