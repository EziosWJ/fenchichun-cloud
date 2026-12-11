# 山西汾池春酒业 · 轻量级业财一体化（V1.0）规格说明书

> 本文档为「山西汾池春酒业」轻量级业财一体化模块（合同 + 轻量审批流 + 资金出纳 + 发票核销 + 移动端 App）的唯一业务与技术设计基线（SSOT）。相关接口契约见 [业财一体化 API 契约](finance-integration-api.md)，领域术语见 [CONTEXT.md](../../CONTEXT.md#业财一体化)。

---

## 1. 业务背景与 V1.0 边界约束

### 1.1 业务目标与核心闭环
针对中型产销一体白酒制造企业存在大量包材采购、原粮采购、物流运费及市场推广费用的业务特点，打通「业务申请」与「财务记账」，实现以下完整闭环与税务风控：

```text
合同台账 → 分期付款计划 → 付款申请（含无合同支出） → 轻量可配置审批流 → 出纳实付（活期/现金/承兑汇票） → 发票核销与财务记账确认
```

系统支持多公司主体（预留 `company_id`），兼容银行转账、现金及**银行承兑汇票**付款方式。付款审批人可在审批时实时查看合同进度与欠票风险。

### 1.2 V1.0 明确边界（防过度设计）
1. **不做复式记账总账**：不引入会计科目借贷分录引擎，财务核销及记账确认后支持导出规范的实付明细/记账凭证模板 Excel。
2. **不做银企直连与税局直连**：出纳在网银打款后手工录入实付流水并上传银行回单；发票通过手工录入或 App 扫描增值税发票二维码本地解析预填 + 影像上传完成建档。
3. **不引入重型 BPMN 引擎**：不引入 Flowable/Activiti 等第三方引擎，采用自研轻量 4 表审批流与业务状态机解耦。
4. **支持无合同支出**：按费用类型动态决定是否必填关联合同，水电、零星运费、税费社保、小额差旅等可直接发起无合同付款申请。

---

## 2. 角色权限、审执分离与数据权限

### 2.1 角色定义与职责矩阵

| 角色代码 | 角色名称 | 数据权限 | 允许核心操作 | 明确禁止（服务端硬拦截） |
|---|---|---|---|---|
| `BIZ_STAFF` | 业务员 | 个人创建 / 本部门 | 建合同、设分期付款计划、发起付款申请、撤回/重提、上传回票附件、发起催票 | 审批、修改审批状态、录入实付、指定付款银行账户、确认记账、红冲 |
| `BOSS` | 付款审批人 | 全局 | 查看资金支出与欠票风控汇总、审批/驳回待办任务（含风控上下文卡片） | 录入出纳实付、确认记账、审批本人发起的申请 |
| `CASHIER` | 出纳 | 全局 | 维护资金账户（期初/收款/互转）、处理 `APPROVED` 待付款队列、录入实付流水、上传银行回单、退回未付款异常单 | 审批、修改申请单金额、确认记账、修改或删除已记账锁定流水 |
| `FINANCE` | 财务/会计 | 全局 | 发票录入与核销、复核调整“无需开票”、确认记账（锁定实付流水）、执行红冲、导出对账与凭证 Excel | 录入出纳实付、修改资金账户余额、审批（除非流程显式配置财务初审节点） |
| `ADMIN` | 系统管理员 | 全局 | 系统参数、审批模板、组织架构与角色分配（受互斥规则约束） | — |

> 注：`FINANCE` 沿用仓库现有内置角色编码，在迁移种子中补充业财菜单与接口权限码；`BIZ_STAFF`、`BOSS`、`CASHIER` 为新增内置业务角色。

### 2.2 双重审执分离防线
遵循“审执分离、管钱不管账”原则，采用**静态角色互斥 + 动态单据同人隔离**双重防线：

1. **静态 RBAC 赋权互斥**（在 `usermgmt.AssignUserRoles` 及用户创建/更新赋权处硬校验）：
   - `CASHIER` 与 `FINANCE` 互斥，禁止同一用户同时持有。
   - `CASHIER` 与 `BOSS` 互斥，禁止同一用户同时持有。
   - `ADMIN` 角色仅用于系统运维，不触发上述业务互斥拦截，但仍受单据层同人隔离校验约束。
2. **动态单据同人隔离**（在各核心写操作 Service 事务内硬校验）：
   - **审批操作**：`task.assignee_id == currentUser.ID` 且 `request.applicant_id != currentUser.ID`（禁止自申自审）。
   - **出纳实付**：`cashier_id != request.applicant_id` 且操作人不得为本单当前审批实例的已通过审批人。
   - **财务确认记账**：`confirmed_by != record.cashier_id`（严禁同一人既出纳实付又财务确认记账）。

### 2.3 组织架构扩展
- 为支撑审批流动态解析“部门主管”，在现有 `sys_dept` 表增加 `leader_user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL`，保留原有文本字段 `leader` 做展示兼容。

---

## 3. 核心数据模型与 PostgreSQL 表设计

### 3.1 实体关系概览

```mermaid
erDiagram
    fin_company ||--o{ fin_bank_account : owns
    fin_company ||--o{ fin_contract : owns
    fin_company ||--o{ fin_payment_request : owns
    fin_company ||--o{ fin_invoice : owns

    wb_cloud_party ||--o{ fin_party_bank_account : has
    wb_cloud_party ||--o{ fin_contract : counterparty
    wb_cloud_party ||--o{ fin_payment_request : payee
    wb_cloud_party ||--o{ fin_invoice : seller

    fin_expense_type ||--o{ fin_payment_request : classifies
    fin_contract ||--o{ fin_payment_plan : schedules
    fin_contract ||--o{ fin_payment_request : optional_ref
    fin_payment_plan ||--o{ fin_payment_request : optional_ref

    fin_payment_request ||--o{ fin_payment_record : paid_by
    fin_bank_account ||--o{ fin_payment_record : pays_from
    fin_bank_account ||--o{ fin_account_txn : ledger

    fin_payment_request ||--o{ fin_invoice_allocation : matched_by
    fin_invoice ||--o{ fin_invoice_allocation : allocates_to

    wf_flow_def ||--o{ wf_node_def : defines
    wf_flow_def ||--o{ wf_instance : instantiates
    wf_instance ||--o{ wf_task : assigns
```

### 3.2 主数据复用与精度约定
- **公司主体**：新增轻量主表 `fin_company`，预置默认主公司「山西汾池春酒业有限公司」（`id = 1`），后续所有业务单据均携带 `company_id`。
- **收款方/供应商**：复用现有 `wb_cloud_party` 主数据。非过磅类的包材、广告、物流、咨询服务商在录入 `wb_cloud_party` 时默认勾选 `is_supplier = TRUE`（满足既有 `ck_wb_cloud_party_roles` 约束且不破坏过磅厂云同步）。新增子表 `fin_party_bank_account` 管理往来方的多套收款开户行与账号；付款申请创建与重提时固化收款方名称、开户行、账号快照，避免主数据变更篡改历史单据。
- **金额精度与软删除**：所有金额字段统一使用 `NUMERIC(14,2)`（单位：元）；业务表沿用仓库标准审计字段（`create_time`, `update_time`, `create_by`, `update_by`, `deleted SMALLINT NOT NULL DEFAULT 0`）。

### 3.3 审批流核心 4 表（`wf_*`）

1. **`wf_flow_def`**（审批模板表）
   - 核心字段：`id`, `flow_code VARCHAR(64)`, `flow_name VARCHAR(120)`, `biz_type VARCHAR(40)`（如 `PAYMENT_REQUEST`）, `version INTEGER NOT NULL DEFAULT 1`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`, `match_condition JSONB NOT NULL DEFAULT '{}'`（支持 `min_amount`, `max_amount`, `expense_type_codes`, `company_ids`）, `priority INTEGER NOT NULL DEFAULT 100`。
   - 约束：`UNIQUE (flow_code, version)`。
2. **`wf_node_def`**（审批节点定义表）
   - 核心字段：`id`, `flow_def_id BIGINT REFERENCES wf_flow_def(id) ON DELETE CASCADE`, `step_order INTEGER NOT NULL`, `node_name VARCHAR(100) NOT NULL`, `approver_type VARCHAR(20) NOT NULL`（`USER` / `DEPT_LEADER` / `ROLE`）, `approver_ref_id BIGINT`（`USER` 或 `ROLE` 对应 ID；`DEPT_LEADER` 为 `NULL`）, `approve_mode VARCHAR(10) NOT NULL DEFAULT 'OR'`（`OR` 或签 / `AND` 会签）。
   - 约束：`CHECK (approver_type IN ('USER','DEPT_LEADER','ROLE'))`、`CHECK (approve_mode IN ('OR','AND'))`、`UNIQUE (flow_def_id, step_order)`。
3. **`wf_instance`**（审批实例表）
   - 核心字段：`id`, `flow_def_id BIGINT REFERENCES wf_flow_def(id)`, `flow_version INTEGER NOT NULL`, `biz_type VARCHAR(40) NOT NULL`, `biz_id BIGINT NOT NULL`, `applicant_id BIGINT NOT NULL REFERENCES sys_user(id)`, `current_step INTEGER NOT NULL DEFAULT 1`, `status VARCHAR(20) NOT NULL`（`RUNNING` / `APPROVED` / `REJECTED` / `WITHDRAWN`）, `node_snapshot JSONB NOT NULL`（发起时固化全部节点配置，确保修改模板不影响在途实例）, `finished_at TIMESTAMPTZ`。
   - 索引：`INDEX idx_wf_instance_biz ON wf_instance(biz_type, biz_id)`。
4. **`wf_task`**（审批待办与历史记录表）
   - 核心字段：`id`, `instance_id BIGINT NOT NULL REFERENCES wf_instance(id) ON DELETE CASCADE`, `step_order INTEGER NOT NULL`, `node_name VARCHAR(100) NOT NULL`, `assignee_id BIGINT NOT NULL REFERENCES sys_user(id)`, `status VARCHAR(20) NOT NULL`（`PENDING` / `APPROVED` / `REJECTED` / `CANCELLED`）, `comment VARCHAR(500) NOT NULL DEFAULT ''`, `acted_at TIMESTAMPTZ`。
   - 索引：`INDEX idx_wf_task_assignee_status ON wf_task(assignee_id, status)`。

### 3.4 业财核心 12 表（`fin_*`）

1. **`fin_company`**（公司主体）：`id`, `code VARCHAR(40) UNIQUE`, `name VARCHAR(200)`, `tax_no VARCHAR(64)`, `is_default BOOLEAN`, `status SMALLINT`。
2. **`fin_party_bank_account`**（往来方收款账户）：`id`, `party_id BIGINT REFERENCES wb_cloud_party(id)`, `account_name VARCHAR(200)`, `bank_name VARCHAR(200)`, `bank_account_no VARCHAR(80)`, `is_default BOOLEAN`, `status SMALLINT`。部分唯一索引 `UNIQUE (party_id) WHERE is_default = TRUE AND deleted = 0`。
3. **`fin_expense_type`**（费用类型配置）：`id`, `code VARCHAR(50) UNIQUE`, `name VARCHAR(100)`, `require_contract BOOLEAN NOT NULL DEFAULT FALSE`, `default_no_invoice BOOLEAN NOT NULL DEFAULT FALSE`, `sort_order INTEGER`, `enabled BOOLEAN`。
4. **`fin_bank_account`**（企业资金账户）：`id`, `company_id BIGINT REFERENCES fin_company(id)`, `account_name VARCHAR(120)`, `account_no VARCHAR(80) NOT NULL DEFAULT ''`, `bank_name VARCHAR(150) NOT NULL DEFAULT ''`, `account_type VARCHAR(20) NOT NULL`（`BANK_CURRENT` 银行活期户 / `CASH` 现金户 / `ACCEPTANCE_BILL` 承兑票据户）, `opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0`, `current_balance NUMERIC(14,2) NOT NULL DEFAULT 0`, `status SMALLINT NOT NULL DEFAULT 1`。
   - 约束：`CHECK (account_type IN ('BANK_CURRENT','CASH','ACCEPTANCE_BILL'))`。
5. **`fin_account_txn`**（资金账户明细流水）：`id`, `company_id`, `bank_account_id BIGINT REFERENCES fin_bank_account(id)`, `txn_type VARCHAR(20) NOT NULL`（`OPENING` 期初 / `PAYMENT` 付款 / `REVERSAL` 红冲回滚 / `RECEIPT` 手工收款 / `TRANSFER_IN` 互转入 / `TRANSFER_OUT` 互转出）, `amount NUMERIC(14,2) NOT NULL`（入账正数、出账负数）, `balance_after NUMERIC(14,2) NOT NULL`, `ref_type VARCHAR(40)`, `ref_id BIGINT`, `biz_date DATE NOT NULL`, `operator_id BIGINT REFERENCES sys_user(id)`, `remark VARCHAR(500) NOT NULL DEFAULT ''`。
6. **`fin_contract`**（合同台账）：`id`, `company_id`, `contract_no VARCHAR(64) UNIQUE`, `title VARCHAR(200) NOT NULL`, `party_id BIGINT NOT NULL REFERENCES wb_cloud_party(id)`, `dept_id BIGINT REFERENCES sys_dept(id)`, `owner_id BIGINT NOT NULL REFERENCES sys_user(id)`, `total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount > 0)`, `signed_date DATE`, `start_date DATE`, `end_date DATE`, `status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'`（`ACTIVE` / `COMPLETED` / `TERMINATED`）, `attachment_file_ids JSONB NOT NULL DEFAULT '[]'`, `remark TEXT`。
7. **`fin_payment_plan`**（分期付款计划）：`id`, `contract_id BIGINT NOT NULL REFERENCES fin_contract(id) ON DELETE CASCADE`, `stage_name VARCHAR(100) NOT NULL`, `plan_amount NUMERIC(14,2) NOT NULL CHECK (plan_amount > 0)`, `due_date DATE NOT NULL`, `sort_order INTEGER NOT NULL DEFAULT 0`, `remark VARCHAR(500) NOT NULL DEFAULT ''`。
8. **`fin_payment_request`**（付款申请）：
   - `id`, `company_id`, `request_no VARCHAR(64) UNIQUE`, `expense_type_id BIGINT NOT NULL REFERENCES fin_expense_type(id)`, `contract_id BIGINT REFERENCES fin_contract(id)`, `plan_id BIGINT REFERENCES fin_payment_plan(id)`（可选 N:1）, `party_id BIGINT NOT NULL REFERENCES wb_cloud_party(id)`, `payee_name_snapshot VARCHAR(200) NOT NULL`, `payee_bank_snapshot VARCHAR(200) NOT NULL DEFAULT ''`, `payee_account_snapshot VARCHAR(80) NOT NULL DEFAULT ''`
   - 金额与预警：`amount NUMERIC(14,2) NOT NULL CHECK (amount > 0)`, `paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0`, `invoiced_amount NUMERIC(14,2) NOT NULL DEFAULT 0`, `is_over_budget BOOLEAN NOT NULL DEFAULT FALSE`, `over_budget_reason VARCHAR(500) NOT NULL DEFAULT ''`
   - 三态字段：`audit_status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'`, `pay_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID'`, `invoice_status VARCHAR(20) NOT NULL DEFAULT 'UNINVOICED'`
   - 流程与归属：`applicant_id BIGINT NOT NULL REFERENCES sys_user(id)`, `dept_id BIGINT REFERENCES sys_dept(id)`, `current_instance_id BIGINT REFERENCES wf_instance(id)`, `purpose VARCHAR(500) NOT NULL`, `attachment_file_ids JSONB NOT NULL DEFAULT '[]'`, `idempotency_key VARCHAR(64) UNIQUE`。
   - 约束：
     - `CHECK (audit_status IN ('DRAFT','PENDING','APPROVED','REJECTED','WITHDRAWN'))`
     - `CHECK (pay_status IN ('UNPAID','PARTIAL_PAID','PAID'))`
     - `CHECK (invoice_status IN ('UNINVOICED','PARTIAL_INVOICED','INVOICED','NOT_REQUIRED'))`
     - `CHECK (paid_amount >= 0 AND invoiced_amount >= 0)`
9. **`fin_payment_record`**（出纳实付流水）：
   - `id`, `request_id BIGINT NOT NULL REFERENCES fin_payment_request(id)`, `company_id`, `bank_account_id BIGINT NOT NULL REFERENCES fin_bank_account(id)`, `record_type VARCHAR(20) NOT NULL DEFAULT 'PAYMENT'`（`PAYMENT` / `REVERSAL`）, `reversal_of_id BIGINT REFERENCES fin_payment_record(id)`
   - 付款要素：`payment_method VARCHAR(20) NOT NULL`（`BANK_TRANSFER` / `CASH` / `ACCEPTANCE_BILL`）, `amount NUMERIC(14,2) NOT NULL`（正常 `> 0`，红冲 `< 0`）, `pay_date DATE NOT NULL`, `bill_no VARCHAR(100) NOT NULL DEFAULT ''`, `maturity_date DATE`, `receipt_file_ids JSONB NOT NULL DEFAULT '[]'`, `remark VARCHAR(500) NOT NULL DEFAULT ''`
   - 记账锁定与幂等：`cashier_id BIGINT NOT NULL REFERENCES sys_user(id)`, `bookkeeping_status VARCHAR(20) NOT NULL DEFAULT 'UNCONFIRMED'`（`UNCONFIRMED` / `CONFIRMED`）, `confirmed_by BIGINT REFERENCES sys_user(id)`, `confirmed_at TIMESTAMPTZ`, `idempotency_key VARCHAR(64) UNIQUE`。
   - 部分唯一索引：`UNIQUE (reversal_of_id) WHERE record_type = 'REVERSAL' AND deleted = 0`（防止同一笔实付被重复红冲）。
10. **`fin_invoice`**（发票台账）：
    - `id`, `company_id`, `invoice_code VARCHAR(32) NOT NULL DEFAULT ''`（数电票为空串）, `invoice_no VARCHAR(32) NOT NULL`, `invoice_type VARCHAR(30) NOT NULL`（`VAT_SPECIAL` 专票 / `VAT_NORMAL` 普票 / `VAT_DIGITAL_SPECIAL` 数电专票 / `VAT_DIGITAL_NORMAL` 数电普票 / `OTHER`）, `seller_party_id BIGINT REFERENCES wb_cloud_party(id)`, `seller_name VARCHAR(200) NOT NULL`, `seller_tax_no VARCHAR(64) NOT NULL DEFAULT ''`, `invoice_date DATE NOT NULL`, `amount_excl_tax NUMERIC(14,2) NOT NULL`, `tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0`, `total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount > 0)`, `allocated_amount NUMERIC(14,2) NOT NULL DEFAULT 0`, `file_ids JSONB NOT NULL DEFAULT '[]'`, `remark VARCHAR(500) NOT NULL DEFAULT ''`。
    - 防重部分唯一索引：`UNIQUE (invoice_code, invoice_no) WHERE deleted = 0`。
    - 约束：`CHECK (allocated_amount >= 0 AND allocated_amount <= total_amount)`。
11. **`fin_invoice_allocation`**（发票多对多核销关联表）：
    - `id`, `invoice_id BIGINT NOT NULL REFERENCES fin_invoice(id)`, `request_id BIGINT NOT NULL REFERENCES fin_payment_request(id)`, `allocated_amount NUMERIC(14,2) NOT NULL CHECK (allocated_amount > 0)`, `operator_id BIGINT NOT NULL REFERENCES sys_user(id)`, `remark VARCHAR(300) NOT NULL DEFAULT ''`。
12. **`fin_reminder_log`**（提醒幂等日志）：
    - `id`, `reminder_type VARCHAR(30) NOT NULL`（`PLAN_DUE` / `INVOICE_CHASE`）, `biz_id BIGINT NOT NULL`, `target_user_id BIGINT NOT NULL`, `trigger_date DATE NOT NULL`, `notification_id BIGINT`。
    - 幂等唯一索引：`UNIQUE (reminder_type, biz_id, target_user_id, trigger_date)`。

---

## 4. 三态分离状态机与核心财务不变量

### 4.1 三态分离流转图

```mermaid
stateDiagram-v2
    direction LR
    state "1. 审批状态 (audit_status)" as Audit {
        [*] --> DRAFT
        DRAFT --> PENDING : 提交审批
        PENDING --> APPROVED : 终审通过
        PENDING --> REJECTED : 审批驳回
        PENDING --> WITHDRAWN : 发起人撤回
        APPROVED --> REJECTED : 出纳异常退回(仅UNPAID)
        REJECTED --> PENDING : 修改重提(新wf_instance)
        WITHDRAWN --> PENDING : 修改重提(新wf_instance)
    }

    state "2. 付款状态 (pay_status)" as Pay {
        [*] --> UNPAID
        UNPAID --> PARTIAL_PAID : 实付净额 > 0 且 < 申请额
        PARTIAL_PAID --> PAID : 实付净额 >= 申请额
        UNPAID --> PAID : 一次付清
        PAID --> PARTIAL_PAID : 财务红冲部分流水
        PARTIAL_PAID --> UNPAID : 财务红冲全部流水
    }

    state "3. 发票状态 (invoice_status)" as Inv {
        [*] --> UNINVOICED
        [*] --> NOT_REQUIRED : 费用类型默认或财务复核
        UNINVOICED --> PARTIAL_INVOICED : 核销总额 > 0 且 < 申请额
        PARTIAL_INVOICED --> INVOICED : 核销总额 >= 申请额
        UNINVOICED --> INVOICED : 一次核销齐
        INVOICED --> PARTIAL_INVOICED : 撤销核销
        PARTIAL_INVOICED --> UNINVOICED : 撤销全部核销
    }
```

### 4.2 关键业务规则与并发控制
1. **并发锁与防超付**：出纳录入实付时，事务内必须使用 `SELECT ... FOR UPDATE` 锁定 `fin_payment_request` 与 `fin_bank_account` 行，校验 `audit_status == 'APPROVED'` 且 `paid_amount + record.amount <= request.amount`。
2. **账户分类与余额策略**：
   - 银行活期户（`BANK_CURRENT`）与现金户（`CASH`）扣减余额；若扣减后 `< 0`，当 `sys_config['finance.balance_strict_check'] == 'true'` 时硬拦截，默认 `'false'` 时允许提交并在返回中带 `balanceWarning: true`。
   - 承兑票据户（`ACCEPTANCE_BILL`）记录票据号 `bill_no` 与到期日 `maturity_date`（当 `payment_method == 'ACCEPTANCE_BILL'` 时必填），**不阻断扣减**，且绝不扣减活期现金户余额。
3. **出纳异常退回**：仅当 `audit_status == 'APPROVED'` 且 `pay_status == 'UNPAID'` 时，出纳可执行退回并填写原因，状态回退为 `REJECTED`，由业务员修改重提。
4. **单笔确认记账与强制红冲**：
   - 财务点击「确认记账」按单笔 `fin_payment_record` 锁定（`bookkeeping_status = 'CONFIRMED'`, `confirmed_at = NOW()`）。
   - 已锁定流水严禁任何修改、删除或普通作废；纠错唯一路径为财务发起**红冲**（`ReversePaymentRecord`），系统原子生成 `record_type = 'REVERSAL'`、`reversal_of_id = 原流水ID`、`amount = -原金额` 的负向流水（直接置为 `CONFIRMED`），同时插入正向 `fin_account_txn` 回滚账户余额，并重算申请单 `paid_amount` 与 `pay_status`。
5. **超合同/超计划预警**：`PaymentRequest` 与 `PaymentPlan` 为 N:1（可选）；提交时若关联了合同/计划且 `合同累计有效申请额(含审批中与已通过) > contract.total_amount` 或 `计划累计有效申请额 > plan.plan_amount`，置 `is_over_budget = TRUE` 并强制填写 `over_budget_reason`，在申请单与付款审批人的风控卡片显著标红“超额预警”。

---

## 5. 轻量级 4 表审批流与付款审批人风控卡片

### 5.1 模板匹配与流转规则
- 发起审批时按 `biz_type` 查询 `is_active = TRUE` 模板，按 `priority ASC, version DESC` 匹配 `match_condition`（金额区间、费用类型、公司主体）。
- 节点解析支持：`USER`（指定用户）、`DEPT_LEADER`（取申请人所属部门 `sys_dept.leader_user_id`，为空则阻断提交并提示配置部门主管）、`ROLE`（取该角色下全部启用用户）。
- 多人节点支持 `OR`（或签：一人通过即进入下一步，其余待办置 `CANCELLED`）与 `AND`（会签：全部人通过才进入下一步；任一人驳回则整个实例立即结束为 `REJECTED`）。
- V1.0 种子默认预置 1 套全量匹配模板「付款申请-付款审批人单级审批」（节点 1：「付款审批人终审」，`ROLE = BOSS`），后续可在 Web 端零代码扩展多级分支。

### 5.2 付款审批人风控卡片的上下文口径
待办任务接口返回 `riskContext` 聚合对象，包含：
- **基础摘要**：申请单号、申请金额、费用类型、收款方名称、收款账户快照、发起人/部门、申请事由、是否超额及超额说明。
- **合同维度（关联合同时）**：
  - `contractTotalAmount`：合同总额
  - `contractPaidAmount`：合同下全部关联申请单的累计实付净额
  - `contractPaidRatio`：`contractPaidAmount / contractTotalAmount`
  - `contractInvoicedAmount`：合同下全部关联申请单的累计已回票额
  - `contractUnbilledAmount`：`max(0, contractPaidAmount - contractInvoicedAmount)`（**当前欠票额**）
- **收款方全局维度（含无合同支出）**：
  - `partyPaidAmount`：该收款方在当前公司主体下的累计实付净额
  - `partyInvoicedAmount`：该收款方在当前公司主体下的累计已核销发票额
  - `partyUnbilledAmount`：`max(0, partyPaidAmount - partyInvoicedAmount)`（**往来方累计欠票额**）

---

## 6. 发票管理、核销与 App 本地扫码解析规范

### 6.1 核销与“无需开票”规则
- **多对多核销**：通过 `fin_invoice_allocation` 支持“一票核多笔申请”与“一笔申请核多张发票”，核销金额口径为**价税合计**（`total_amount`），同时保留 `amount_excl_tax` 与 `tax_amount` 供财务对账导出。
- **并发校验**：核销事务内同时锁定 `fin_invoice` 与 `fin_payment_request`，保证 `invoice.allocated_amount <= invoice.total_amount` 且 `request.invoiced_amount <= request.amount`。
- **无需开票**：新建申请时若费用类型 `default_no_invoice = TRUE`，初始 `invoice_status = 'NOT_REQUIRED'`；财务人员可通过专用复核接口在 `NOT_REQUIRED` 与 `UNINVOICED` 之间调整（仅限尚未产生有效核销记录时）。

### 6.2 增值税发票二维码本地解析规范（App 端）
国内增值税纸质/电子/数电发票左上角二维码通常为逗号分隔字符串，格式示例：
`01,04,014002300111,12345678,1000.00,20261120,12345678901234567890,ABCD,`

本地解析器 `invoiceQrParser.ts` 按以下规则容错解析并预填表单：
1. 按 `,` 拆分字段：
   - 索引 `[1]` 发票种类代码：`01`/`02`/`03` 映射为 `VAT_SPECIAL`（专票）；`04`/`10`/`11` 映射为 `VAT_NORMAL`（普票）；`31` 映射为 `VAT_DIGITAL_SPECIAL`；`32` 映射为 `VAT_DIGITAL_NORMAL`（数电普票）。
   - 索引 `[2]` 发票代码：非空则填入 `invoiceCode`；数电票通常为空串 `""`。
   - 索引 `[3]` 发票号码：填入 `invoiceNo`（8 位或 20 位数字）。
   - 索引 `[4]` 金额（不含税金额）：填入 `amountExclTax`，价税合计 `totalAmount` 由用户按票面填写。
   - 索引 `[5]` 开票日期：`YYYYMMDD` 格式化为 `YYYY-MM-DD` 填入 `invoiceDate`。
2. 解析失败或非标准格式时降级提示“未识别标准发票二维码，请手动录入并拍照上传附件”，绝不阻塞业务录入。

摄像头、HID 与粘贴的录入交互、换票规则及验收见 [App 发票二维码摄像头扫码规格](invoice-camera-scan-spec.md)。

---

## 7. 自动提醒机制与系统配置

### 7.1 `sys_config` 参数
| 配置键 | 默认值 | 说明 |
|---|---|---|
| `finance.balance_strict_check` | `false` | 活期/现金户余额不足时是否强拦截（`false` 为预警允许，`true` 为硬拦截） |
| `finance.plan_due_remind_days` | `3` | 付款计划到期前提前提醒天数 |
| `finance.invoice_chase_days` | `15` | 实付完成后未回齐发票触发催收的天数 |

### 7.2 每日定时巡检与幂等防重
- 后端启动轻量后台巡检协程（随 `context` 优雅退出），每日定时执行一次（并支持手动触发巡检测试接口）：
  1. **到期付款提醒**：筛选 `due_date <= CURRENT_DATE + N`、合同为 `ACTIVE`、且该计划关联申请未全部付清的记录，推送 `sys_notification` 给 `contract.owner_id`。
  2. **发票催收提醒**：筛选存在已确认/已录入实付流水（`MAX(pay_date) <= CURRENT_DATE - M`）且 `invoice_status IN ('UNINVOICED','PARTIAL_INVOICED')` 的申请单，推送给 `request.applicant_id` 及 `FINANCE` 角色用户。
- 每次发送前写入 `fin_reminder_log`（唯一键 `(reminder_type, biz_id, target_user_id, trigger_date)`），利用 `ON CONFLICT DO NOTHING` 确保同日不重复推送；未来扩展企微/钉钉/App Push 时只需在提醒分发器挂载新通道即可。

---

## 8. Web 管理端与移动端 App 页面规划

### 8.1 Web 管理端（`web/src/pages/finance/`）
遵循既有 `menuComponent` 与 `menuPath` 路由守卫机制：
1. **资金与欠票总览**（`finance/dashboard/index`）：账户分类余额、本月支出、总欠票额、到期计划与欠票排行。
2. **合同台账与付款计划**（`finance/contracts/index` + 详情页）：合同 CRUD、分期计划、合同执行与欠票进度。
3. **付款申请**（`finance/requests/index`）：列表、提单/重提抽屉、三态标签、超额预警。
4. **审批中心**（`finance/approvals/index`）：待我审批 / 我已审批 + 风控上下文抽屉。
5. **出纳待付队列**（`finance/cashier/index`）：已通过待付队列、分批实付弹窗（含承兑票号/到期日与回单上传）、异常退回。
6. **资金账户与流水**（`finance/accounts/index`）：活期/现金/承兑账户维护、期初、手工收款、内部互转、明细流水。
7. **发票台账与核销工作台**（`finance/invoices/index`）：发票 CRUD、左侧发票 / 右侧未回齐申请双向勾选多对多核销。
8. **财务记账确认与导出**（`finance/bookkeeping/index`）：待记账流水列表、单笔确认锁定、红冲操作、记账明细/凭证与欠票台账 Excel 导出。
9. **审批模板与基础配置**（`finance/workflow/index` & `finance/master/index`）：模板条件与节点编排、公司主体/费用类型/往来方收款账户维护。
- **部门管理增强**：在现有部门管理表单增加「部门主管」用户选择器，维护 `sys_dept.leader_user_id`。

### 8.2 移动端 App（`app/`）
严格遵守 [app/AGENTS.md](../../app/AGENTS.md) 的 5 层架构、语义 Token（禁止硬编码 `#HEX`）、Light/Dark 双主题、`ScreenScaffold`/`PageContainer` 响应式断点与写操作 `Idempotency-Key`：
- **付款审批人**：待审批列表、风控审批详情（`ApprovalRiskCard` 展示合同总额/已付比例/本次申请/已回票/欠票红标/超额预警，一键同意/驳回）、资金与欠票概览。
- **业务员**：合同与分期进度查看、付款申请提单（按费用类型动态控制必填合同/计划、选收款账户、超额说明、附件上传）、我的申请与催票跟进。
- **出纳**：待付款提醒列表、快速录入实付并拍照上传银行回单。
- **财务**：扫码录入发票（调用相机扫增值税发票二维码本地解析预填 + 拍照传附件）、发起欠票催收。

---

## 9. 四阶段交付里程碑与端到端验收标准

| 里程碑 | 交付内容 | 自动化验证命令 |
|---|---|---|
| **M1** | Schema 迁移 `00042` + 种子 `00037` + `dept.leader_user_id` + 角色互斥 + `workflow` 4 表引擎 + `finance` 主数据/合同/付款申请/付款审批人风控查询 | `task backend:check` + `task backend:integration` |
| **M2** | 资金账户（期初/收款/互转）+ 出纳实付/退回 + 财务单笔记账锁定/红冲 + 发票多对多核销 + Excel 导出 + 自动提醒协程 | `task backend:check` + `task backend:integration` |
| **M3** | Web 管理端 9 个业财页面 + 部门主管选择器 + 菜单路由集成 | `task frontend:lint && task frontend:typecheck && task frontend:test && task frontend:build` |
| **M4** | App 端付款审批人风控卡、业务员提单、出纳拍回单、财务发票二维码本地解析与催票 | `task app:check` |

### 端到端闭环验收场景
1. **标准闭环**：业务员建包材采购合同（10 万，分两期 4 万 + 6 万）→ 发起第 1 期 4 万申请 → 付款审批人在 App 看到完整风控卡片并审批通过 → 出纳分两笔实付（2 万活期转账 + 2 万承兑汇票含票号/到期日）并上传回单，验证 `pay_status` 从 `UNPAID → PARTIAL_PAID → PAID`，活期户扣 2 万、承兑户记 2 万 → 财务在 App 扫码录入 4 万发票并核销，验证 `invoice_status` 变为 `INVOICED` → 财务确认记账锁定流水 → 出纳尝试修改/删除被拒 → 财务对其中 1 笔执行红冲，验证生成负向流水、账户余额回滚且 `pay_status` 回退为 `PARTIAL_PAID` → 导出 Excel 验证字段完整。
2. **先票后款 & 无合同 & 无需开票**：先建发票并核销无合同运费申请，验证状态呈现 `INVOICED` + `UNPAID`；税费类费用默认 `NOT_REQUIRED`。
3. **审执分离红线**：同人同时赋 `CASHIER` 与 `FINANCE` 被拒绝；出纳尝试审批或修改申请金额被拒绝；财务尝试录入实付被拒绝；同人既出纳实付又财务确认记账被拒绝。
