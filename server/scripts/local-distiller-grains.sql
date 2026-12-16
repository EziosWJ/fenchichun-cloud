-- Local development account for 酒糟统计.
-- Run after `task db:migrate`:
--   docker exec -i postgres psql -U postgres -d base_go_api < server/scripts/local-distiller-grains.sql
-- or `task db:seed:local-distiller-grains`.
-- The script is idempotent.
--   finance01  / finance123456   财务查看酒糟统计
BEGIN;

-- Roles are normally created by seed migrations. Keep the
-- inserts here so a fresh local database can be bootstrapped in one step.
INSERT INTO sys_role (role_name, role_code, status, is_builtin)
VALUES ('财务', 'FINANCE', 1, 0)
ON CONFLICT (role_code) DO NOTHING;

INSERT INTO sys_user (username, nickname, password, gender, dept_id, status, is_builtin, remark)
VALUES (
    'finance01',
    '财务',
    '$2a$10$6.lg1DzyRIRGPSbG8qgxNekrBnNQWFg63CKE4scdUc44yWPsDjoTG',
    'UNSPECIFIED',
    1,
    1,
    1,
    '酒糟统计财务测试账号'
)
ON CONFLICT (username) DO NOTHING;

INSERT INTO sys_user_role (user_id, role_id)
SELECT u.id, r.id
FROM sys_user u
JOIN sys_role r ON r.role_code = 'FINANCE' AND r.deleted = 0
WHERE u.username = 'finance01' AND u.deleted = 0
ON CONFLICT (user_id, role_id) DO NOTHING;

COMMIT;
