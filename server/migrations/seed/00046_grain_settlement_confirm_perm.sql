-- +goose Up
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT p.id, '收款确认', 'BUTTON', NULL, NULL, NULL, NULL, 'grain-settlement:confirm', 4, 0, 1, 1, NULL
FROM sys_menu p
WHERE p.permission_code = 'grain-settlement' AND p.deleted = 0
ON CONFLICT (permission_code) DO UPDATE
SET parent_id    = EXCLUDED.parent_id,
    menu_name    = EXCLUDED.menu_name,
    menu_type    = 'BUTTON',
    path         = NULL,
    component    = NULL,
    external_url = NULL,
    icon         = NULL,
    sort_order   = EXCLUDED.sort_order,
    visible      = 0,
    status       = 1,
    is_builtin   = 1,
    remark       = NULL,
    deleted      = 0,
    update_time  = CURRENT_TIMESTAMP;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
JOIN sys_menu m ON m.permission_code = 'grain-settlement:confirm' AND m.deleted = 0
WHERE r.role_code IN ('GM', 'ADMIN') AND r.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
DELETE FROM sys_role_menu
WHERE menu_id IN (SELECT id FROM sys_menu WHERE permission_code = 'grain-settlement:confirm');

DELETE FROM sys_menu
WHERE permission_code = 'grain-settlement:confirm';
