# 业财一体化模块 REST API 契约（V1.0）

> 遵循平台统一契约规范：前缀 `/api/v1`，响应信封 `{ "code": 0, "message": "ok", "data": ... }`，分页结构 `{ "records": [...], "total": 0, "page": 1, "pageSize": 20 }`。除登录外所有接口需携带 `Authorization: Bearer <token>`；关键写操作（创建/提交/审批/实付/红冲/核销）需携带请求头 `Idempotency-Key: <uuid>`。

---

## 1. 通用约定与业务错误码

### 1.1 关键业务错误码（HTTP 状态码 + 业务 `code`）
| 场景 | HTTP | 说明 |
|---|---|---|
| 角色互斥冲突 | `400` / `409` | 如 `CASHIER` 与 `FINANCE`、`CASHIER` 与 `BOSS` 不可兼任 |
| 审执分离越权 | `403` | 如发起人自审、审批人自付、出纳本人确认记账、非本人待办 |
| 状态机前置不满足 | `409` | 如未审批通过禁止实付、已付款禁止退回、已锁定流水禁止修改/删除 |
| 并发超付 / 超额核销 | `409` | 实付总额超过申请额，或核销额超过发票/申请单剩余可核销额 |
| 重复红冲 / 重复发票 | `409` | 同一实付流水重复红冲，或 `(invoice_code, invoice_no)` 已存在 |
| 余额不足强拦截 | `409` | 仅当 `sys_config['finance.balance_strict_check'] == 'true'` 时触发 |

---

## 2. 组织扩展与审批流接口

### 2.1 部门主管字段扩展
在现有 `/api/v1/depts`（`GET` 列表/详情、`POST`、`PUT`）请求与响应 DTO 中新增：
- `leaderUserId`: `number | null`（部门主管用户 ID，用于审批流 `DEPT_LEADER` 节点解析）

### 2.2 审批模板与流程实例（`/api/v1/workflow`）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/workflow/flows` | `finance:workflow:config` | 分页/列表查询审批模板 |
| `POST` | `/workflow/flows` | `finance:workflow:config` | 创建新审批模板（含节点列表） |
| `PUT` | `/workflow/flows/:id` | `finance:workflow:config` | 更新模板并生成新版本号或调整启用状态 |
| `PATCH` | `/workflow/flows/:id/active` | `finance:workflow:config` | 启用/停用模板 |
| `GET` | `/workflow/tasks/pending` | `finance:approvals` | 查询当前登录人的待审批任务（含 `riskContext`） |
| `GET` | `/workflow/tasks/done` | `finance:approvals` | 查询当前登录人的已审批历史 |
| `POST` | `/workflow/tasks/:id/approve` | `finance:approvals` | 审批通过（需 `Idempotency-Key`） |
| `POST` | `/workflow/tasks/:id/reject` | `finance:approvals` | 审批驳回（必填 `comment`，需 `Idempotency-Key`） |
| `GET` | `/workflow/instances/:id` | 登录即可（受单据数据权限约束） | 查询审批实例详情、节点快照与审批轨迹 |

#### `GET /api/v1/workflow/tasks/pending` 响应示例（付款审批人风控卡片）
```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "records": [
      {
        "taskId": 108,
        "instanceId": 52,
        "stepOrder": 1,
        "nodeName": "付款审批人终审",
        "bizType": "PAYMENT_REQUEST",
        "bizId": 301,
        "createdAt": "2026-12-07T09:10:00+08:00",
        "riskContext": {
          "requestNo": "PR-20261207-0008",
          "companyName": "山西汾池春酒业有限公司",
          "expenseTypeName": "包材采购",
          "partyName": "晋中包装印刷有限公司",
          "payeeBank": "工商银行晋中支行",
          "payeeAccount": "6222020500012345678",
          "applicantName": "张伟",
          "deptName": "采购部",
          "purpose": "玻璃瓶第二批货款",
          "requestAmount": "40000.00",
          "isOverBudget": true,
          "overBudgetReason": "临时追加礼盒包材 5000 套",
          "contract": {
            "contractId": 18,
            "contractNo": "HT-2026-018",
            "title": "2026年度包材采购框架合同",
            "totalAmount": "100000.00",
            "paidAmount": "40000.00",
            "paidRatio": 0.40,
            "invoicedAmount": "30000.00",
            "unbilledAmount": "10000.00"
          },
          "partyGlobal": {
            "paidAmount": "120000.00",
            "invoicedAmount": "95000.00",
            "unbilledAmount": "25000.00"
          }
        }
      }
    ],
    "total": 1,
    "page": 1,
    "pageSize": 20
  }
}
```

---

## 3. 业财主数据接口（`/api/v1/finance`）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/companies` | 业财任意读权限 | 公司主体列表 |
| `POST` / `PUT` | `/finance/companies` | `finance:master` | 新增/编辑公司主体 |
| `GET` | `/finance/expense-types` | 业财任意读权限 | 费用类型列表（含 `requireContract`, `defaultNoInvoice`） |
| `POST` / `PUT` | `/finance/expense-types` | `finance:master` | 新增/编辑费用类型 |
| `GET` | `/finance/parties` | 业财任意读权限 | 往来收款方列表（支持新增非过磅服务商到 `wb_cloud_party`） |
| `POST` | `/finance/parties` | `finance:contracts` / `finance:master` | 快捷新增收款方（自动设 `isSupplier=true`） |
| `GET` | `/finance/parties/:partyId/bank-accounts` | 业财任意读权限 | 查询收款方银行账户列表 |
| `POST` / `PUT` / `DELETE` | `/finance/parties/:partyId/bank-accounts` | `finance:contracts` / `finance:master` | 维护收款方银行账户 |

---

## 4. 资金账户与流水接口（`/api/v1/finance/bank-accounts`）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/bank-accounts` | `finance:accounts` / `finance:cashier` / `finance:reports` | 资金账户列表（支持按 `companyId`, `accountType` 筛选） |
| `POST` / `PUT` | `/finance/bank-accounts` | `finance:accounts` | 创建/编辑资金账户（含期初余额设置） |
| `POST` | `/finance/bank-accounts/:id/receipt` | `finance:accounts` | 登记手工收款（写入 `RECEIPT` 流水并增加余额，需 `Idempotency-Key`） |
| `POST` | `/finance/bank-accounts/transfer` | `finance:accounts` | 账户内部互转（原子写入 `TRANSFER_OUT` 与 `TRANSFER_IN`，需 `Idempotency-Key`） |
| `GET` | `/finance/bank-accounts/:id/txns` | `finance:accounts` / `finance:reports` | 分页查询账户明细流水 |

---

## 5. 合同与分期付款计划接口（`/api/v1/finance/contracts`）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/contracts` | `finance:contracts` | 合同列表（含累计申请/已付/已回票/欠票统计；`BIZ_STAFF` 仅个人/本部门） |
| `GET` | `/finance/contracts/:id` | `finance:contracts` | 合同详情（含分期付款计划、关联付款申请列表） |
| `POST` / `PUT` | `/finance/contracts` | `finance:contracts` | 新建/编辑合同 |
| `POST` | `/finance/contracts/:id/plans` | `finance:contracts` | 批量保存/更新合同分期付款计划 |
| `PATCH` | `/finance/contracts/:id/status` | `finance:contracts` | 变更合同状态（`ACTIVE` / `COMPLETED` / `TERMINATED`） |

---

## 6. 付款申请接口（`/api/v1/finance/payment-requests`）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/payment-requests` | `finance:requests` | 分页查询（支持按 `auditStatus`, `payStatus`, `invoiceStatus`, `contractId`, `partyId`, `isOverBudget` 筛选） |
| `GET` | `/finance/payment-requests/:id` | `finance:requests` | 申请单详情（含审批轨迹、实付流水列表、发票核销列表） |
| `POST` | `/finance/payment-requests` | `finance:requests` | 创建付款申请（默认 `DRAFT`，可传 `submitImmediately: true`；需 `Idempotency-Key`） |
| `PUT` | `/finance/payment-requests/:id` | `finance:requests` | 修改草稿 / 已驳回 / 已撤回的申请单 |
| `POST` | `/finance/payment-requests/:id/submit` | `finance:requests` | 提交或修改重提审批（开启新 `wf_instance`，需 `Idempotency-Key`） |
| `POST` | `/finance/payment-requests/:id/withdraw` | `finance:requests` | 发起人撤回审批中的申请单 |
| `PATCH` | `/finance/payment-requests/:id/invoice-required` | `finance:invoices` | 财务复核切换是否需要开票（`NOT_REQUIRED` ↔ `UNINVOICED`） |

#### `POST /api/v1/finance/payment-requests` 请求体示例
```json
{
  "companyId": 1,
  "expenseTypeId": 2,
  "contractId": 18,
  "planId": 45,
  "partyId": 9,
  "partyBankAccountId": 3,
  "amount": "40000.00",
  "purpose": "玻璃瓶第二批货款",
  "overBudgetReason": "临时追加礼盒包材 5000 套",
  "attachmentFileIds": [101, 102],
  "submitImmediately": true
}
```

---

## 7. 出纳实付、财务记账确认与红冲接口

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/cashier/queue` | `finance:cashier` | 出纳待付款队列（`auditStatus=APPROVED AND payStatus!=PAID`） |
| `POST` | `/finance/payment-requests/:id/cashier-return` | `finance:cashier` | 出纳异常退回（仅限 `payStatus=UNPAID`，必填 `reason`） |
| `POST` | `/finance/payment-records` | `finance:cashier` | 出纳录入实付流水（含 `paymentMethod`, `bankAccountId`, `amount`, `payDate`, `billNo`, `maturityDate`, `receiptFileIds`；需 `Idempotency-Key`） |
| `GET` | `/finance/payment-records` | `finance:cashier` / `finance:bookkeeping` | 实付流水台账（支持按记账状态 `bookkeepingStatus`、付款方式筛选） |
| `POST` | `/finance/payment-records/:id/confirm-bookkeeping` | `finance:bookkeeping` | 财务单笔确认记账并锁定流水（校验 `confirmedBy != cashierId`） |
| `POST` | `/finance/payment-records/:id/reverse` | `finance:bookkeeping` | 财务对已锁定流水执行红冲（生成负向 `REVERSAL` 流水，回滚余额与 `payStatus`，必填 `reason`，需 `Idempotency-Key`） |

---

## 8. 发票台账与核销接口

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/invoices` | `finance:invoices` | 发票台账分页查询 |
| `POST` / `PUT` | `/finance/invoices` | `finance:invoices` | 录入/编辑发票（防重索引 `(invoiceCode, invoiceNo)`） |
| `DELETE` | `/finance/invoices/:id` | `finance:invoices` | 软删除未核销发票（`allocatedAmount == 0` 时允许） |
| `POST` | `/finance/invoices/:id/allocations` | `finance:invoices` | 发票关联核销付款申请（支持一次传多条 `{ requestId, allocatedAmount }`，需 `Idempotency-Key`） |
| `DELETE` | `/finance/invoice-allocations/:id` | `finance:invoices` | 撤销单条核销关联并重算双边金额与状态 |
| `POST` | `/finance/payment-requests/:id/chase-invoice` | `finance:invoices` / `finance:requests` | 手动触发一次催票站内通知给经手业务员 |

---

## 9. 看板汇总、欠票报表与 Excel 导出

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| `GET` | `/finance/dashboard/summary` | `finance:reports` / `finance:approvals` | 资金账户分类余额汇总、本月支出、总欠票额、即将到期计划数 |
| `GET` | `/finance/reports/unbilled` | `finance:reports` | 欠票风控报表（支持按公司、往来方、合同、业务员维度聚合） |
| `GET` | `/finance/exports/bookkeeping` | `finance:bookkeeping` | 导出已记账确认实付明细/凭证模板 Excel（`.xlsx`） |
| `GET` | `/finance/exports/unbilled` | `finance:reports` | 导出合同执行与欠票台账 Excel（`.xlsx`） |
