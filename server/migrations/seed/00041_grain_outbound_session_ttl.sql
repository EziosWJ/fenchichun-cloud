-- +goose Up
-- 酒糟账号首磅确认后允许回磅的有效时长。超时后云端释放活动过磅记录，
-- 手机端恢复首磅流程，厂端待回磅任务由操作员处理。
INSERT INTO sys_config (config_name, config_key, config_value, config_type, value_type, status, is_builtin, remark)
VALUES
    ('酒糟首磅回磅有效期（分钟）', 'grain.outbound-session-ttl-minutes', '360', 'SYSTEM', 'NUMBER', 1, 0,
     '酒糟账号首磅确认后允许回磅的有效时长，超时自动释放并恢复首磅流程；范围 30-10080 分钟')
ON CONFLICT (config_key) DO NOTHING;

-- +goose Down
DELETE FROM sys_config
WHERE config_key = 'grain.outbound-session-ttl-minutes' AND is_builtin = 0;
