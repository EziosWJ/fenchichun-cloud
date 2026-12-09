-- +goose Up
-- 木片 / 粮食（其他物料） / 酒曲统计从 APP 同步到网页后台，权限与 APP 模块一致。
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
VALUES (0, '物料统计', 'DIR', '/material-stats', NULL, 'layers', 'material-stats', 7, 1, 1, 1)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '木片统计', 'MENU', '/material-stats/wood-chips', 'material-stats/wood-chips/index', 'layers', 'material-stats:wood-chips', 1, 1, 1, 1
FROM sys_menu WHERE permission_code = 'material-stats'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '粮食统计', 'MENU', '/material-stats/other', 'material-stats/other/index', 'wheat', 'material-stats:other', 2, 1, 1, 1
FROM sys_menu WHERE permission_code = 'material-stats'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '酒曲统计', 'MENU', '/material-stats/koji', 'material-stats/koji/index', 'flask-conical', 'material-stats:koji', 3, 1, 1, 1
FROM sys_menu WHERE permission_code = 'material-stats'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0
  AND r.role_code IN ('ADMIN', 'FINANCE', 'STORE')
  AND m.permission_code IN (
    'material-stats', 'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
  )
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
DELETE FROM sys_role_menu WHERE menu_id IN (
  SELECT id FROM sys_menu WHERE permission_code IN (
    'material-stats', 'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
  ) AND is_builtin = 1
);
DELETE FROM sys_menu WHERE permission_code IN (
  'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
) AND is_builtin = 1;
DELETE FROM sys_menu WHERE permission_code = 'material-stats' AND is_builtin = 1;
