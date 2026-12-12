# 过磅统计与多端一致性审查

2026-12-12，基于 fenchichun 的 3c9e997 及当时工作区。审查 Go 云端、Web、员工 APP，追踪酒糟手机网页历史记录与正式单据的边界。配套 [修订规格](weighbridge-stats-spec.md)。本报告中的吨数来自构造样本，不代表生产差额。

## 结论

优先修正通用物料报表的查询窗口、APP 有效单汇总和同号单据定位。未发现需要改写磅单快照或重新同步历史单据的证据。实际影响范围要用只读数据按厂、日、方向、单据键核对。以下路径相对仓库根目录，Go 文件名未带目录时均位于 server/internal/weighbridge/。

## 可复核的发现

| 编号 | 影响及触发条件 | 依据 |
| --- | --- | --- |
| A1 高 | 木片、粮食、酒曲均声称按自然日。服务端从首日 03:00 查到末日次日 03:00，Web 直接用该合计，APP 请求多一天再过滤，首日凌晨无法补回。多日区间影响首尾，逐日查询与整月查询可能不等 | material_stats_repository.go:42–54、distiller_grains.go:64、web/src/pages/material-stats/MaterialStatsPage.tsx:246–313、app/src/features/material-stats/MaterialStatsScreen.tsx:60–76、114–149 |
| A2 高 | APP 用已加载页的全部状态计算日合计。原单作废后重开会双计，分页时合计随加载改变。首页「今日过磅」直接用未筛状态的总行数，失败时也可能呈现 0 | app/src/features/weighbridge/display.ts:68–89、app/app/weighbridge/records.tsx:310–361、app/app/(tabs)/index.tsx:73、140。query.go:88 仅在传入状态时过滤 |
| A3 高 | 多个出单厂区同号时，APP 点击第二条可定位到第一条。Web 通用物料列表和 APP 物料列表也有重复行键风险，不能据此断言两处均打开错误详情 | app/app/weighbridge/records.tsx:361、app/src/features/material-stats/MaterialStatsCards.tsx:255、340、web/src/pages/material-stats/MaterialStatsPage.tsx:329。query.go:161 按出单厂区和单号定位 |
| A4 高 | APP 正式查询按出单日取数，按回磅或首磅日分组，详情又使用确认时间。跨日补单可落在筛选区间外的组，且看不到补单标识。ISO 字符串直接截取还会误判 UTC 时间 | management.go:174–189、query.go:104、app/src/features/weighbridge/display.ts:25–43、WeighSlipRow.tsx:16、app/app/weighbridge/records.tsx:89–107、app/src/features/material-stats/utils.ts:107–121 |
| A5 高风险，范围待确认 | 两端粮食均排除 0002、0006、0008，剩余全部计入。种子中 0004 基酒、0005 成品白酒也会命中。只有存在相关有效磅单时才影响吨数 | web/src/pages/material-stats/MaterialStatsPage.tsx:76、app/src/features/material-stats/configs.ts:31、server/migrations/seed/00010_weighbridge_master_data.sql:12–20 |
| A6 高 | 通用物料、酒糟报表用原 party_code 筛选和生成选项，归并后的正式主体查不到部分历史票。同名或跨厂临时编码还可能混淆。对账和分析已用 reportingPartyCode | material_stats_repository.go:39、90、118，distiller_grains_repository.go:25、64、88，statement_repository.go:133、analytics_repository.go:14。见[主体归并约定](weighbridge-temporary-party-spec.md) |
| A7 中 | Web 首页把未同步厂区的 null 当 0 并计入已接入厂区，未像任务页区分滞后。APP 今日日期、查询快捷日期及 Web 首页本月区间可跨午夜或月界后保持旧值 | tasks.go:230、web/src/pages/DashboardPage.tsx:43、102、248、385、web/src/pages/weighbridge/TasksPage.tsx:31、app/app/(tabs)/index.tsx:71、app/app/weighbridge/records.tsx:246 |
| A8 中 | APP 自定义日期点选同一天会先清空并进入加载态，日期值未变可导致 effect 不触发。分页错误先命中全屏错误分支。候选查询失败会误报空列表，默认同步差异且点选即提交 | app/src/features/material-stats/MaterialStatsScreen.tsx:188–213、293，app/src/components/shared/DatePickerModal.tsx:122–132，app/app/weighbridge/records.tsx:431，app/app/grain-intake/trips/[id].tsx:71、687–724 |
| A9 中 | 酒糟 Web 明示切换分组，APP 也仅重分组，均未改变业务窗口。CSV 始终用业务日期加实际时分，自然分组下无法直接逐日核对。两位吨数逐行舍入也可能与合计差 0.01 吨 | web/src/pages/distiller-grains/DistillerGrainsPage.tsx:448–456、480、534、720，distiller_grains_handler.go:100–111，app/src/features/material-stats/MaterialStatsScreen.tsx:265–290。原有分组行为本身不判错 |

## 其他链路核查

| 链路 | 核查结论与边界 |
| --- | --- |
| 厂云接收、重传、作废重开 | sync_v4_repository.go:122–200、332–346 检查重复位置、原单状态和重开关系。原单作废至新单到达之间暂少一单符合[现行约定](weighbridge-cloud-spec.md)。不能按车牌去重或推算缺失新单 |
| 待回磅、终止、已出单待上传 | tasks.go:190–230 分开查询，仅 awaiting_second 计入等待。server/internal/grainoutbound/repository.go:545 按用户和操作时间查手机网页历史，不能当作有效票据总数 |
| 正式查询、有效汇总 | query.go:124–161、251–260 列表可含作废，TicketTotals 强制 valid，按方向、物料、归并主体分组，缺少每日维度。Web TicketsPage.tsx:277 使用组合键和服务端分页总数，未见 APP 逐页加总逻辑 |
| Web 首页、经营分析 | DashboardPage.tsx:63 调用 overview。analytics_repository.go:95–104、192–240 按出单时间并区分有效流量和作废指标。analytics_quality_repository.go:156–164 区分重开与人工重量。符合[分析规格](analytics-spec.md)，不应整体改为回磅日 |
| 对账、导出 | statement_repository.go:127–161 只取有效单，人工补单按实际回磅，其余按出单。statement_handler.go:147–251 导出保留两种主体和日期。analytics_handler.go:269 起有独立 CSV，物料分析导出超过 50000 行拒绝。酒糟页面虽有 exportExcel 函数，实际下载 CSV。未逐份打开生产文件 |
| 原粮入厂与放行 | server/internal/grainintake/repository.go:487–546、823、1002–1036 在关联与办理时复核有效性，候选限定同厂、同车、入厂、未占用，最多 200 条。取消流转单时第 924 行清空 TicketID。保留服务端最终校验，不能凭缓存放行 |

## 复核样本与测试记录

- 用北京时间 12 月 12 日 01:00、08:00、15:00 和 13 日 01:00 的 10、20、30、15 吨有效木片单。自然日应为 60 吨。按仓库 SQL 边界模拟返回后三条，调用现有 APP summarizeRecords 得 65 吨（对应 Web 直接使用的服务端合计），再调用 filterRecordsByCalendarRange 得 50 吨。未实际执行 PostgreSQL 查询。
- 直接调用 APP groupTicketsByDay，30 吨有效、25 吨作废、25 吨重开有效，输出 80.00 吨，应为 55.00。businessDateOf 对 2026-12-11T19:00:00Z 返回 11 日，实际为北京时间 12 日 03:00，应归 12 日。
- APP 两个 Vitest 文件 material-stats、weighbridge-display 共 14 项通过。Web 的 tests/analytics、tests/weighbridge、tests/distiller-grains、tests/grain-intake 共 11 文件 49 项通过，有 jsdom 伪元素及 Ant Design 弃用警告。Go 使用 go test -count=1 检查 internal/weighbridge、internal/grainintake、internal/grainoutbound 三包均通过。现有测试通过不覆盖上述组合情形。
- 未启用需独立数据库的 PostgreSQL 测试，未访问生产库、进行厂云联调或真机验证。审查覆盖云端接收及消费路径，不对独立地磅仓库或仪表采集作结论。
