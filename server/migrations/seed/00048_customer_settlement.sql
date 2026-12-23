-- +goose Up
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT p.id, '客户结算', 'MENU', '/analytics/settlement', 'weighbridge/analytics/settlement/index', NULL, 'receipt-text', 'weighbridge:analytics:settlement', 7, 1, 1, 1, NULL
FROM sys_menu p
WHERE p.permission_code = 'weighbridge:analytics' AND p.deleted = 0
ON CONFLICT (permission_code) DO UPDATE
SET parent_id = EXCLUDED.parent_id,
    menu_name = EXCLUDED.menu_name,
    menu_type = EXCLUDED.menu_type,
    path = EXCLUDED.path,
    component = EXCLUDED.component,
    icon = EXCLUDED.icon,
    sort_order = EXCLUDED.sort_order,
    visible = EXCLUDED.visible,
    status = EXCLUDED.status,
    deleted = 0,
    update_time = CURRENT_TIMESTAMP;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT p.id, v.name, 'BUTTON', NULL, NULL, NULL, NULL, v.code, v.sort, 0, 1, 1, NULL
FROM sys_menu p
CROSS JOIN (VALUES
  ('客户结算查看', 'customer-settlement:view', 1),
  ('单价维护', 'customer-settlement:price', 2),
  ('发起结算', 'customer-settlement:request', 3),
  ('总经理审批', 'customer-settlement:approve', 4),
  ('出纳支付', 'customer-settlement:cashier', 5)
) AS v(name, code, sort)
WHERE p.permission_code = 'weighbridge:analytics:settlement' AND p.deleted = 0
ON CONFLICT (permission_code) DO UPDATE
SET parent_id = EXCLUDED.parent_id,
    menu_name = EXCLUDED.menu_name,
    menu_type = EXCLUDED.menu_type,
    sort_order = EXCLUDED.sort_order,
    visible = EXCLUDED.visible,
    status = EXCLUDED.status,
    deleted = 0,
    update_time = CURRENT_TIMESTAMP;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.permission_code = 'weighbridge:analytics:settlement' AND m.deleted = 0
WHERE r.role_code IN ('ADMIN', 'FINANCE', 'GM', 'CASHIER') AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.permission_code IN (
  'customer-settlement:view', 'customer-settlement:price', 'customer-settlement:request'
) AND m.deleted = 0
WHERE r.role_code IN ('ADMIN', 'FINANCE') AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.permission_code = 'customer-settlement:view' AND m.deleted = 0
WHERE r.role_code IN ('GM', 'CASHIER') AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.permission_code = 'customer-settlement:approve' AND m.deleted = 0
WHERE r.role_code IN ('ADMIN', 'GM') AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.permission_code = 'customer-settlement:cashier' AND m.deleted = 0
WHERE r.role_code IN ('ADMIN', 'CASHIER') AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
DELETE FROM sys_role_menu
WHERE menu_id IN (
  SELECT id FROM sys_menu
  WHERE permission_code IN (
    'weighbridge:analytics:settlement',
    'customer-settlement:view', 'customer-settlement:price', 'customer-settlement:request',
    'customer-settlement:approve', 'customer-settlement:cashier'
  )
);

DELETE FROM sys_menu
WHERE permission_code IN (
  'customer-settlement:view', 'customer-settlement:price', 'customer-settlement:request',
  'customer-settlement:approve', 'customer-settlement:cashier',
  'weighbridge:analytics:settlement'
);
