-- +goose Up
-- 1. 默认公司主体
INSERT INTO fin_company (code, name, tax_no, is_default, status, remark)
VALUES ('FCC_MAIN', '山西汾池春酒业有限公司', '', TRUE, 1, '默认主公司')
ON CONFLICT (code) DO NOTHING;

-- 2. 默认白酒企业常用费用类型
INSERT INTO fin_expense_type (code, name, require_contract, default_no_invoice, sort_order, enabled, remark)
VALUES
  ('PACKAGING',   '包材采购', TRUE,  FALSE, 10, TRUE, '酒瓶、礼盒、纸箱、标签等包材采购'),
  ('GRAIN',       '原粮采购', TRUE,  FALSE, 20, TRUE, '高粱、大麦、豌豆等原粮采购'),
  ('LOGISTICS',   '物流运费', FALSE, FALSE, 30, TRUE, '原粮或成品酒运输运费'),
  ('MARKETING',   '市场推广', FALSE, FALSE, 40, TRUE, '品鉴会、广告宣传、渠道推广'),
  ('MAINTENANCE', '设备维修', FALSE, FALSE, 50, TRUE, '车间及厂区设备维保配件'),
  ('OFFICE',      '办公杂费', FALSE, FALSE, 60, TRUE, '日常办公用品及零星采购'),
  ('TAX_SOCIAL',  '税费社保', FALSE, TRUE,  70, TRUE, '税金、社保及行政规费（默认无需开票）')
ON CONFLICT (code) DO NOTHING;

-- 3. 业财一体化角色（FINANCE 角色已由 00028_finance_role.sql 创建，此处补充 BOSS / CASHIER / BIZ_STAFF）
INSERT INTO sys_role (role_name, role_code, status, sort_order, is_builtin, remark)
VALUES
  ('老板/审批人', 'BOSS',      1, 20, 1, '业财一体化审批与风控总览'),
  ('出纳',       'CASHIER',   1, 21, 1, '资金账户与实付流水录入（与财务互斥）'),
  ('业务员',     'BIZ_STAFF', 1, 22, 1, '合同台账、付款申请与回票跟进')
ON CONFLICT (role_code) DO UPDATE
SET role_name = EXCLUDED.role_name,
    status = EXCLUDED.status,
    deleted = 0;

-- 4. 业财一体化菜单与权限码
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
VALUES (0, '业财管理', 'DIR', '/finance', NULL, 'wallet', 'finance', 7, 1, 1, 1)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '资金与欠票总览', 'MENU', '/finance/dashboard', 'finance/dashboard/index', 'layout-dashboard', 'finance:dashboard', 1, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '合同台账', 'MENU', '/finance/contracts', 'finance/contracts/index', 'file-text', 'finance:contracts', 2, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '付款申请', 'MENU', '/finance/requests', 'finance/requests/index', 'clipboard-list', 'finance:requests', 3, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '审批中心', 'MENU', '/finance/approvals', 'finance/approvals/index', 'clipboard-check', 'finance:approvals', 4, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '出纳待付队列', 'MENU', '/finance/cashier', 'finance/cashier/index', 'receipt-text', 'finance:cashier', 5, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '资金账户', 'MENU', '/finance/accounts', 'finance/accounts/index', 'building-2', 'finance:accounts', 6, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '发票与核销', 'MENU', '/finance/invoices', 'finance/invoices/index', 'file-spreadsheet', 'finance:invoices', 7, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '记账确认与导出', 'MENU', '/finance/bookkeeping', 'finance/bookkeeping/index', 'shield-check', 'finance:bookkeeping', 8, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '欠票风控报表', 'MENU', '/finance/reports', 'finance/reports/index', 'bar-chart-3', 'finance:reports', 9, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '审批流配置', 'MENU', '/finance/workflow', 'finance/workflow/index', 'sliders-horizontal', 'finance:workflow:config', 10, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '业财基础档案', 'MENU', '/finance/master', 'finance/master/index', 'settings-2', 'finance:master', 11, 1, 1, 1
FROM sys_menu WHERE permission_code = 'finance'
ON CONFLICT (permission_code) DO NOTHING;

-- 5. 按角色矩阵赋权
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0 AND m.deleted = 0
  AND r.role_code = 'ADMIN'
  AND m.permission_code LIKE 'finance%'
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0 AND m.deleted = 0
  AND r.role_code = 'BOSS'
  AND m.permission_code IN (
    'finance', 'finance:dashboard', 'finance:contracts', 'finance:requests',
    'finance:approvals', 'finance:reports'
  )
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0 AND m.deleted = 0
  AND r.role_code = 'BIZ_STAFF'
  AND m.permission_code IN (
    'finance', 'finance:contracts', 'finance:requests'
  )
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0 AND m.deleted = 0
  AND r.role_code = 'CASHIER'
  AND m.permission_code IN (
    'finance', 'finance:cashier', 'finance:accounts', 'finance:requests'
  )
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0 AND m.deleted = 0
  AND r.role_code = 'FINANCE'
  AND m.permission_code IN (
    'finance', 'finance:dashboard', 'finance:contracts', 'finance:requests',
    'finance:invoices', 'finance:bookkeeping', 'finance:reports', 'finance:master'
  )
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- 6. 预置默认审批流模板：付款申请-老板单级审批
INSERT INTO wf_flow_def (flow_code, flow_name, biz_type, version, is_active, match_condition, priority, remark)
VALUES ('PAYMENT_DEFAULT', '付款申请-老板单级审批', 'PAYMENT_REQUEST', 1, TRUE, '{}'::jsonb, 100, 'V1.0 默认单级老板审批')
ON CONFLICT (flow_code, version) DO NOTHING;

INSERT INTO wf_node_def (flow_def_id, step_order, node_name, approver_type, approver_ref_id, approve_mode)
SELECT f.id, 1, '老板终审', 'ROLE', r.id, 'OR'
FROM wf_flow_def f
CROSS JOIN sys_role r
WHERE f.flow_code = 'PAYMENT_DEFAULT' AND f.version = 1
  AND r.role_code = 'BOSS' AND r.deleted = 0
ON CONFLICT (flow_def_id, step_order) DO NOTHING;

-- 7. 系统参数配置
INSERT INTO sys_config (config_name, config_key, config_value, is_builtin, remark)
VALUES
  ('业财-资金账户余额强校验', 'finance.balance_strict_check', 'false', 1, 'false: 余额不足预警允许提交; true: 硬拦截'),
  ('业财-付款计划到期提醒提前天数', 'finance.plan_due_remind_days', '3', 1, '到期前 N 天推送付款提醒'),
  ('业财-发票催收天数', 'finance.invoice_chase_days', '15', 1, '实付完成后 N 天未回齐发票自动催收')
ON CONFLICT (config_key) DO NOTHING;

-- +goose Down
DELETE FROM sys_config WHERE config_key IN ('finance.balance_strict_check', 'finance.plan_due_remind_days', 'finance.invoice_chase_days');
DELETE FROM wf_node_def WHERE flow_def_id IN (SELECT id FROM wf_flow_def WHERE flow_code = 'PAYMENT_DEFAULT' AND version = 1);
DELETE FROM wf_flow_def WHERE flow_code = 'PAYMENT_DEFAULT' AND version = 1;
DELETE FROM sys_role_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE permission_code LIKE 'finance%');
DELETE FROM sys_menu WHERE permission_code LIKE 'finance%' AND permission_code <> 'finance';
DELETE FROM sys_menu WHERE permission_code = 'finance';
DELETE FROM sys_role WHERE role_code IN ('BOSS', 'CASHIER', 'BIZ_STAFF');
DELETE FROM fin_expense_type WHERE code IN ('PACKAGING', 'GRAIN', 'LOGISTICS', 'MARKETING', 'MAINTENANCE', 'OFFICE', 'TAX_SOCIAL');
DELETE FROM fin_company WHERE code = 'FCC_MAIN';
