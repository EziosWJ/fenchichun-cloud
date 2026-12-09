-- +goose Up
-- 木片 / 粮食（其他物料） / 酒曲统计从 APP 同步到网页后台。
-- 与酒糟统计保持一致：每个一级菜单下按本日/昨日/本周/上周/本月/上月/详细拆分二级菜单。
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
VALUES
  (0, '木片统计', 'DIR', '/material-stats/wood-chips', NULL, 'layers', 'material-stats:wood-chips', 9, 1, 1, 1),
  (0, '粮食统计', 'DIR', '/material-stats/other', NULL, 'wheat', 'material-stats:other', 10, 1, 1, 1),
  (0, '酒曲统计', 'DIR', '/material-stats/koji', NULL, 'flask-conical', 'material-stats:koji', 11, 1, 1, 1)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin)
SELECT
  parent.id,
  period.menu_name,
  'MENU',
  '/material-stats/' || section.section_code || '/' || period.period_code,
  'material-stats/' || section.section_code || '/' || period.period_code || '/index',
  period.icon,
  'material-stats:' || section.section_code || ':' || period.period_code,
  period.sort_order,
  1, 1, 1
FROM (VALUES ('wood-chips'), ('other'), ('koji')) AS section(section_code)
JOIN sys_menu parent ON parent.permission_code = 'material-stats:' || section.section_code
CROSS JOIN (VALUES
  ('本日', 'today', 'clipboard-list', 1),
  ('昨日', 'yesterday', 'clipboard-list', 2),
  ('本周', 'week', 'chart', 3),
  ('上周', 'last-week', 'chart', 4),
  ('本月', 'month', 'chart', 5),
  ('上月', 'last-month', 'chart', 6),
  ('详细', 'detail', 'file-search', 7)
) AS period(menu_name, period_code, icon, sort_order)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.deleted = 0
  AND m.deleted = 0
  AND r.role_code IN ('ADMIN', 'FINANCE', 'STORE')
  AND m.permission_code LIKE 'material-stats%'
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
DELETE FROM sys_role_menu WHERE menu_id IN (
  SELECT id FROM sys_menu WHERE permission_code LIKE 'material-stats%' AND is_builtin = 1
);
DELETE FROM sys_menu WHERE permission_code LIKE 'material-stats%:%:%' AND is_builtin = 1;
DELETE FROM sys_menu WHERE permission_code IN (
  'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
) AND is_builtin = 1;
