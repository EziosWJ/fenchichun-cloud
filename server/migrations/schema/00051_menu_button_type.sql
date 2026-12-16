-- +goose Up
ALTER TABLE sys_menu DROP CONSTRAINT IF EXISTS ck_sys_menu_type;
ALTER TABLE sys_menu ADD CONSTRAINT ck_sys_menu_type CHECK (menu_type IN ('DIR', 'MENU', 'LINK', 'BUTTON'));

-- +goose Down
DELETE FROM sys_role_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_type = 'BUTTON');
DELETE FROM sys_menu WHERE menu_type = 'BUTTON';
ALTER TABLE sys_menu DROP CONSTRAINT IF EXISTS ck_sys_menu_type;
ALTER TABLE sys_menu ADD CONSTRAINT ck_sys_menu_type CHECK (menu_type IN ('DIR', 'MENU', 'LINK'));
