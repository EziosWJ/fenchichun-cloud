-- +goose Up
ALTER TABLE patrol_point
  ADD COLUMN site_code VARCHAR(80) REFERENCES wb_cloud_site (code) ON UPDATE CASCADE;

CREATE INDEX idx_patrol_point_site ON patrol_point (site_code);

ALTER TABLE patrol_record
  ADD COLUMN site_code VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN site_name VARCHAR(200) NOT NULL DEFAULT '';

CREATE INDEX idx_patrol_record_site_time ON patrol_record (site_code, server_time DESC);

-- 存量点位默认归到「一号厂区」；若环境里没有同名厂区，则归到第一个启用厂区。
UPDATE patrol_point
SET site_code = COALESCE(
  (SELECT code FROM wb_cloud_site WHERE enabled AND TRIM(name) = '一号厂区' ORDER BY code LIMIT 1),
  (SELECT code FROM wb_cloud_site WHERE enabled ORDER BY code LIMIT 1)
)
WHERE site_code IS NULL;

-- 历史打卡记录按点位当前归属回填厂区快照。
UPDATE patrol_record r
SET site_code = COALESCE(p.site_code, ''),
    site_name = COALESCE(s.name, '')
FROM patrol_point p
LEFT JOIN wb_cloud_site s ON s.code = p.site_code
WHERE r.point_id = p.id;

-- +goose Down
DROP INDEX IF EXISTS idx_patrol_record_site_time;
DROP INDEX IF EXISTS idx_patrol_point_site;
ALTER TABLE patrol_record
  DROP COLUMN IF EXISTS site_name,
  DROP COLUMN IF EXISTS site_code;
ALTER TABLE patrol_point DROP COLUMN IF EXISTS site_code;
