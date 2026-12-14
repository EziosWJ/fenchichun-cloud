-- +goose Up
-- 手机网页补打次数上限。删除、停用或填写非法值时业务代码回退到 5 次。
INSERT INTO sys_config (config_name, config_key, config_value, config_type, value_type, status, is_builtin, remark)
VALUES
    ('手机网页补打次数上限', 'grain.outbound-max-reprints', '5', 'SYSTEM', 'NUMBER', 1, 0,
     '手机网页端历史补打和出单页补打的次数上限；范围 1-20，删除或非法值按 5 次处理')
ON CONFLICT (config_key) DO NOTHING;

-- +goose Down
DELETE FROM sys_config
WHERE config_key = 'grain.outbound-max-reprints' AND is_builtin = 0;
