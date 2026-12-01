-- +goose Up
INSERT INTO sys_role (role_name, role_code, status, sort_order, is_builtin, remark)
VALUES ('巡更员', 'PATROL', 1, 12, 0, '仅手机端巡更打卡')
ON CONFLICT (role_code) DO UPDATE
SET role_name = EXCLUDED.role_name,
    status = EXCLUDED.status,
    deleted = 0,
    is_builtin = 0,
    remark = EXCLUDED.remark;

-- +goose Down
DELETE FROM sys_role WHERE role_code = 'PATROL' AND is_builtin = 0;
