# 菜单功能、角色体系与全端统一权限规格

> 状态：已确认（2026-12-16）；覆盖 `web/` 管理后台、`app/` 移动客户端、`server/` 后端鉴权及微信小程序彻底下线清理。

---

## 1. 设计目标与权限原则

### 1.1 单一事实源

全平台功能授权统一收口为 **「角色 → 菜单/操作权限码（`sys_menu.permission_code`）」** 单一模型：

- Web 端侧边栏、页面路由守卫、页内操作显隐，**统一从当前用户菜单与权限码派生**；移除前端 `adminOnly` 硬编码。
- APP 端工作台模块（`moduleIds`）与待办队列，**统一从当前用户权限码实时派生**；移除后端 `mobile.go` / `mobile/service.go` 中的业务角色硬编码。
- 后端 REST API 统一校验对应 `permission_code`（缺失返 `403`）；禁止仅依赖前端隐藏菜单充当鉴权。

### 1.2 仅保留的三类代码级特例

除以下三类身份隔离与内控规则外，业务鉴权与角色编码彻底解耦：

1. **`ADMIN` 超级管理员兜底**：
   - `ADMIN` 在查询可见菜单与权限码时自动包含全部启用项（`visible = 1, status = 1, deleted = 0`，排除 `BUTTON` 出现在侧边栏），所有权限校验默认放行。
   - 后台禁止停用 `ADMIN` 角色、禁止修改/缩减 `ADMIN` 的菜单与操作权限，防止管理员误操作锁死系统。
2. **`DG_CUSTOMER` 外部客户硬隔离**：
   - 仅限本人酒糟结算账单查询、转账截图查看与结算凭证提交/撤回（白名单隔离）。
   - 不下发任何内部员工菜单、内部权限码或 `moduleIds`；管理后台 Web 登录时直接拦截并引导使用客户网页端或移动 APP；后台为用户分配角色时禁止将 `DG_CUSTOMER` 与任何内部员工角色同时勾选。
3. **业财审执分离与审批流节点**：
   - 角色静态互斥：`CASHIER`（出纳）禁止与 `FINANCE`（财务）或 `GM`（总经理）同时分配给同一用户。
   - 单据同人隔离：付款申请的制单人、审批人、出纳实付人、财务记账人按既有业财规格互斥。
   - 轻量审批流（`wf_node_def`）可按角色（如 `GM`）或部门主管动态指派审批人。

---

## 2. 菜单类型与操作权限模型

扩展 `sys_menu.menu_type` 枚举为：`DIR`（目录）、`MENU`（页面）、`LINK`（外链）、`BUTTON`（操作权限）。

- `DIR`：顶层或分组导航目录；`buildMenuTree` 自动裁剪无子页面（`MENU` / `LINK`）的空目录。
- `MENU`：Web 端具体页面；一个页面对应一个 `path` 与 `component`（或仅靠 `permission_code` 控权限的页面）。
- `LINK`：外链菜单。
- `BUTTON`：细粒度操作权限（`visible = 0`、`path = NULL`、`component = NULL`、`external_url = NULL`，必须填写非空 `permission_code`），挂在所属 `MENU` 或 `DIR` 节点下。不渲染到侧边栏，但在 `/auth/permissions` 与后端鉴权中生效。

### 2.1 角色授权树联动规则（`RolesPage`）

- 树节点按类型清晰标注 `目录` / `页面` / `操作` 标签，采用非强制父子联动的精确选择状态（不再将半选父目录误存为全选）：
  - 勾选 `BUTTON`：同时选中该节点及所有祖先 `MENU` / `DIR`；
  - 勾选 `MENU`：同时选中该 `MENU` 及所有祖先 `DIR`，**不**自动勾选其下 `BUTTON`（支持页面只读授权）；
  - 取消勾选 `MENU`：同时取消该 `MENU` 及其下所有 `BUTTON`；
  - 勾选 / 取消勾选 `DIR`：全选 / 全清该 `DIR` 下所有后代节点。
- 保存角色权限时直接按所选 ID 集合落库，彻底取消旧版“物料统计自动跟随酒糟统计”的隐式联动。

---

## 3. Web 端完整菜单树与权限码（8 目录 · 56 页面 · 14 操作点）

### 3.1 固定个人入口（所有已登录内部员工默认可见，不进角色授权树）

| 页面名称 | 路由路径 | 说明 |
|---|---|---|
| 工作台 | `/dashboard` | 登录后默认首页；模块卡片按当前用户可访问菜单动态渲染 |
| 我的通知 | `/notifications`、`/notifications/:id` | 站内通知收件箱（位于「消息中心」分组） |
| 公告 | `/announcements` | 站内公告浏览（位于「消息中心」分组） |
| 个人中心 | `/account/profile` | 右上角账号下拉入口（隐藏菜单） |
| 修改密码 | `/account/change-password` | 右上角账号下拉入口（隐藏菜单） |

### 3.2 业务导航树（纳入 `sys_menu` 与角色授权树）

#### 一、系统管理（`DIR` · `/system` · `system` · `sort=1`）
| 类型 | 名称 | 路径 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `MENU` | 用户管理 | `/system/user` | `system/user/index` | `system:user` |
| `MENU` | 角色管理 | `/system/role` | `system/role/index` | `system:role` |
| `MENU` | 菜单管理 | `/system/menu` | `system/menu/index` | `system:menu` |
| `MENU` | 部门管理 | `/system/dept` | `system/dept/index` | `system:dept` |
| `MENU` | 通知管理 | `/system/notification` | `system/notification/index` | `system:notification` |
| `MENU` | 公告管理 | `/system/announcement` | `system/announcement/index` | `system:announcement` |
| `MENU` | 字典管理 | `/system/dict` | `system/dict/index` | `system:dict` |
| `MENU` | 配置管理 | `/system/config` | `system/config/index` | `system:config` |
| `MENU` | 文件管理 | `/system/file` | `system/file/index` | `system:file` |

#### 二、运维与日志（`DIR` · `/ops` · `ops` · `sort=2`）
| 类型 | 名称 | 路径 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `MENU` | 登录日志 | `/system/login-log` | `system/login-log/index` | `system:login-log` |
| `MENU` | 操作日志 | `/system/oper-log` | `system/oper-log/index` | `system:oper-log` |
| `MENU` | 服务器监控 | `/monitor/server` | `monitor/server/index` | `monitor:server` |

#### 三、原粮入厂（`DIR` · `/grain-intake` · `grain-intake` · `sort=3`）
| 类型 | 名称 | 路径 / 挂靠 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `MENU` | 流转单 | `/grain-intake/trips`（详情 `/grain-intake/trips/:id`） | `grain-intake/trips/index` | `grain-intake:trips` |
| `BUTTON` | 登记与更正 | 挂「流转单」 | — | `grain-intake:trip-edit` |
| `BUTTON` | 目测记录 | 挂「流转单」 | — | `grain-intake:visual` |
| `BUTTON` | 确认卸粮 | 挂「流转单」 | — | `grain-intake:unload` |
| `BUTTON` | 关联磅单 | 挂「流转单」 | — | `grain-intake:ticket` |
| `MENU` | 化验单 | `/laboratory/inspections` | `laboratory/inspections/index` | `laboratory:inspections` |
| `BUTTON` | 化验录入与作废 | 挂「化验单」 | — | `laboratory:inspect` |
| `MENU` | 出门证 | `/grain-intake/permits`（核验 `/grain-intake/permits/:id`） | `grain-intake/permits/index` | `grain-intake:permits` |
| `BUTTON` | 开具出门证 | 挂「出门证」 | — | `grain-intake:issue-permit` |
| `BUTTON` | 审批出门证 | 挂「出门证」 | — | `grain-intake:approve-permit` |
| `BUTTON` | 确认出厂 | 挂「出门证」 | — | `grain-intake:release` |
| `MENU` | 仓库维护 | `/grain-intake/granaries` | `grain-intake/granaries/index` | `grain-intake:granaries` |
| `BUTTON` | 编辑仓库 | 挂「仓库维护」 | — | `grain-intake:granaries:manage` |
| `MENU` | 扣减规则 | `/grain-intake/deduction-rules` | `grain-intake/deduction-rules/index` | `grain-intake:deduction-rules` |

#### 四、过磅管理（`DIR` · `/weighbridge` · `weighbridge` · `sort=4`）
| 类型 | 名称 | 路径 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `MENU` | 过磅单查询 | `/weighbridge/tickets` | `weighbridge/tickets/index` | `weighbridge:tickets` |
| `MENU` | 待回磅任务 | `/weighbridge/tasks` | `weighbridge/tasks/index` | `weighbridge:tasks` |
| `MENU` | 物料分类 | `/weighbridge/master` | `weighbridge/master/index` | `weighbridge:master` |
| `MENU` | 物料 | `/weighbridge/master/materials` | `weighbridge/master/materials` | `weighbridge:materials` |
| `MENU` | 往来主体 | `/weighbridge/master/parties`（待确认 `/weighbridge/master/parties/temporary`） | `weighbridge/master/parties` | `weighbridge:parties` |
| `MENU` | 厂区接入 | `/weighbridge/sites` | `weighbridge/sites/index` | `weighbridge:sites` |
| `MENU` | 厂云同步 | `/weighbridge/sync` | `weighbridge/sync/index` | `weighbridge:sync` |

#### 五、业财管理（`DIR` · `/finance` · `finance` · `sort=5`）
| 类型 | 名称 | 路径 / 挂靠 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `BUTTON` | 全公司单据视野 | 直挂「业财管理」目录 | — | `finance:scope:all` |
| `MENU` | 资金与欠票总览 | `/finance/dashboard` | `finance/dashboard/index` | `finance:dashboard` |
| `MENU` | 合同台账 | `/finance/contracts` | `finance/contracts/index` | `finance:contracts` |
| `MENU` | 付款申请 | `/finance/requests` | `finance/requests/index` | `finance:requests` |
| `MENU` | 审批中心 | `/finance/approvals` | `finance/approvals/index` | `finance:approvals` |
| `MENU` | 出纳待付队列 | `/finance/cashier` | `finance/cashier/index` | `finance:cashier` |
| `MENU` | 资金账户 | `/finance/accounts` | `finance/accounts/index` | `finance:accounts` |
| `MENU` | 发票与核销 | `/finance/invoices` | `finance/invoices/index` | `finance:invoices` |
| `MENU` | 记账确认与导出 | `/finance/bookkeeping` | `finance/bookkeeping/index` | `finance:bookkeeping` |
| `MENU` | 欠票风控报表 | `/finance/reports` | `finance/reports/index` | `finance:reports` |
| `MENU` | 审批流配置 | `/finance/workflow` | `finance/workflow/index` | `finance:workflow:config` |
| `MENU` | 业财基础档案 | `/finance/master` | `finance/master/index` | `finance:master` |

#### 六、酒糟结算（`DIR` · `/grain-settlement` · `grain-settlement` · `sort=6`）
| 类型 | 名称 | 路径 / 挂靠 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `BUTTON` | 酒糟定价 | 直挂「酒糟结算」目录（仅 APP 端使用） | — | `grain-settlement:price` |
| `MENU` | 客户账务汇总 | `/grain-settlement/summary` | `grain-settlement/summary/index` | `grain-settlement:summary` |
| `MENU` | 结算磅单 | `/grain-settlement/tickets` | `grain-settlement/tickets/index` | `grain-settlement:tickets` |
| `MENU` | 付款审核 | `/grain-settlement/payments` | `grain-settlement/payments/index` | `grain-settlement:payments` |
| `BUTTON` | 结算审核与核销 | 挂「付款审核」 | — | `grain-settlement:audit` |
| `MENU` | 实收流水 | `/grain-settlement/receipts` | `grain-settlement/receipts/index` | `grain-settlement:receipts` |
| `MENU` | 价格查询 | `/grain-settlement/prices` | `grain-settlement/prices/index` | `grain-settlement:prices` |
| `MENU` | 客户账号 | `/grain-settlement/accounts` | `grain-settlement/accounts/index` | `grain-settlement:accounts` |
| `BUTTON` | 客户账号绑定 | 挂「客户账号」 | — | `grain-settlement:bind` |
| `MENU` | 启用与期初 | `/grain-settlement/opening` | `grain-settlement/opening/index` | `grain-settlement:opening` |

#### 七、门卫巡更（`DIR` · `/patrol` · `patrol` · `sort=7`）
| 类型 | 名称 | 路径 / 挂靠 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `BUTTON` | 巡更打卡 | 直挂「门卫巡更」目录 | — | `patrol:punch` |
| `MENU` | 实时监控看板 | `/patrol/dashboard` | `patrol/dashboard/index` | `patrol:dashboard` |
| `MENU` | 排班与点位配置 | `/patrol/config` | `patrol/config/index` | `patrol:config` |
| `MENU` | 巡更记录与漏检 | `/patrol/records` | `patrol/records/index` | `patrol:records` |
| `MENU` | 巡检路线回放 | `/patrol/timeline` | `patrol/timeline/index` | `patrol:timeline` |

#### 八、统计分析（`DIR` · `/analytics` · `weighbridge:analytics` · `sort=8`）
| 类型 | 名称 | 路径 | 组件标识 | 权限码 |
|---|---|---|---|---|
| `MENU` | 经营总览 | `/analytics/overview` | `weighbridge/analytics/overview/index` | `weighbridge:analytics:overview` |
| `MENU` | 进出厂分析 | `/analytics/flow` | `weighbridge/analytics/flow/index` | `weighbridge:analytics:flow` |
| `MENU` | 物料分析 | `/analytics/materials` | `weighbridge/analytics/materials/index` | `weighbridge:analytics:materials` |
| `MENU` | 供收方分析 | `/analytics/parties` | `weighbridge/analytics/parties/index` | `weighbridge:analytics:parties` |
| `MENU` | 数据质量 | `/analytics/quality` | `weighbridge/analytics/quality/index` | `weighbridge:analytics:quality` |
| `MENU` | 客户对账 | `/analytics/reconciliation`（明细 `/analytics/reconciliation/detail`） | `weighbridge/analytics/statement/index` | `weighbridge:analytics:statement` |
| `MENU` | 酒糟统计 | `/distiller-grains` | `distiller-grains/index` | `distiller-grains` |
| `MENU` | 粮食统计 | `/material-stats/other` | `material-stats/other/index` | `material-stats:other` |
| `MENU` | 木片统计 | `/material-stats/wood-chips` | `material-stats/wood-chips/index` | `material-stats:wood-chips` |
| `MENU` | 酒曲统计 | `/material-stats/koji` | `material-stats/koji/index` | `material-stats:koji` |

> 说明：原 4×7 共 28 个周期菜单收口为上述 4 个单页菜单，页内通过 `?period=today|yesterday|week|last-week|month|last-month|detail` 切换周期；旧周期路径（`/distiller-grains/:period`、`/material-stats/:section/:period`）在前端路由保留兼容重定向。

---

## 4. 内置角色体系与默认权限矩阵（11 个角色）

| 角色名称 | 角色编码 | 互斥 / 隔离 | 默认菜单与操作权限（管理员可在后台调整，除 `ADMIN` 与 `DG_CUSTOMER`） |
|---|---|---|---|
| 超级管理员 | `ADMIN` | 不可停用/删权，全权限兜底 | 全部 8 个目录、56 个页面与 14 个操作点 |
| 总经理 | `GM` | 与 `CASHIER` 互斥 | 业财管理（`全公司单据视野`、资金与欠票总览、合同台账、付款申请、审批中心、欠票风控报表）；酒糟结算（`酒糟定价`[APP]、客户账务汇总、结算磅单、付款审核[只读]、价格查询）；统计分析全部 10 页；过磅管理（过磅单查询、待回磅任务） |
| 财务 | `FINANCE` | 与 `CASHIER` 互斥 | 业财管理（`全公司单据视野`、资金与欠票总览、合同台账、付款申请、发票与核销、记账确认与导出、欠票风控报表、业财基础档案）；酒糟结算（客户账务汇总、结算磅单、付款审核 + `结算审核与核销`、实收流水、价格查询、启用与期初）；统计分析全部 10 页；过磅管理（过磅单查询、待回磅任务、往来主体）；原粮入厂（扣减规则） |
| 出纳 | `CASHIER` | 与 `FINANCE`、`GM` 互斥 | 业财管理（`全公司单据视野`、付款申请、出纳待付队列、资金账户） |
| 业务员 | `BIZ_STAFF` | 默认仅本人/本部门视野 | 业财管理（合同台账、付款申请） |
| 库管员 | `STORE` | — | 原粮入厂（流转单 + `登记与更正`/`目测记录`/`确认卸粮`/`关联磅单`、化验单只读、出门证 + `开具出门证`/`审批出门证`、仓库维护 + `编辑仓库`）；过磅管理（过磅单查询、待回磅任务）；统计分析（粮食统计、木片统计、酒曲统计） |
| 化验员 | `LAB` | — | 原粮入厂（流转单只读 + `目测记录`、化验单 + `化验录入与作废`） |
| 门卫/保安 | `GUARD` | — | 原粮入厂（流转单只读、出门证 + `确认出厂`） |
| 巡更员 | `PATROL` | — | 门卫巡更（仅 `巡更打卡`，Web 侧栏不显示巡更管理页） |
| 巡更管理员 | `PATROL_ADMIN` | — | 门卫巡更（`巡更打卡` + 实时监控看板、排班与点位配置、巡更记录与漏检、巡检路线回放） |
| 酒糟客户 | `DG_CUSTOMER` | 外部客户硬隔离，禁止与内部角色同选 | 无管理后台 Web 菜单（管理后台拦截并引导至客户网页端或移动 APP）；移动 APP 及客户网页端仅查看与支付本人酒糟账单 |

> 原 `BOSS`（付款审批人）与 `DG_OWNER`（酒糟定价）合并升级为 `GM`（总经理）；默认审批流 `PAYMENT_DEFAULT`（v1）节点更新为「总经理终审」。原 `GRAIN_OUT`（酒糟出库）随小程序一并删除。内置测试账号仅保留 `admin`，不再通过种子迁移维护 `lab01`/`guard01`/`store01`。

---

## 5. 移动 APP 模块权限映射（`app/`）

`/api/v1/auth/me` 中的 `moduleIds` 仅对内部员工生成，完全由用户权限码推导：

| APP 模块 ID | 模块名称 | 所需权限码（满足条件即开放） |
|---|---|---|
| `finance-approvals` | 审批中心 | `finance:approvals` |
| `finance-requests` | 付款申请 | `finance:requests` |
| `finance-cashier` | 出纳流水 | `finance:cashier` 或 `finance:bookkeeping` |
| `finance-invoice-scan` | 扫码录票 | `finance:invoices` |
| `finance-dashboard` | 资金概览 | `finance:dashboard` 或 `finance:reports` 或 `finance:approvals` |
| `grain-intake-store` | 原粮入厂 | `grain-intake:trips` 且含（`grain-intake:trip-edit`/`unload`/`issue-permit`/`ticket` 之一） |
| `grain-intake-lab` | 原粮化验 | `grain-intake:trips` 且 `laboratory:inspections` 且 `laboratory:inspect` |
| `grain-intake-guard` | 出厂核验 | `grain-intake:permits` 且 `grain-intake:release` |
| `weighbridge-records` | 过磅单查询 | `weighbridge:tickets` |
| `grain-settlement` | 酒糟账务汇总 | `grain-settlement` |
| `grain-settlement-form` | 酒糟结算单 | `grain-settlement` |
| `grain-settlement-records` | 酒糟结算记录 | `grain-settlement` |
| `grain-settlement-pricing` | 酒糟定价 | `grain-settlement:price` |
| `material-stats-other` | 粮食统计 | `material-stats:other` |
| `material-stats-wood-chips` | 木片统计 | `material-stats:wood-chips` |
| `material-stats-koji` | 酒曲统计 | `material-stats:koji` |
| `finance-distiller-grains` | 酒糟统计 | `distiller-grains` |

首页 `grain-settlement` 待办队列由 `grain-settlement:audit` 控制（`ADMIN` 兜底）。

---

## 6. 后端接口鉴权范围

1. **已登录基础接口**（对所有已登录用户按身份开放）：
   - `/auth/me`、`/auth/menus`、`/auth/permissions`、`/auth/logout`；
   - `PUT /system/user/me/password`、`PUT /system/user/me/avatar`（亦向 `DG_CUSTOMER` 白名单开放）；
   - 个人通知（`/system/notification/page|unread-count|:id|read|read-all`）、公开/站内公告浏览、APP 个人偏好与工作台；
   - 跨模块公共只读基础接口（向已登录内部员工开放，**屏蔽 `DG_CUSTOMER`/`restricted`**）：
     - `GET /system/dept/options`、`GET /system/role/options`、`GET /system/dict/:dictCode/items`
     - `POST /system/file/upload`、`POST /system/file/upload-batch`、`GET /system/file/:id/view`、`GET /system/file/:id/download`
     - `GET /weighbridge/sites`、`GET /weighbridge/master/categories`、`GET /weighbridge/master/materials`、`GET /weighbridge/master/parties`
2. **受控业务与管理接口**（校验对应 `permission_code`，且 `ADMIN` 兜底放行）：
   - **系统与运维**：
     - 角色管理 `/system/role/*` → `system:role`（其中 `GET /system/role/page` 亦向 `finance:workflow:config` 开放）；`GET /system/menu/tree` → `system:menu` 或 `system:role`；其余 `/system/menu/*` → `system:menu`
     - 部门管理 `/system/dept/*`（除 `options`） → `system:dept`
     - `GET /system/user/page` → `system:user` / `system:dept` / `system:notification` / `finance:workflow:config`；其余用户管理 → `system:user`
     - 字典管理 `/system/dict-type/*`、`/system/dict-data/*` → `system:dict`
     - 配置管理 `/system/config/*` → `system:config`
     - 文件台账管理（分页/详情/编辑/删除/状态） → `system:file`
     - 通知管理 `GET /system/notification-admin/page`、`POST /system/notification` → `system:notification`
     - 公告管理 `GET /system/announcement/page`、`POST/PUT /system/announcement*`、`PATCH /system/announcement/:id/status` → `system:announcement`
     - 日志与监控：`/system/login-log/*` → `system:login-log`；`/system/oper-log/*` → `system:oper-log`；`/monitoring/*` → `monitor:server`
   - **过磅与统计**：
     - `POST/PUT /weighbridge/sites*` → `weighbridge:sites`；`/weighbridge/sync/receipts/*` → `weighbridge:sync`
     - `/weighbridge/tasks`、`/weighbridge/task-sync-status` → `weighbridge:tasks`
     - `/weighbridge/tickets`、`/weighbridge/ticket-totals` → `weighbridge:tickets`
     - `/weighbridge/tickets/:siteCode/:ticketNo*` → `weighbridge:tickets` 或任一统计页或 `weighbridge:analytics:statement` 或 `grain-intake:trips`
     - `/weighbridge/statements/parties*` → `weighbridge:analytics:statement`
     - `/weighbridge/analytics/overview` → `weighbridge:analytics:overview`；`/flow*` → `weighbridge:analytics:flow`；`/materials*` → `weighbridge:analytics:materials`；`/parties*` → `weighbridge:analytics:parties`；`/quality*` → `weighbridge:analytics:quality`
     - `/distiller-grains/*` → `distiller-grains`
     - `GET /material-stats` → 按 `report` 参数动态校验 `material-stats:wood-chips` / `material-stats:other` / `material-stats:koji`（若 `report=distillerGrains` 校验 `distiller-grains`；未传 `report` 需同时具备全部四项权限或 `ADMIN` 角色）
     - `/weighbridge/master/categories`（写）→ `weighbridge:master`；`/materials`（写）→ `weighbridge:materials`；`/parties`（写）与 `/temporary-parties*` → `weighbridge:parties`
   - **酒糟结算**：
     - `GET /grain-settlement/ledger` → `DG_CUSTOMER` 本人或具有任一酒糟结算菜单权限（`history=true` 与 `opening=true` 仅允许 `grain-settlement:audit`）
     - `GET /grain-settlement/proofs/:id` → `DG_CUSTOMER` 本人或具有 `grain-settlement:audit`
     - `GET /grain-settlement/payments/:id/events` → 具有任一酒糟结算菜单权限（非 `grain-settlement:audit` 隐藏内部撤销原因）
     - `GET /grain-settlement/receipts` → 具有 `grain-settlement:audit`
     - `POST /grain-settlement/customer-accounts` → 具有 `grain-settlement:bind`
     - `GET /grain-settlement/exports/{summary,tickets,statement}` → 具有任一酒糟结算菜单权限；`GET /grain-settlement/exports/receipts` → 具有 `grain-settlement:audit`
     - `POST /grain-settlement/commands`：按 `action` 对应 `grain-settlement:price`（`price`）、`grain-settlement:audit`（`start`/`review`/`return`/`confirm`/`reverse`）、`grain-settlement:bind`（`bind`）、`DG_CUSTOMER`（`submit`/`withdraw`）
   - **门卫巡更**：
     - `GET /patrol/sites` → `patrol:dashboard` / `patrol:config` / `patrol:records` / `patrol:timeline` / `patrol:punch`
     - `GET /patrol/dashboard` → `patrol:dashboard`
     - `GET /patrol/points` → `patrol:config` / `patrol:dashboard` / `patrol:records` / `patrol:timeline`
     - 点位写操作、计划与排班模板全部接口 → `patrol:config`
     - `GET /patrol/records`、`GET /patrol/stats/summary` → `patrol:records` / `patrol:dashboard`
     - `GET /patrol/records/export`、`GET /patrol/stats/missed` → `patrol:records`
     - `GET /patrol/routes/timeline` → `patrol:timeline`
     - `GET /patrol/operators` → `patrol:dashboard` / `patrol:config` / `patrol:records` / `patrol:timeline`（成员按拥有 `patrol:punch`/`patrol:records`/`ADMIN` 过滤）
     - `POST /patrol/records`、`GET /patrol/my/records`、`POST /patrol/photos` → `patrol:punch`
     - `GET /patrol/photos/:fileId` → `patrol:punch` / `patrol:dashboard` / `patrol:records` / `patrol:timeline`
   - **业财与原粮**：沿用既有 `permission_code` 鉴权（全模块统一补齐 `ADMIN` 兜底）；`finance` 全局视野由 `finance:scope:all` 控制；催票站内提醒按 `finance:invoices`/`finance:bookkeeping` 查找财务人员。
3. **非员工登录态专用接口**（保留原有独立凭证边界）：
   - 厂云同步上传/对账（`/weighbridge/sync/*`、`/grain-intake/sync/*`）、厂端扫码枪/打印（`/grain-outbound/handoffs/*`、`/holds/*`、`/factory/*`）、酒糟过磅独立免登录网页（`/grain-outbound/web/*`）。（旧 `/grain-outbound/admissions/*` 已随核验码下线移除。）

---

## 7. 微信小程序彻底删除范围

彻底删除以下微信小程序遗留资产（**严禁影响 `outbound-web/` 独立网页与厂端接口**）：

1. 仓库目录 `miniprogram/`、`.github/workflows/miniprogram.yml`、`Taskfile.yml` 中 `miniprogram:*` 任务，以及 `README.md` / `CONTEXT.md` 中对 `miniprogram/` 的维护入口。
2. 后端 `server/internal/miniprogram/` 包及其在 `server/cmd/api/main.go`、`server/internal/app/app.go` 中的挂载。
3. 后端 `server/internal/grainoutbound/` 中仅服务旧员工账号登录态的 `/api/v1/grain-outbound/*` 路由（`Register(authenticated)`）与 `GRAIN_OUT` 角色校验；完整保留 `RegisterWeb`（`/api/v1/grain-outbound/web/*`）与 `RegisterFactory`。
4. Web 端 `AppLayout.tsx` 中 `GRAIN_OUT` 拦截与“请使用微信小程序”提示页（替换为 `DG_CUSTOMER` 拦截提示）。
