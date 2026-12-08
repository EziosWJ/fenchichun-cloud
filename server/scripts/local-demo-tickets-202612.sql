-- 本地联调演示单据：让移动端 酒曲情况 / 木片入库 / 其他物料 /
-- 酒糟统计 / 过磅单查询 在默认“今天/本周/本月”视图下都有数据。
--
-- 用法：
--   docker exec -i postgres psql -U postgres -d base_go_api \
--     < server/scripts/local-demo-tickets-202612.sql
--
-- 数据特征：
--   * 票号统一带 -T0xx 便于识别和清理；
--   * 业务日期以 03:00 为界，12-08 的票据均落在当天业务日内；
--   * 覆盖 12-04 ~ 12-08，默认今天 / 本周 / 本月视图都能看到数据；
--   * 幂等，可重复执行。

WITH seed (
  ticket_no, direction, plate, material_code, material_name, material_spec,
  party_code, party_name, net_mt, tare_mt, issued_at, driver, driver_phone
) AS (
  VALUES
    -- 2026-12-08（今天）
    ('SITE01-20261208-T001', 'outbound', '晋JN0429', 'C-M-0006', '酒糟', '湿糟 / 散装', 'C-P-0031', '张帅',                       18500, 13900, TIMESTAMPTZ '2026-12-08 06:15:00+08', '张帅',   '13800000001'),
    ('SITE01-20261208-T002', 'outbound', '晋JN0430', 'C-M-0006', '酒糟', '湿糟 / 散装', 'C-P-0066', '郝耀忠',                     21200, 14200, TIMESTAMPTZ '2026-12-08 07:05:00+08', '郝耀忠', '13800000002'),
    ('SITE01-20261208-T003', 'outbound', '晋JN0431', 'C-M-0006', '酒糟', '湿糟 / 散装', 'C-P-0067', '闫永斌',                     16800, 13600, TIMESTAMPTZ '2026-12-08 07:55:00+08', '闫永斌', '13800000003'),
    ('SITE01-20261208-T004', 'inbound',  '晋JU1969', 'C-M-0002', '酒曲', '散装 / 优级',  'C-P-0052', '满洲里市润达贸易有限公司',    20575, 13300, TIMESTAMPTZ '2026-12-08 06:30:00+08', '马超',   '13987819178'),
    ('SITE01-20261208-T005', 'inbound',  '陕AC7493', 'C-M-0002', '酒曲', '散装 / 优级',  'C-P-0001', '上海福里希尔食品有限公司',    15666, 12800, TIMESTAMPTZ '2026-12-08 08:10:00+08', '刘洋',   '13760017468'),
    ('SITE01-20261208-T006', 'inbound',  '陕AX6519', 'C-M-0008', '木片', '散装 / 生物质燃料', 'C-P-0006', '北京多美利贸易有限责任公司', 28400, 14600, TIMESTAMPTZ '2026-12-08 06:50:00+08', '王强',   '13800000004'),
    ('SITE01-20261208-T007', 'inbound',  '冀C24680', 'C-M-0008', '木片', '散装 / 生物质燃料', 'C-P-0011', '唐山曹妃甸',               31750, 15100, TIMESTAMPTZ '2026-12-08 08:30:00+08', '赵磊',   '13800000005'),
    ('SITE01-20261208-T008', 'inbound',  '鲁B67890', 'C-M-0010', '高粱', '散装',        'C-P-0003', '内蒙古大弘泰商贸有限责任公司', 25100, 14000, TIMESTAMPTZ '2026-12-08 07:20:00+08', '陈斌',   '13800000006'),
    ('SITE01-20261208-T009', 'inbound',  '晋A88888', 'C-M-0003', '稻壳', '散装 / 干燥',  'C-P-0011', '唐山曹妃甸',                 12300, 13500, TIMESTAMPTZ '2026-12-08 08:40:00+08', '孙浩',   '13800000007'),
    ('SITE01-20261208-T010', 'inbound',  '晋K66666', 'C-M-0007', '大麦', '散装',        'C-P-0020', '安庆智坤粮油有限公司',        19450, 13200, TIMESTAMPTZ '2026-12-08 08:50:00+08', '周杰',   '13800000008'),
    ('SITE01-20261208-T011', 'outbound', '晋JN0432', 'C-M-0005', '成品白酒', '53%vol / 500ml', 'C-P-0031', '张帅',                 9800,  15200, TIMESTAMPTZ '2026-12-08 07:35:00+08', '张帅',   '13800000001'),

    -- 2026-12-07
    ('SITE01-20261207-T001', 'outbound', '晋JN0429', 'C-M-0006', '酒糟', '湿糟 / 散装', 'C-P-0031', '张帅',                       17900, 13900, TIMESTAMPTZ '2026-12-07 08:20:00+08', '张帅',   '13800000001'),
    ('SITE01-20261207-T002', 'outbound', '晋JN0430', 'C-M-0006', '酒糟', '湿糟 / 散装', 'C-P-0066', '郝耀忠',                     22350, 14200, TIMESTAMPTZ '2026-12-07 09:10:00+08', '郝耀忠', '13800000002'),
    ('SITE01-20261207-T003', 'inbound',  '晋JU1969', 'C-M-0002', '酒曲', '散装 / 优级',  'C-P-0052', '满洲里市润达贸易有限公司',    18220, 13300, TIMESTAMPTZ '2026-12-07 07:40:00+08', '马超',   '13987819178'),
    ('SITE01-20261207-T004', 'inbound',  '陕AX6519', 'C-M-0008', '木片', '散装 / 生物质燃料', 'C-P-0006', '北京多美利贸易有限责任公司', 26700, 14600, TIMESTAMPTZ '2026-12-07 08:05:00+08', '王强',   '13800000004'),

    -- 2026-12-06
    ('SITE01-20261206-T001', 'inbound',  '陕AC7493', 'C-M-0002', '酒曲', '散装 / 优级',  'C-P-0070', '青岛众百盈商贸有限公司',      21005, 12800, TIMESTAMPTZ '2026-12-06 08:15:00+08', '刘洋',   '13760017468'),
    ('SITE01-20261206-T002', 'inbound',  '晋A88888', 'C-M-0002', '酒曲', '散装 / 优级',  'C-P-0001', '上海福里希尔食品有限公司',    14880, 13500, TIMESTAMPTZ '2026-12-06 09:30:00+08', '孙浩',   '13800000007'),
    ('SITE01-20261206-T003', 'inbound',  '冀C24680', 'C-M-0008', '木片', '散装 / 生物质燃料', 'C-P-0011', '唐山曹妃甸',               30120, 15100, TIMESTAMPTZ '2026-12-06 07:55:00+08', '赵磊',   '13800000005'),
    ('SITE01-20261206-T004', 'inbound',  '鲁B67890', 'C-M-0008', '木片', '散装 / 生物质燃料', 'C-P-0006', '北京多美利贸易有限责任公司', 24660, 14000, TIMESTAMPTZ '2026-12-06 10:20:00+08', '陈斌',   '13800000006'),
    ('SITE01-20261206-T005', 'inbound',  '晋K66666', 'C-M-0001', '豌豆', '散装 / 一级',  'C-P-0001', '上海福里希尔食品有限公司',    23400, 13200, TIMESTAMPTZ '2026-12-06 09:05:00+08', '周杰',   '13800000008'),
    ('SITE01-20261206-T006', 'inbound',  '陕AC7493', 'C-M-0003', '稻壳', '散装 / 干燥',  'C-P-0011', '唐山曹妃甸',                 11850, 12800, TIMESTAMPTZ '2026-12-06 10:40:00+08', '刘洋',   '13760017468'),

    -- 2026-12-05
    ('SITE01-20261205-T001', 'outbound', '晋JN0431', 'C-M-0006', '酒糟', '湿糟 / 散装', 'C-P-0067', '闫永斌',                     19100, 13600, TIMESTAMPTZ '2026-12-05 08:25:00+08', '闫永斌', '13800000003'),
    ('SITE01-20261205-T002', 'inbound',  '晋JU1969', 'C-M-0010', '高粱', '散装',        'C-P-0003', '内蒙古大弘泰商贸有限责任公司', 27800, 13300, TIMESTAMPTZ '2026-12-05 09:15:00+08', '马超',   '13987819178'),
    ('SITE01-20261205-T003', 'inbound',  '鲁B67890', 'C-M-0007', '大麦', '散装',        'C-P-0020', '安庆智坤粮油有限公司',        16950, 14000, TIMESTAMPTZ '2026-12-05 10:05:00+08', '陈斌',   '13800000006'),

    -- 2026-12-04
    ('SITE01-20261204-T001', 'inbound',  '陕AX6519', 'C-M-0002', '酒曲', '散装 / 优级',  'C-P-0070', '青岛众百盈商贸有限公司',      19700, 14600, TIMESTAMPTZ '2026-12-04 08:35:00+08', '王强',   '13800000004'),
    ('SITE01-20261204-T002', 'inbound',  '冀C24680', 'C-M-0008', '木片', '散装 / 生物质燃料', 'C-P-0011', '唐山曹妃甸',               29300, 15100, TIMESTAMPTZ '2026-12-04 09:45:00+08', '赵磊',   '13800000005'),
    ('SITE01-20261204-T003', 'outbound', '晋JN0429', 'C-M-0005', '成品白酒', '53%vol / 500ml', 'C-P-0031', '张帅',                 12500, 13900, TIMESTAMPTZ '2026-12-04 10:15:00+08', '张帅',   '13800000001')
)
INSERT INTO wb_cloud_ticket (
  site_code, issued_site_code, ticket_no, status, direction, plate, issued_at,
  material_code, party_code, final_net_milli_tonne, snapshot,
  material_name, material_spec, party_name, issued_date,
  original_gross_milli_tonne, original_tare_milli_tonne,
  final_gross_milli_tonne, final_tare_milli_tonne,
  first_confirmed_at, second_confirmed_at,
  weigh_interval_seconds, issued_lag_seconds,
  gross_source, tare_source, issuer_name, driver, driver_phone
)
SELECT
  'SITE01',
  'SITE01',
  ticket_no,
  'valid',
  direction,
  plate,
  issued_at,
  material_code,
  party_code,
  net_mt,
  jsonb_build_object(
    'entryType', 'manual_supplement',
    'ticketNo', ticket_no,
    'previousTicketNo', NULL,
    'title', '山西汾池春酒业有限公司过磅单',
    'plate', plate,
    'direction', direction,
    'materialCode', material_code,
    'materialName', material_name,
    'materialSpec', material_spec,
    'partyCode', party_code,
    'partyName', party_name,
    'firstConfirmedAt', issued_at - interval '60 minutes',
    'secondConfirmedAt', issued_at - interval '10 minutes',
    'issuedAt', issued_at,
    'issuerName', '李建国',
    'originalGross', to_char((net_mt + tare_mt) / 1000.0, 'FM9999990.000'),
    'originalTare', to_char(tare_mt / 1000.0, 'FM9999990.000'),
    'finalGross', to_char((net_mt + tare_mt) / 1000.0, 'FM9999990.000'),
    'finalTare', to_char(tare_mt / 1000.0, 'FM9999990.000'),
    'finalNet', to_char(net_mt / 1000.0, 'FM9999990.000'),
    'grossSource', 'collected',
    'tareSource', 'collected',
    'adjustmentRemark', '',
    'driver', driver,
    'driverPhone', driver_phone,
    'contactName', '',
    'contactPhone', ''
  )::text,
  material_name,
  material_spec,
  party_name,
  (issued_at AT TIME ZONE 'Asia/Shanghai')::date,
  net_mt + tare_mt,
  tare_mt,
  net_mt + tare_mt,
  tare_mt,
  issued_at - interval '60 minutes',
  issued_at - interval '10 minutes',
  1800,
  3600,
  'collected',
  'collected',
  '李建国',
  driver,
  driver_phone
FROM seed
ON CONFLICT (issued_site_code, ticket_no) DO NOTHING;

-- 执行后核对（只统计本脚本数据）：
-- SELECT material_code, direction, count(*), round(sum(final_net_milli_tonne) / 1000.0, 2) AS tons
-- FROM wb_cloud_ticket
-- WHERE ticket_no ~ '^SITE01-2026[0-9]{4}-T[0-9]{3}$'
-- GROUP BY 1, 2 ORDER BY 1, 2;

-- 清理本脚本数据（需要时执行）：
-- DELETE FROM wb_cloud_ticket
-- WHERE ticket_no ~ '^SITE01-2026[0-9]{4}-T[0-9]{3}$';
