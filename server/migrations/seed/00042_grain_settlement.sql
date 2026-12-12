-- +goose Up
INSERT INTO sys_role(role_name,role_code,status,sort_order,is_builtin,remark) VALUES
('酒糟客户','DG_CUSTOMER',1,25,1,'仅限本人酒糟结算'),
('酒糟定价','DG_OWNER',1,26,1,'酒厂老板定价及查询')
ON CONFLICT(role_code) DO NOTHING;
INSERT INTO sys_config(config_name,config_key,config_value,config_type,value_type,status,is_builtin,remark)
VALUES ('酒糟付款账期（天）','grain.settlement-days','5','SYSTEM','NUMBER',1,0,'从具备价格时起算，逾期仅提醒')
ON CONFLICT(config_key) DO NOTHING;
INSERT INTO sys_menu(parent_id,menu_name,menu_type,path,component,icon,permission_code,sort_order,visible,status,is_builtin)
VALUES(0,'酒糟结算','MENU','/grain-settlement','grain-settlement/index','clipboard-list','grain-settlement',7,1,1,1)
ON CONFLICT(permission_code) DO NOTHING;
INSERT INTO sys_role_menu(role_id,menu_id)
SELECT r.id,m.id FROM sys_role r CROSS JOIN sys_menu m WHERE r.role_code IN ('ADMIN','FINANCE','DG_OWNER')
AND m.permission_code='grain-settlement' ON CONFLICT DO NOTHING;
-- +goose Down
DELETE FROM sys_role_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE permission_code='grain-settlement');
DELETE FROM sys_menu WHERE permission_code='grain-settlement';
DELETE FROM sys_config WHERE config_key='grain.settlement-days';
DELETE FROM sys_role WHERE role_code IN ('DG_CUSTOMER','DG_OWNER');
