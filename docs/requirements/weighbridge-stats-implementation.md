# 过磅统计准确性与多端一致性实施报告

2026-12-12 · 已完成 P0-1、P0-2 及 P1-1 至 P1-4 专项整改、真实 Docker PostgreSQL 集成验收、后端/Web/APP 全量静态与单测/构建、Playwright 真实浏览器页面与 CSV 下载验证以及最终独立代码审查。

---

## 1. P0 / P1 专项整改逐项结果

| 编号 | 问题描述 | 修复与验证结果 | 修改位置 |
| --- | --- | --- | --- |
| P0-1 | `query.go` 每日汇总 SQL `Group("1")` 被 GORM 转义为 `GROUP BY "1"` 在 PostgreSQL 报错 `SQLSTATE 42703`，且 `base` 查询条件可能污染后续分页查询 | **已修复并实库通过**。`TicketPage` 内计数、每日汇总与分页明细均通过 `base.Session(&gorm.Session{})` 克隆独立 Session；`Group(dateExpr)` 与 `Order(dateExpr + " DESC")` 使用完整表达式；保留 `RepeatableRead` 只读事务与 `businessDate=true` 切换。 | [query.go](file:///home/wangjian/project/golang/company/fenchichun/server/internal/weighbridge/query.go) |
| P0-2 | `TestPostgresWeighbridgeStatsConsistencyT01ToT12` 的 `schemaVersion=3` 重开单缺少 `PreviousFinalGross` / `PreviousFinalTare` / `PreviousFinalNet` / `PreviousNetAdjustment` | **已修复并实库通过**。从原单 `T03-2` 快照提取全部原重量字段写入重开单 `T03-3`，未放宽任何生产校验；同时补强了作废后重开前（30t）与重开后（55t）、同日 65 张第 1/2/4 页一致、人工补单 `businessDate` 切分、跨厂临时主体 5 场景及 CSV `2.010` 校验。 | [weighbridge_stats_consistency_integration_test.go](file:///home/wangjian/project/golang/company/fenchichun/server/integration/weighbridge_stats_consistency_integration_test.go) |
| P1-1 | APP 连接旧服务端未返回 `days` 时回退本地计算，可能把分页局部数据误展示为全天合计；旧服务端忽略 `dateMode` 时自然日页面可能误报 | **已修复并单测通过**。`groupTicketsByDay` 仅在服务端返回 `days` 或明确已加载全量记录（`allLoaded === true`）时展示日合计，否则 `summaryAvailable: false` 并显示「已加载 N 条」（不以 `0` 掩盖）；Web 与 APP 物料统计检测响应缺少 `dateMode` 时提示旧服务端不支持自然日口径。 | [display.ts](file:///home/wangjian/project/golang/company/fenchichun/app/src/features/weighbridge/display.ts)、[records.tsx](file:///home/wangjian/project/golang/company/fenchichun/app/app/weighbridge/records.tsx)、[MaterialStatsScreen.tsx](file:///home/wangjian/project/golang/company/fenchichun/app/src/features/material-stats/MaterialStatsScreen.tsx)、[MaterialStatsPage.tsx](file:///home/wangjian/project/golang/company/fenchichun/web/src/pages/material-stats/MaterialStatsPage.tsx) |
| P1-2 | Web 酒糟导出未明确传入 `exportVersion=2`，服务端默认返回旧格式 | **已修复并验证**。`DistillerGrainsPage` 导出明确传 `exportVersion: 2` 与 `dateMode`（保留 `exportVersion=1` 向后兼容）；`DistillerGrainsPage.test.tsx` 与 Playwright 均已验证参数及 `2.010` 精确三位小数 CSV 输出。 | [DistillerGrainsPage.tsx](file:///home/wangjian/project/golang/company/fenchichun/web/src/pages/distiller-grains/DistillerGrainsPage.tsx)、[DistillerGrainsPage.test.tsx](file:///home/wangjian/project/golang/company/fenchichun/web/tests/distiller-grains/DistillerGrainsPage.test.tsx) |
| P1-3 | 酒糟日期口径行为核对 | **已核对并如实记录**。Web 与 APP 酒糟统计均默认 `dateMode='business'`（凌晨 03:00 切日）；当用户手动切换为自然日时，两端均实际传递 `dateMode='calendar'` 给服务端，同步改变查询窗口、日分组、区间汇总及 CSV 导出。**该交互作用范围在 Spec 第 4 节仍属待用户最终确认事项，暂保留现有可切换实现而不将其标记为已确认定版规则。** | [DistillerGrainsPage.tsx](file:///home/wangjian/project/golang/company/fenchichun/web/src/pages/distiller-grains/DistillerGrainsPage.tsx)、[MaterialStatsScreen.tsx](file:///home/wangjian/project/golang/company/fenchichun/app/src/features/material-stats/MaterialStatsScreen.tsx) |
| P1-4 | 未归并临时主体在跨厂区存在相同 `T-P-*` 编码时，筛选、汇总与下拉选项存在混单风险 | **已修复并实库通过**。新增 `scopedReportingPartyCode` 与 `scopedReportingPartyOptionName`：未归并临时主体按 `site_code:party_code` 隔离并在选项名称附带厂区标识，已归并主体统一收敛至 `formal_party_code`（停用仍可查历史、改名取最新名称），原票面 `partyCode`/`partyName` 保持不变。 | [temporary_party.go](file:///home/wangjian/project/golang/company/fenchichun/server/internal/weighbridge/temporary_party.go)、[material_stats_repository.go](file:///home/wangjian/project/golang/company/fenchichun/server/internal/weighbridge/material_stats_repository.go)、[distiller_grains_repository.go](file:///home/wangjian/project/golang/company/fenchichun/server/internal/weighbridge/distiller_grains_repository.go) |

---

## 2. A1–A9 审查问题最终状态

| 编号 | 问题摘要 | 最终状态 |
| --- | --- | --- |
| A1 | 木片、粮食、酒曲自然日统计窗口错误 | **已完成**（服务端 `dateMode=calendar` + `report` 单请求，Web/APP 同步消费，实库与单测通过） |
| A2 | APP 作废参与净重、分页改变日合计、首页失败显示 0 | **已完成**（`includeDailySummary=true` + 旧端全量证明回退 + 首页 `status=valid` 与状态分离） |
| A3 | 跨厂区同号磅单定位与行键冲突 | **已完成**（统一使用 `siteCode + ticketNo` 组合键，实库与前端单测通过） |
| A4 | APP 查询分组与详情时间不一致、UTC `Z` 截取误判 | **已完成**（统一按 `issuedAt` 北京日期分组、保留回磅/首磅时刻与「补单」徽标、消除 ISO 截取） |
| A5 | 粮食排除集合范围待确认 | **待业务确认**（已收口至服务端 `materialReportRegistry["grain"]`，暂保留原排除集合不变） |
| A6 | 通用物料与酒糟报表临时主体归并及跨厂隔离 | **已完成**（已归并按正式主体合并，未归并按 `site_code:party_code` 隔离，实库 5 场景通过） |
| A7 | Web 首页未同步 `null` 当 0、滞后提示与跨日/跨月刷新 | **已完成**（`尚未同步` / `滞后` / 正常 `0` 分离 + 北京日期自动刷新，单测与 Playwright 通过） |
| A8 | APP 重复选同日清空、分页错误覆盖列表、候选失败误报、默认同步差异 | **已完成**（`MaterialStatsScreen` / `records.tsx` / `trips/[id].tsx` 均已修复并单测覆盖） |
| A9 | 酒糟自然日切换作用范围与 CSV 两位小数累计误差 | **精度已修复，切换范围待确认**（服务端整数毫吨汇总 + Web 接入 `exportVersion=2` 三位小数，`2.010` 实库与 Playwright 验证通过；切换语义保持现行同步联动，待确认） |

---

## 3. T01–T12 验收用例实际验证结果

| 用例 | 实际执行验证与结果 |
| --- | --- |
| T01 | **PASS**（Docker PostgreSQL `TestPostgresWeighbridgeStatsConsistencyT01ToT12` 实测 12 日自然日 3 车 60t vs 业务日 3 车 65t；Web/APP 单测覆盖） |
| T02 | **PASS**（Go `stats_window_test.go`、Web `time.test.ts`、APP `weighbridge-time.test.ts` 实测 00:00/02:59:59/03:00/跨月/跨年/UTC `Z`） |
| T03 | **PASS**（Docker PostgreSQL 实测原单作废后新单未到 30t；完整快照重开新单到达后 2 车有效 55t、作废 1；APP `weighbridge-display.test.ts` 覆盖） |
| T04 | **PASS**（Docker PostgreSQL 实测同日 65 张第 1/2/4 页汇总均为 65 车 650t；APP 单测覆盖旧端局部隐藏与全量回退） |
| T05 | **PASS**（Docker PostgreSQL 实测两厂同号 `SAME-001` 不同车牌；Web/APP 单测与 Playwright 覆盖 `SITE-A`/`SITE-B` 同号渲染） |
| T06 | **PASS**（Docker PostgreSQL 实测人工补单 20 日回磅、21 日出单在 `businessDate=false` 与 `businessDate=true` 下的归期与汇总；APP 支持独立筛选与展示） |
| T07 | **PASS（保留现状）**（`material_stats_test.go` 验证 `report=grain` 兼容排除集合，待用户确认分类后切换） |
| T08 | **PASS**（Docker PostgreSQL 实测 A 厂归并、B 厂未归并、两厂同临时编码隔离、改名停用历史可查及 CSV 导出） |
| T09 | **PASS**（Web `DashboardPage.test.tsx` 与 Playwright 实测未同步 `—` / `尚未同步`、部分同步 `已同步 1/2 个厂区` 与 `滞后`） |
| T10 | **PASS**（APP `MaterialStatsScreen.tsx` / `records.tsx` / `trips/[id].tsx` 逻辑修复与单测覆盖；真机手势交互待真机验证） |
| T11 | **PASS**（Docker PostgreSQL + `TestFormatDistillerTonnesRounding` + Playwright CSV 下载实测 `1.005t + 1.005t = 2.010t`） |
| T12 | **PASS**（Docker PostgreSQL + `material_stats_test.go` + APP `weighbridge-display.test.ts` 实测旧端省略 `summary`/`days`、冲突参数 400、旧端缺 `dateMode` 提示） |

---

## 4. 实际执行验证结果

1. **PostgreSQL 集成测试（Docker `postgres:17-alpine`，`BypassSandbox: true`）**
   - `go test -tags=integration -count=1 -v -run '^TestPostgresWeighbridgeStatsConsistencyT01ToT12$' ./integration`：**PASS**（7.56s / total 8.052s）。
   - `go test -tags=integration -count=1 -v -run 'TestPostgresDistillerGrains|TestPostgresWeighbridge' ./integration`：**PASS**（12.031s，含 `AnalyticsReadModel`、`DistillerGrains`、`SyncV5`、`TemporaryParty`、`Statement`、`StatsConsistency` 全部过磅集成用例）。
   - `task backend:integration`：除既有无关用例 `TestPostgresGrainIntakeLifecycle`（`grain_intake_integration_test.go:27: acceptance without verified supplier: <nil>`）失败外，其余全部通过。
2. **后端静态检查与单测**：`task backend:check`（`go test ./...` + `go vet ./...`）**PASS**；`task backend:swagger` 已更新 [docs.go](file:///home/wangjian/project/golang/company/fenchichun/server/docs/docs.go)、[swagger.json](file:///home/wangjian/project/golang/company/fenchichun/server/docs/swagger.json)、[swagger.yaml](file:///home/wangjian/project/golang/company/fenchichun/server/docs/swagger.yaml)。
3. **Web 端检查与构建**：在 `web/` 执行 `eslint .`、`tsc -b --pretty`、`vitest run`（32 个测试文件、141 项测试全部通过）、`vite build` **全部通过**（注：离线沙箱内直接运行 `pnpm` 会尝试联网校验包管理器签名，故先恢复依赖后直接运行本地二进制工具链完成验证）。
4. **移动 APP 检查**：`task app:check`（`eslint .` + `tsc --noEmit` + `vitest run` 13 个测试文件、58 项测试）**全部通过**。
5. **Playwright 无头浏览器验证（真实 Chromium + Vite 服务）**：验证首页未同步/滞后/部分同步、过磅单查询、木片统计（含供货商筛选与多厂同号）、粮食统计、酒曲统计、酒糟统计（切换 `自然日期`、客户筛选、点击「导出 Excel」校验 `exportVersion=2`、`dateMode=calendar`、`customerCode=C-P-0031` 及下载 CSV 含 `2.010`）**全部通过**（`PLAYWRIGHT_VERIFY_OK`）。
6. **未验证项目与原因**：员工 APP 的真机/模拟器 UI 交互与深浅色/弱网实测（当前容器无 Android 模拟器或真机连接）。

---

## 5. 最终独立代码审查结论

由独立只读审查 Agent 对最终工作区全部变更核查：**最终判定通过（PASS）**，无严重（P0）或中优先级（P1）阻塞问题；保留了其他 Session 在 `AGENTS.md`、`README.md`、`UI_REVIEW_CHECKLIST.md` 的改动，`miniprogram/` 未受任何修改。记录 2 项不阻塞合入的 P2 优化建议供后续迭代参考：
1. `MaterialStatsPage.tsx` 当 `legacyServer === true` 时，主指标卡已置为 `—` 并展示告警，其余副指标卡后续可同步置 `—`。
2. `query.go` 的 `applyTicketFilter` 在未来支持按未归并临时主体筛选普通磅单时可统一复用 `scopedReportingPartyCode`。
