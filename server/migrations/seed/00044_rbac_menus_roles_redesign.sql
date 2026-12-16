-- +goose Up
-- 1. 角色体系重塑：BOSS + DG_OWNER 合并升级为 GM（总经理），清理 GRAIN_OUT（随小程序下线）。
-- 若尚无 GM 角色，优先原地升级 BOSS 以保留既有关联主键（如 wf_node_def.approver_ref_id）。
UPDATE sys_role
SET role_code   = 'GM',
    role_name   = '总经理',
    sort_order  = 2,
    is_builtin  = 1,
    status      = 1,
    deleted     = 0,
    remark      = '经营总览、付款终审与酒糟定价',
    update_time = CURRENT_TIMESTAMP
WHERE role_code = 'BOSS'
  AND NOT EXISTS (SELECT 1 FROM sys_role WHERE role_code = 'GM');

INSERT INTO sys_role (role_name, role_code, status, sort_order, is_builtin, remark)
VALUES
  ('超级管理员', 'ADMIN',        1,  1, 1, '系统全部权限兜底角色'),
  ('总经理',     'GM',           1,  2, 1, '经营总览、付款终审与酒糟定价'),
  ('财务',       'FINANCE',      1,  3, 1, '业财记账核销、酒糟结算审核与统计分析'),
  ('出纳',       'CASHIER',      1,  4, 1, '资金账户与实付流水录入（与财务、总经理互斥）'),
  ('业务员',     'BIZ_STAFF',    1,  5, 1, '合同台账与付款申请'),
  ('库管员',     'STORE',        1,  6, 1, '原粮入厂流转、卸粮确认、开证与仓库维护'),
  ('化验员',     'LAB',          1,  7, 1, '原粮化验与目测录入'),
  ('门卫/保安',  'GUARD',        1,  8, 1, '原粮出厂核验与放行'),
  ('巡更员',     'PATROL',       1,  9, 1, '手机端巡更打卡'),
  ('巡更管理员', 'PATROL_ADMIN', 1, 10, 1, '巡更看板、点位排班、记录与路线管理'),
  ('酒糟客户',   'DG_CUSTOMER',  1, 11, 1, '外部客户专属角色（仅本人酒糟结算）')
ON CONFLICT (role_code) DO UPDATE
SET role_name   = EXCLUDED.role_name,
    status      = 1,
    sort_order  = EXCLUDED.sort_order,
    is_builtin  = 1,
    remark      = EXCLUDED.remark,
    deleted     = 0,
    update_time = CURRENT_TIMESTAMP;

-- 将历史 BOSS（若未能原地升级）与 DG_OWNER 绑定用户迁移至 GM（与 CASHIER / DG_CUSTOMER 互斥不并授）。
INSERT INTO sys_user_role (user_id, role_id)
SELECT DISTINCT ur.user_id, gm.id
FROM sys_user_role ur
JOIN sys_role old_r ON old_r.id = ur.role_id
JOIN sys_role gm ON gm.role_code = 'GM'
WHERE old_r.role_code IN ('BOSS', 'DG_OWNER')
  AND NOT EXISTS (
    SELECT 1
    FROM sys_user_role cr
    JOIN sys_role crr ON crr.id = cr.role_id
    WHERE cr.user_id = ur.user_id
      AND crr.role_code IN ('CASHIER', 'DG_CUSTOMER')
  )
ON CONFLICT (user_id, role_id) DO NOTHING;

-- 若用户原本兼具 BOSS（原地升级为 GM）与 CASHIER / DG_CUSTOMER，剥离 GM 以守住互斥边界。
DELETE FROM sys_user_role ur
USING sys_role r
WHERE ur.role_id = r.id
  AND r.role_code = 'GM'
  AND EXISTS (
    SELECT 1
    FROM sys_user_role cr
    JOIN sys_role crr ON crr.id = cr.role_id
    WHERE cr.user_id = ur.user_id
      AND crr.role_code IN ('CASHIER', 'DG_CUSTOMER')
  );

-- 停用从未使用过的内置测试账号（曾经登录过的不受影响）。
UPDATE sys_user
SET status      = 0,
    update_time = CURRENT_TIMESTAMP
WHERE username IN ('lab01', 'guard01', 'store01')
  AND is_builtin = 1
  AND deleted = 0
  AND last_login_time IS NULL;

-- 迁移可能仍指向旧 BOSS / DG_OWNER 的审批流节点引用至 GM。
UPDATE wf_node_def AS n
SET approver_ref_id = gm.id
FROM sys_role AS old_r, sys_role AS gm
WHERE n.approver_type = 'ROLE'
  AND n.approver_ref_id = old_r.id
  AND old_r.role_code IN ('BOSS', 'DG_OWNER')
  AND gm.role_code = 'GM';

-- 清理废弃角色及其关联。
DELETE FROM sys_user_role
WHERE role_id IN (SELECT id FROM sys_role WHERE role_code IN ('BOSS', 'DG_OWNER', 'GRAIN_OUT'));

DELETE FROM sys_role_menu
WHERE role_id IN (SELECT id FROM sys_role WHERE role_code IN ('BOSS', 'DG_OWNER', 'GRAIN_OUT'));

DELETE FROM sys_role
WHERE role_code IN ('BOSS', 'DG_OWNER', 'GRAIN_OUT');

-- 更新默认审批流名称与节点名称为「总经理」。
UPDATE wf_flow_def
SET flow_name   = '付款申请-总经理单级审批',
    remark      = 'V1.0 默认由总经理单级审批',
    update_time = CURRENT_TIMESTAMP
WHERE flow_code = 'PAYMENT_DEFAULT'
  AND biz_type = 'PAYMENT_REQUEST'
  AND version = 1
  AND create_by IS NULL
  AND deleted = 0
  AND flow_name IN ('付款申请-老板单级审批', '付款申请-付款审批人单级审批');

UPDATE wf_node_def AS n
SET node_name = '总经理终审'
FROM wf_flow_def AS f, sys_role AS r
WHERE n.flow_def_id = f.id
  AND f.flow_code = 'PAYMENT_DEFAULT'
  AND f.biz_type = 'PAYMENT_REQUEST'
  AND f.version = 1
  AND f.create_by IS NULL
  AND f.deleted = 0
  AND n.step_order = 1
  AND n.node_name IN ('老板终审', '付款审批人终审')
  AND n.approver_type = 'ROLE'
  AND n.approver_ref_id = r.id
  AND r.role_code = 'GM'
  AND r.deleted = 0;

-- 2. 先重建 7 个业务一级目录（DIR）与 50 个页面菜单（MENU），再迁移旧周期授权并清理过时节点。

-- 3. 重建 7 个业务一级目录（DIR，顺序：系统及维护先 → 业务中间 → 统计最后）。
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
VALUES
  (0, '系统管理',   'DIR', '/system',       NULL, NULL, 'settings',       'system',                1, 1, 1, 1, NULL),
  (0, '运维与日志', 'DIR', '/ops',          NULL, NULL, 'monitor',        'ops',                   2, 1, 1, 1, NULL),
  (0, '原粮入厂',   'DIR', '/grain-intake', NULL, NULL, 'package',        'grain-intake',          3, 1, 1, 1, NULL),
  (0, '过磅管理',   'DIR', '/weighbridge',  NULL, NULL, 'clipboard-list', 'weighbridge',           4, 1, 1, 1, NULL),
  (0, '业财管理',   'DIR', '/finance',      NULL, NULL, 'wallet',         'finance',               5, 1, 1, 1, NULL),
  (0, '门卫巡更',   'DIR', '/patrol',       NULL, NULL, 'shield-check',   'patrol',                6, 1, 1, 1, NULL),
  (0, '统计分析',   'DIR', '/analytics',    NULL, NULL, 'chart',          'weighbridge:analytics', 7, 1, 1, 1, NULL)
ON CONFLICT (permission_code) DO UPDATE
SET parent_id    = 0,
    menu_name    = EXCLUDED.menu_name,
    menu_type    = 'DIR',
    path         = EXCLUDED.path,
    component    = NULL,
    external_url = NULL,
    icon         = EXCLUDED.icon,
    sort_order   = EXCLUDED.sort_order,
    visible      = 1,
    status       = 1,
    is_builtin   = 1,
    remark       = NULL,
    deleted      = 0,
    update_time  = CURRENT_TIMESTAMP;

-- 4. 重建全部 50 个页面菜单（MENU）。
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT p.id, v.menu_name, 'MENU', v.path, v.component, NULL, v.icon, v.permission_code, v.sort_order, 1, 1, 1, NULL
FROM (VALUES
  -- 一、原粮入厂 (5)
  ('grain-intake', '流转单',   '/grain-intake/trips',           'grain-intake/trips/index',           'clipboard-list',     'grain-intake:trips',           1),
  ('grain-intake', '化验单',   '/laboratory/inspections',       'laboratory/inspections/index',       'clipboard-list',     'laboratory:inspections',       2),
  ('grain-intake', '出门证',   '/grain-intake/permits',         'grain-intake/permits/index',         'shield-check',       'grain-intake:permits',         3),
  ('grain-intake', '仓库维护', '/grain-intake/granaries',       'grain-intake/granaries/index',       'warehouse',          'grain-intake:granaries',       4),
  ('grain-intake', '扣减规则', '/grain-intake/deduction-rules', 'grain-intake/deduction-rules/index', 'settings2',          'grain-intake:deduction-rules', 5),

  -- 二、过磅管理 (7)
  ('weighbridge', '过磅单查询', '/weighbridge/tickets',          'weighbridge/tickets/index',          'clipboard-list',     'weighbridge:tickets',          1),
  ('weighbridge', '待回磅任务', '/weighbridge/tasks',            'weighbridge/tasks/index',            'clipboard-list',     'weighbridge:tasks',            2),
  ('weighbridge', '物料分类',   '/weighbridge/master',           'weighbridge/master/index',           'list-tree',          'weighbridge:master',           3),
  ('weighbridge', '物料',       '/weighbridge/master/materials', 'weighbridge/master/materials',       'list-tree',          'weighbridge:materials',        4),
  ('weighbridge', '往来主体',   '/weighbridge/master/parties',   'weighbridge/master/parties',         'list-tree',          'weighbridge:parties',          5),
  ('weighbridge', '厂区接入',   '/weighbridge/sites',            'weighbridge/sites/index',            'building2',          'weighbridge:sites',            6),
  ('weighbridge', '厂云同步',   '/weighbridge/sync',             'weighbridge/sync/index',             'refresh-cw',         'weighbridge:sync',             7),

  -- 三、统计分析 (10)
  ('weighbridge:analytics', '经营总览',   '/analytics/overview',       'weighbridge/analytics/overview/index',  'layout-dashboard', 'weighbridge:analytics:overview',  1),
  ('weighbridge:analytics', '进出厂分析', '/analytics/flow',           'weighbridge/analytics/flow/index',      'arrow-left-right', 'weighbridge:analytics:flow',      2),
  ('weighbridge:analytics', '物料分析',   '/analytics/materials',      'weighbridge/analytics/materials/index', 'package',          'weighbridge:analytics:materials', 3),
  ('weighbridge:analytics', '供收方分析', '/analytics/parties',        'weighbridge/analytics/parties/index',   'users',            'weighbridge:analytics:parties',   4),
  ('weighbridge:analytics', '数据质量',   '/analytics/quality',        'weighbridge/analytics/quality/index',   'shield-check',     'weighbridge:analytics:quality',   5),
  ('weighbridge:analytics', '客户对账',   '/analytics/reconciliation', 'weighbridge/analytics/statement/index', 'file-search',      'weighbridge:analytics:statement', 6),
  ('weighbridge:analytics', '酒糟统计',   '/distiller-grains',         'distiller-grains/index',                'chart',            'distiller-grains',                7),
  ('weighbridge:analytics', '粮食统计',   '/material-stats/other',     'material-stats/other/index',            'chart',            'material-stats:other',            8),
  ('weighbridge:analytics', '木片统计',   '/material-stats/wood-chips','material-stats/wood-chips/index',       'chart',            'material-stats:wood-chips',       9),
  ('weighbridge:analytics', '酒曲统计',   '/material-stats/koji',      'material-stats/koji/index',             'chart',            'material-stats:koji',            10),

  -- 四、业财管理 (12)
  ('finance', '资金与欠票总览', '/finance/dashboard',   'finance/dashboard/index',   'layout-dashboard',   'finance:dashboard',       1),
  ('finance', '合同台账',       '/finance/contracts',   'finance/contracts/index',   'file-text',          'finance:contracts',       2),
  ('finance', '付款申请',       '/finance/requests',    'finance/requests/index',    'clipboard-list',     'finance:requests',        3),
  ('finance', '审批中心',       '/finance/approvals',   'finance/approvals/index',   'clipboard-check',    'finance:approvals',       4),
  ('finance', '出纳待付队列',   '/finance/cashier',     'finance/cashier/index',     'receipt-text',       'finance:cashier',         5),
  ('finance', '资金账户',       '/finance/accounts',    'finance/accounts/index',    'building-2',         'finance:accounts',        6),
  ('finance', '发票与核销',     '/finance/invoices',    'finance/invoices/index',    'file-spreadsheet',   'finance:invoices',        7),
  ('finance', '记账确认与导出', '/finance/bookkeeping', 'finance/bookkeeping/index', 'shield-check',       'finance:bookkeeping',     8),
  ('finance', '欠票风控报表',   '/finance/reports',     'finance/reports/index',     'chart',              'finance:reports',         9),
  ('finance', '酒糟结算',       '/grain-settlement',    'grain-settlement/index',    'clipboard-list',     'grain-settlement',       10),
  ('finance', '审批流配置',     '/finance/workflow',    'finance/workflow/index',    'sliders-horizontal', 'finance:workflow:config',11),
  ('finance', '业财基础档案',   '/finance/master',      'finance/master/index',      'settings2',          'finance:master',         12),

  -- 五、门卫巡更 (4)
  ('patrol', '实时监控看板',   '/patrol/dashboard', 'patrol/dashboard/index', 'layout-dashboard',   'patrol:dashboard', 1),
  ('patrol', '排班与点位配置', '/patrol/config',    'patrol/config/index',    'sliders-horizontal', 'patrol:config',    2),
  ('patrol', '巡更记录与漏检', '/patrol/records',   'patrol/records/index',   'clipboard-list',     'patrol:records',   3),
  ('patrol', '巡检路线回放',   '/patrol/timeline',  'patrol/timeline/index',  'route',              'patrol:timeline',  4),

  -- 六、系统管理 (9)
  ('system', '用户管理', '/system/user',         'system/user/index',         'user',       'system:user',         1),
  ('system', '角色管理', '/system/role',         'system/role/index',         'shield',     'system:role',         2),
  ('system', '菜单管理', '/system/menu',         'system/menu/index',         'menu',       'system:menu',         3),
  ('system', '部门管理', '/system/dept',         'system/dept/index',         'building2',  'system:dept',         4),
  ('system', '通知管理', '/system/notification', 'system/notification/index', 'notice',     'system:notification', 5),
  ('system', '公告管理', '/system/announcement', 'system/announcement/index', 'file-text',  'system:announcement', 6),
  ('system', '字典管理', '/system/dict',         'system/dict/index',         'book-open',  'system:dict',         7),
  ('system', '配置管理', '/system/config',       'system/config/index',       'settings2',  'system:config',       8),
  ('system', '文件管理', '/system/file',         'system/file/index',         'file',       'system:file',         9),

  -- 七、运维与日志 (3)
  ('ops', '登录日志',   '/system/login-log', 'system/login-log/index', 'log-in',         'system:login-log', 1),
  ('ops', '操作日志',   '/system/oper-log',  'system/oper-log/index',  'clipboard-list', 'system:oper-log',  2),
  ('ops', '服务器监控', '/monitor/server',   'monitor/server/index',   'monitor',        'monitor:server',   3)
) AS v(parent_code, menu_name, path, component, icon, permission_code, sort_order)
JOIN sys_menu p ON p.permission_code = v.parent_code AND p.deleted = 0
ON CONFLICT (permission_code) DO UPDATE
SET parent_id    = EXCLUDED.parent_id,
    menu_name    = EXCLUDED.menu_name,
    menu_type    = 'MENU',
    path         = EXCLUDED.path,
    component    = EXCLUDED.component,
    external_url = NULL,
    icon         = EXCLUDED.icon,
    sort_order   = EXCLUDED.sort_order,
    visible      = 1,
    status       = 1,
    is_builtin   = 1,
    remark       = NULL,
    deleted      = 0,
    update_time  = CURRENT_TIMESTAMP;

-- 4.1 迁移历史角色（含自定义角色）持有的周期子菜单权限到对应单页菜单及「统计分析」目录。
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT rm.role_id, target.id
FROM sys_role_menu rm
JOIN sys_menu legacy ON legacy.id = rm.menu_id
JOIN sys_menu target ON target.deleted = 0
  AND target.permission_code = CASE
    WHEN legacy.permission_code IN (
      'distiller-grains:today', 'distiller-grains:yesterday', 'distiller-grains:week',
      'distiller-grains:last-week', 'distiller-grains:month', 'distiller-grains:last-month',
      'distiller-grains:detail'
    ) THEN 'distiller-grains'
    WHEN legacy.permission_code LIKE 'material-stats:other:%' THEN 'material-stats:other'
    WHEN legacy.permission_code LIKE 'material-stats:wood-chips:%' THEN 'material-stats:wood-chips'
    WHEN legacy.permission_code LIKE 'material-stats:koji:%' THEN 'material-stats:koji'
  END
ON CONFLICT (role_id, menu_id) DO NOTHING;

INSERT INTO sys_role_menu (role_id, menu_id)
SELECT DISTINCT rm.role_id, analytics_dir.id
FROM sys_role_menu rm
JOIN sys_menu legacy ON legacy.id = rm.menu_id
JOIN sys_menu analytics_dir ON analytics_dir.permission_code = 'weighbridge:analytics' AND analytics_dir.deleted = 0
WHERE legacy.permission_code IN (
    'distiller-grains:today', 'distiller-grains:yesterday', 'distiller-grains:week',
    'distiller-grains:last-week', 'distiller-grains:month', 'distiller-grains:last-month',
    'distiller-grains:detail'
  )
  OR legacy.permission_code LIKE 'material-stats:other:%'
  OR legacy.permission_code LIKE 'material-stats:wood-chips:%'
  OR legacy.permission_code LIKE 'material-stats:koji:%'
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- 4.2 清理过时菜单节点（周期子菜单、日志旧目录、监控旧目录、已退役示例菜单）。
DELETE FROM sys_role_menu
WHERE menu_id IN (
  SELECT id FROM sys_menu
  WHERE is_builtin = 1
    AND (
      permission_code IN (
        'distiller-grains:today', 'distiller-grains:yesterday', 'distiller-grains:week',
        'distiller-grains:last-week', 'distiller-grains:month', 'distiller-grains:last-month',
        'distiller-grains:detail', 'system:log', 'monitor', 'examples'
      )
      OR permission_code LIKE 'material-stats:%:%'
      OR permission_code LIKE 'examples:%'
    )
);

DELETE FROM sys_menu
WHERE is_builtin = 1
  AND (
    permission_code IN (
      'distiller-grains:today', 'distiller-grains:yesterday', 'distiller-grains:week',
      'distiller-grains:last-week', 'distiller-grains:month', 'distiller-grains:last-month',
      'distiller-grains:detail', 'system:log', 'monitor', 'examples'
    )
    OR permission_code LIKE 'material-stats:%:%'
    OR permission_code LIKE 'examples:%'
  );

-- 5. 重建全部 14 个操作权限节点（BUTTON，visible=0）。
INSERT INTO sys_menu (parent_id, menu_name, menu_type, path, component, external_url, icon, permission_code, sort_order, visible, status, is_builtin, remark)
SELECT p.id, v.menu_name, 'BUTTON', NULL, NULL, NULL, NULL, v.permission_code, v.sort_order, 0, 1, 1, NULL
FROM (VALUES
  ('grain-intake:trips',     '登记与更正',     'grain-intake:trip-edit',        1),
  ('grain-intake:trips',     '目测记录',       'grain-intake:visual',           2),
  ('grain-intake:trips',     '确认卸粮',       'grain-intake:unload',           3),
  ('grain-intake:trips',     '关联磅单',       'grain-intake:ticket',           4),
  ('laboratory:inspections', '化验录入与作废', 'laboratory:inspect',            1),
  ('grain-intake:permits',   '开具出门证',     'grain-intake:issue-permit',     1),
  ('grain-intake:permits',   '审批出门证',     'grain-intake:approve-permit',   2),
  ('grain-intake:permits',   '确认出厂',       'grain-intake:release',          3),
  ('grain-intake:granaries', '编辑仓库',       'grain-intake:granaries:manage', 1),
  ('finance',                '全公司单据视野', 'finance:scope:all',             0),
  ('grain-settlement',       '酒糟定价',       'grain-settlement:price',        1),
  ('grain-settlement',       '结算审核与核销', 'grain-settlement:audit',        2),
  ('grain-settlement',       '客户账号绑定',   'grain-settlement:bind',         3),
  ('patrol',                 '巡更打卡',       'patrol:punch',                  0)
) AS v(parent_code, menu_name, permission_code, sort_order)
JOIN sys_menu p ON p.permission_code = v.parent_code AND p.deleted = 0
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

-- 6. 按标准权限矩阵重建 11 个内置角色的权限绑定（DG_CUSTOMER 保持零绑定）。
DELETE FROM sys_role_menu
WHERE role_id IN (
  SELECT id FROM sys_role
  WHERE role_code IN ('ADMIN', 'GM', 'FINANCE', 'CASHIER', 'BIZ_STAFF', 'STORE', 'LAB', 'GUARD', 'PATROL', 'PATROL_ADMIN', 'DG_CUSTOMER')
);

-- ADMIN：全量启用菜单与按钮
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM sys_role r
CROSS JOIN sys_menu m
WHERE r.role_code = 'ADMIN' AND r.deleted = 0
  AND m.deleted = 0 AND m.status = 1
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- 业务岗位角色默认菜单与操作权限（含对应祖先目录）
INSERT INTO sys_role_menu (role_id, menu_id)
SELECT r.id, m.id
FROM (VALUES
  -- GM（总经理）
  ('GM', 'finance'),
  ('GM', 'finance:scope:all'),
  ('GM', 'finance:dashboard'),
  ('GM', 'finance:contracts'),
  ('GM', 'finance:requests'),
  ('GM', 'finance:approvals'),
  ('GM', 'finance:reports'),
  ('GM', 'grain-settlement'),
  ('GM', 'grain-settlement:price'),
  ('GM', 'weighbridge:analytics'),
  ('GM', 'weighbridge:analytics:overview'),
  ('GM', 'weighbridge:analytics:flow'),
  ('GM', 'weighbridge:analytics:materials'),
  ('GM', 'weighbridge:analytics:parties'),
  ('GM', 'weighbridge:analytics:quality'),
  ('GM', 'weighbridge:analytics:statement'),
  ('GM', 'distiller-grains'),
  ('GM', 'material-stats:other'),
  ('GM', 'material-stats:wood-chips'),
  ('GM', 'material-stats:koji'),
  ('GM', 'weighbridge'),
  ('GM', 'weighbridge:tickets'),
  ('GM', 'weighbridge:tasks'),

  -- FINANCE（财务）
  ('FINANCE', 'finance'),
  ('FINANCE', 'finance:scope:all'),
  ('FINANCE', 'finance:dashboard'),
  ('FINANCE', 'finance:contracts'),
  ('FINANCE', 'finance:requests'),
  ('FINANCE', 'finance:invoices'),
  ('FINANCE', 'finance:bookkeeping'),
  ('FINANCE', 'finance:reports'),
  ('FINANCE', 'finance:master'),
  ('FINANCE', 'grain-settlement'),
  ('FINANCE', 'grain-settlement:audit'),
  ('FINANCE', 'weighbridge:analytics'),
  ('FINANCE', 'weighbridge:analytics:overview'),
  ('FINANCE', 'weighbridge:analytics:flow'),
  ('FINANCE', 'weighbridge:analytics:materials'),
  ('FINANCE', 'weighbridge:analytics:parties'),
  ('FINANCE', 'weighbridge:analytics:quality'),
  ('FINANCE', 'weighbridge:analytics:statement'),
  ('FINANCE', 'distiller-grains'),
  ('FINANCE', 'material-stats:other'),
  ('FINANCE', 'material-stats:wood-chips'),
  ('FINANCE', 'material-stats:koji'),
  ('FINANCE', 'weighbridge'),
  ('FINANCE', 'weighbridge:tickets'),
  ('FINANCE', 'weighbridge:tasks'),
  ('FINANCE', 'weighbridge:parties'),
  ('FINANCE', 'grain-intake'),
  ('FINANCE', 'grain-intake:deduction-rules'),

  -- CASHIER（出纳）
  ('CASHIER', 'finance'),
  ('CASHIER', 'finance:scope:all'),
  ('CASHIER', 'finance:requests'),
  ('CASHIER', 'finance:cashier'),
  ('CASHIER', 'finance:accounts'),

  -- BIZ_STAFF（业务员）
  ('BIZ_STAFF', 'finance'),
  ('BIZ_STAFF', 'finance:contracts'),
  ('BIZ_STAFF', 'finance:requests'),

  -- STORE（库管员）
  ('STORE', 'grain-intake'),
  ('STORE', 'grain-intake:trips'),
  ('STORE', 'grain-intake:trip-edit'),
  ('STORE', 'grain-intake:visual'),
  ('STORE', 'grain-intake:unload'),
  ('STORE', 'grain-intake:ticket'),
  ('STORE', 'laboratory:inspections'),
  ('STORE', 'grain-intake:permits'),
  ('STORE', 'grain-intake:issue-permit'),
  ('STORE', 'grain-intake:approve-permit'),
  ('STORE', 'grain-intake:granaries'),
  ('STORE', 'grain-intake:granaries:manage'),
  ('STORE', 'weighbridge'),
  ('STORE', 'weighbridge:tickets'),
  ('STORE', 'weighbridge:tasks'),
  ('STORE', 'weighbridge:analytics'),
  ('STORE', 'material-stats:other'),
  ('STORE', 'material-stats:wood-chips'),
  ('STORE', 'material-stats:koji'),

  -- LAB（化验员）
  ('LAB', 'grain-intake'),
  ('LAB', 'grain-intake:trips'),
  ('LAB', 'grain-intake:visual'),
  ('LAB', 'laboratory:inspections'),
  ('LAB', 'laboratory:inspect'),

  -- GUARD（门卫/保安）
  ('GUARD', 'grain-intake'),
  ('GUARD', 'grain-intake:trips'),
  ('GUARD', 'grain-intake:permits'),
  ('GUARD', 'grain-intake:release'),

  -- PATROL（巡更员）
  ('PATROL', 'patrol'),
  ('PATROL', 'patrol:punch'),

  -- PATROL_ADMIN（巡更管理员）
  ('PATROL_ADMIN', 'patrol'),
  ('PATROL_ADMIN', 'patrol:punch'),
  ('PATROL_ADMIN', 'patrol:dashboard'),
  ('PATROL_ADMIN', 'patrol:config'),
  ('PATROL_ADMIN', 'patrol:records'),
  ('PATROL_ADMIN', 'patrol:timeline')
) AS grant_map(role_code, permission_code)
JOIN sys_role r ON r.role_code = grant_map.role_code AND r.deleted = 0
JOIN sys_menu m ON m.permission_code = grant_map.permission_code AND m.deleted = 0
ON CONFLICT (role_id, menu_id) DO NOTHING;

-- +goose Down
-- 本次角色合并（BOSS/DG_OWNER -> GM）及菜单重组涉及线上权限结构切换，禁止静默空回滚，请通过发布前数据库备份执行回滚。
SELECT 1 / 0;
