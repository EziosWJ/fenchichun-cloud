-- +goose Up
-- The weighing QR now represents an exclusive scale hold with its own TTL. Keep
-- the value in 配置管理 so the factory can change it without a release.
INSERT INTO sys_config (config_name, config_key, config_value, config_type, value_type, status, is_builtin, remark)
VALUES
    ('手机称重码占用有效期（分钟）', 'grain.outbound-hold-ttl-minutes', '10', 'SYSTEM', 'NUMBER', 1, 0,
     '手机端生成首磅/回磅二维码后占用称重台的有效时长，超时未扫码自动释放；范围 1-60 分钟')
ON CONFLICT (config_key) DO NOTHING;

-- Deployment cleanup requested by the factory: every unscanned first QR created
-- before the scale-hold feature is invalid. The operator must rescan the
-- admission QR and generate a fresh weighing QR. first_recorded tasks (for
-- example 晋JN0431) stay untouched so the vehicle can still complete its second
-- weigh.
UPDATE grain_outbound_handoff
SET status = 'expired', updated_at = CURRENT_TIMESTAMP
WHERE status IN ('issued', 'failed')
  AND weighing_id IN (
    SELECT id FROM grain_outbound_weighing WHERE status = 'first_qr_ready'
  );

UPDATE grain_outbound_weighing
SET status = 'expired',
    expires_at = NULL,
    message = '首磅二维码已过期，请重新扫描入场码后再生成',
    updated_at = CURRENT_TIMESTAMP
WHERE status = 'first_qr_ready';

-- +goose Down
DELETE FROM sys_config
WHERE config_key = 'grain.outbound-hold-ttl-minutes' AND is_builtin = 0;
