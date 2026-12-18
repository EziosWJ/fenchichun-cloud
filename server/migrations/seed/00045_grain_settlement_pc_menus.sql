-- +goose Up
-- 酒糟结算 PC Web 菜单重组：从「业财管理」独立为顶级目录（sort=6），拆分为 7 个单职责菜单。

UPDATE sys_menu
SET sort_order  = 7,
    update_time = CURRENT_TIMESTAMP
WHERE permission_code = 'patrol' AND deleted = 0;

UPDATE sys_menu
SET sort_order  = 8,
    update_time = CURRENT_TIMESTAMP
WHERE permission_code = 'weighbridge:analytics' AND deleted = 0;

UPDATE sys_menu
SET parent_id    = 0,
    menu_name    = '酒糟结算',
    menu_type    = 'DIR',
    path         = '/grain-settlement',
    component    = NULL,
    external_url = NULL,
    icon         = 'receipt-text',
    sort_order   = 6,
    is_builtin   = 1,
    remark       = NULL,
    update_time  = CURRENT_TIMESTAMP
WHERE permission_code = 'grain-settlement'
  AND deleted = 0;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT dir.id, v.menu_name, 'MENU', v.path, v.component, NULL, v.icon, v.permission_code, v.sort_order, 1, dir.status, 1, NULL
FROM (VALUES
  ('客户账务汇总', '/grain-settlement/summary',  'grain-settlement/summary/index',  'layout-dashboard',   'grain-settlement:summary',  1),
  ('结算磅单',     '/grain-settlement/tickets',  'grain-settlement/tickets/index',  'clipboard-list',     'grain-settlement:tickets',  2),
  ('付款审核',     '/grain-settlement/payments', 'grain-settlement/payments/index', 'clipboard-check',    'grain-settlement:payments', 3),
  ('实收流水',     '/grain-settlement/receipts', 'grain-settlement/receipts/index', 'receipt-text',       'grain-settlement:receipts', 4),
  ('价格查询',     '/grain-settlement/prices',   'grain-settlement/prices/index',   'table-2',            'grain-settlement:prices',   5),
  ('客户账号',     '/grain-settlement/accounts', 'grain-settlement/accounts/index', 'users',              'grain-settlement:accounts', 6),
  ('启用与期初',   '/grain-settlement/opening',  'grain-settlement/opening/index',  'sliders-horizontal', 'grain-settlement:opening',  7)
) AS v(menu_name, path, component, icon, permission_code, sort_order)
JOIN sys_menu dir ON dir.permission_code = 'grain-settlement' AND dir.deleted = 0
ON CONFLICT (permission_code) DO UPDATE
SET parent_id    = EXCLUDED.parent_id,
    menu_name    = EXCLUDED.menu_name,
    menu_type    = 'MENU',
    path         = EXCLUDED.path,
    component    = EXCLUDED.component,
    external_url = NULL,
    icon         = EXCLUDED.icon,
    sort_order   = EXCLUDED.sort_order,
    visible      = CASE WHEN sys_menu.deleted = 1 THEN EXCLUDED.visible ELSE sys_menu.visible END,
    status       = CASE WHEN sys_menu.deleted = 1 THEN EXCLUDED.status ELSE sys_menu.status END,
    is_builtin   = 1,
    remark       = NULL,
    deleted      = 0,
    update_time  = CURRENT_TIMESTAMP;

-- 重挂三个操作按钮：pricing 留挂目录专供 APP，audit 挂付款审核，bind 挂客户账号。
UPDATE sys_menu b
SET parent_id   = p.id,
    sort_order  = 1,
    update_time = CURRENT_TIMESTAMP
FROM sys_menu p
WHERE b.deleted = 0 AND p.deleted = 0
  AND (
    (b.permission_code = 'grain-settlement:price' AND p.permission_code = 'grain-settlement')
    OR (b.permission_code = 'grain-settlement:audit' AND p.permission_code = 'grain-settlement:payments')
    OR (b.permission_code = 'grain-settlement:bind' AND p.permission_code = 'grain-settlement:accounts')
  );

-- ADMIN 补齐全部 7 个菜单
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.deleted = 0 AND m.permission_code IN (
  'grain-settlement:summary',
  'grain-settlement:tickets',
  'grain-settlement:payments',
  'grain-settlement:receipts',
  'grain-settlement:prices',
  'grain-settlement:accounts',
  'grain-settlement:opening'
)
WHERE r.role_code = 'ADMIN' AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- 持有有效原 grain-settlement 菜单的角色（含 FINANCE、GM 与自定义只读角色）自动继承已启用的 4 个只读菜单
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT rm.role_id, m.id
FROM sys_role_menu rm
JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0
JOIN sys_menu old_m ON old_m.id = rm.menu_id
  AND old_m.permission_code = 'grain-settlement'
  AND old_m.status = 1
  AND old_m.deleted = 0
JOIN sys_menu m ON m.status = 1 AND m.deleted = 0 AND m.permission_code IN (
  'grain-settlement:summary',
  'grain-settlement:tickets',
  'grain-settlement:payments',
  'grain-settlement:prices'
)
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- 持有有效结算审核与核销（含 FINANCE）的角色自动继承付款审核、实收流水与启用与期初
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT rm.role_id, m.id
FROM sys_role_menu rm
JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0
JOIN sys_menu btn ON btn.id = rm.menu_id
  AND btn.permission_code = 'grain-settlement:audit'
  AND btn.status = 1
  AND btn.deleted = 0
JOIN sys_menu m ON m.status = 1 AND m.deleted = 0 AND m.permission_code IN (
  'grain-settlement:payments',
  'grain-settlement:receipts',
  'grain-settlement:opening'
)
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- 持有有效客户账号绑定的角色自动继承客户账号菜单
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT rm.role_id, m.id
FROM sys_role_menu rm
JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0
JOIN sys_menu btn ON btn.id = rm.menu_id
  AND btn.permission_code = 'grain-settlement:bind'
  AND btn.status = 1
  AND btn.deleted = 0
JOIN sys_menu m ON m.status = 1 AND m.deleted = 0 AND m.permission_code = 'grain-settlement:accounts'
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
UPDATE sys_menu b
SET parent_id   = p.id,
    sort_order  = CASE b.permission_code
      WHEN 'grain-settlement:price' THEN 1
      WHEN 'grain-settlement:audit' THEN 2
      WHEN 'grain-settlement:bind'  THEN 3
      ELSE b.sort_order
    END,
    update_time = CURRENT_TIMESTAMP
FROM sys_menu p
WHERE b.permission_code IN ('grain-settlement:price', 'grain-settlement:audit', 'grain-settlement:bind')
  AND b.deleted = 0
  AND p.permission_code = 'grain-settlement'
  AND p.deleted = 0;

-- 回填仅授予了子菜单但未持有父码的角色，防止回滚后丢权
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT rm.role_id, dir.id
FROM sys_role_menu rm
JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0
JOIN sys_menu child ON child.id = rm.menu_id
  AND child.deleted = 0
  AND child.permission_code IN (
    'grain-settlement:summary',
    'grain-settlement:tickets',
    'grain-settlement:payments',
    'grain-settlement:receipts',
    'grain-settlement:prices',
    'grain-settlement:accounts',
    'grain-settlement:opening'
  )
JOIN sys_menu dir ON dir.permission_code = 'grain-settlement' AND dir.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

DELETE FROM sys_role_menu
WHERE menu_id IN (
  SELECT id FROM sys_menu
  WHERE is_builtin = 1
    AND permission_code IN (
      'grain-settlement:summary',
      'grain-settlement:tickets',
      'grain-settlement:payments',
      'grain-settlement:receipts',
      'grain-settlement:prices',
      'grain-settlement:accounts',
      'grain-settlement:opening'
    )
);

DELETE FROM sys_menu
WHERE is_builtin = 1
  AND permission_code IN (
    'grain-settlement:summary',
    'grain-settlement:tickets',
    'grain-settlement:payments',
    'grain-settlement:receipts',
    'grain-settlement:prices',
    'grain-settlement:accounts',
    'grain-settlement:opening'
  );

UPDATE sys_menu gs
SET parent_id    = f.id,
    menu_name    = '酒糟结算',
    menu_type    = 'MENU',
    path         = '/grain-settlement',
    component    = 'grain-settlement/index',
    external_url = NULL,
    icon         = 'clipboard-list',
    sort_order   = 10,
    is_builtin   = 1,
    update_time  = CURRENT_TIMESTAMP
FROM sys_menu f
WHERE gs.permission_code = 'grain-settlement'
  AND gs.deleted = 0
  AND f.permission_code = 'finance'
  AND f.deleted = 0;

UPDATE sys_menu
SET sort_order  = 6,
    update_time = CURRENT_TIMESTAMP
WHERE permission_code = 'patrol' AND deleted = 0;

UPDATE sys_menu
SET sort_order  = 7,
    update_time = CURRENT_TIMESTAMP
WHERE permission_code = 'weighbridge:analytics' AND deleted = 0;
