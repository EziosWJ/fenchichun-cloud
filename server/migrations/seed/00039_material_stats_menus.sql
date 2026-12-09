-- +goose Up
-- 木片 / 粮食（其他物料） / 酒曲统计从 APP 同步到网页后台。
-- 与酒糟统计保持一致：每个一级菜单下按本日/昨日/本周/上周/本月/上月/详细拆分二级菜单。
-- 权限说明：物料统计菜单的授权跟随酒糟统计，在菜单备注中标注，角色保存时由后端自动同步。
-- 兼容旧版“物料统计”单目录结构：先清理旧内置节点，避免权限标识占用导致新目录无法建立。
DELETE FROM sys_role_menu WHERE menu_id IN (
  SELECT id FROM sys_menu
  WHERE permission_code IN ('material-stats', 'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji')
    AND is_builtin = 1
);
DELETE FROM sys_menu
WHERE permission_code IN ('material-stats', 'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji')
  AND is_builtin = 1;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin, remark)
VALUES
  (0, '木片统计', 'DIR', '/material-stats/wood-chips', NULL, 'layers', 'material-stats:wood-chips', 9, 1, 1, 1, '菜单权限跟随酒糟统计'),
  (0, '粮食统计', 'DIR', '/material-stats/other', NULL, 'wheat', 'material-stats:other', 10, 1, 1, 1, '菜单权限跟随酒糟统计'),
  (0, '酒曲统计', 'DIR', '/material-stats/koji', NULL, 'flask-conical', 'material-stats:koji', 11, 1, 1, 1, '菜单权限跟随酒糟统计')
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT
  parent.id,
  CASE
    WHEN period.period_code = 'detail' THEN '详细查询'
    WHEN section.section_code = 'wood-chips' THEN period.menu_name || '入库'
    ELSE period.menu_name || '出入库'
  END,
  'MENU',
  '/material-stats/' || section.section_code || '/' || period.period_code,
  'material-stats/' || section.section_code || '/' || period.period_code || '/index',
  period.icon,
  'material-stats:' || section.section_code || ':' || period.period_code,
  period.sort_order,
  1, 1, 1, '菜单权限跟随酒糟统计'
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

-- 菜单权限与酒糟统计保持一致：拥有酒糟统计目录的角色，同样授予三个物料统计目录；
-- 拥有某个酒糟统计周期的角色，授予三个物料统计中同名周期。
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT drm.role_id, dir.id
FROM sys_role_menu drm
JOIN sys_menu dm ON dm.id = drm.menu_id AND dm.deleted = 0 AND dm.status = 1
CROSS JOIN sys_menu dir
WHERE dm.permission_code LIKE 'distiller-grains%'
  AND dir.permission_code IN (
    'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
  )
  AND dir.deleted = 0 AND dir.status = 1
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT drm.role_id, m.id
FROM sys_role_menu drm
JOIN sys_menu dm ON dm.id = drm.menu_id AND dm.deleted = 0 AND dm.status = 1
JOIN sys_menu m ON m.deleted = 0 AND m.status = 1
JOIN sys_menu section ON section.id = m.parent_id
WHERE section.permission_code IN (
    'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
  )
  AND dm.permission_code LIKE 'distiller-grains:%'
  AND m.permission_code = section.permission_code
    || substring(dm.permission_code FROM position(':' IN dm.permission_code))
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
DELETE FROM sys_role_menu WHERE menu_id IN (
  SELECT id FROM sys_menu WHERE permission_code LIKE 'material-stats%' AND is_builtin = 1
);
DELETE FROM sys_menu WHERE permission_code LIKE 'material-stats%:%:%' AND is_builtin = 1;
DELETE FROM sys_menu WHERE permission_code IN (
  'material-stats:wood-chips', 'material-stats:other', 'material-stats:koji'
) AND is_builtin = 1;
