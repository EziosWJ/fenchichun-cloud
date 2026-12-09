-- +goose Up
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
VALUES (0, '门卫巡更', 'DIR', '/patrol', NULL, 'shield-check', 'patrol', 8, 1, 1, 1)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '实时监控看板', 'MENU', '/patrol/dashboard', 'patrol/dashboard/index', 'layout-dashboard', 'patrol:dashboard', 1, 1, 1, 1
FROM sys_menu WHERE permission_code = 'patrol'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '排班与点位配置', 'MENU', '/patrol/config', 'patrol/config/index', 'sliders-horizontal', 'patrol:config', 2, 1, 1, 1
FROM sys_menu WHERE permission_code = 'patrol'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '巡更记录与漏检', 'MENU', '/patrol/records', 'patrol/records/index', 'clipboard-list', 'patrol:records', 3, 1, 1, 1
FROM sys_menu WHERE permission_code = 'patrol'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT id, '巡检路线回放', 'MENU', '/patrol/timeline', 'patrol/timeline/index', 'route', 'patrol:timeline', 4, 1, 1, 1
FROM sys_menu WHERE permission_code = 'patrol'
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0 AND m.deleted = 0
  AND r.role_code IN ('ADMIN', 'PATROL_ADMIN')
  AND m.permission_code IN ('patrol', 'patrol:dashboard', 'patrol:config', 'patrol:records', 'patrol:timeline')
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
DELETE FROM sys_role_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE permission_code IN ('patrol', 'patrol:dashboard', 'patrol:config', 'patrol:records', 'patrol:timeline'));
DELETE FROM sys_menu WHERE permission_code IN ('patrol:dashboard', 'patrol:config', 'patrol:records', 'patrol:timeline');
DELETE FROM sys_menu WHERE permission_code = 'patrol';
