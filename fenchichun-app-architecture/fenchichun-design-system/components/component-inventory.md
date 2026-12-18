# Component Inventory

此清单是项目公共组件的唯一目标目录（SSOT）。实施前先盘点仓库现有实现，避免重复造轮子。

## 1. Primitive Components (`components/ui`)

以当前安装的 React Native Reusables 版本实际提供的组件为准，按需引入并适配本规范 Token：

- `Button`、`Text`、`Label`
- `Input`、`Textarea`、`Select`、`Checkbox`、`Radio`、`Switch`
- `Card`、`Separator`、`Avatar`
- `Dialog`、`Sheet`（见注）、`Tabs`

> **注（Sheet 选型）**：React Native Reusables 并非所有版本均内置完整手势 Bottom Sheet。团队应在 Phase 1 明确统一采用 `@gorhom/bottom-sheet` 或封装原生 `Modal` Sheet，并通过 `components/ui/sheet` 对外暴露统一 API。

## 2. Shared Components (`components/shared`, `components/feedback`, `components/navigation`)

| 组件 | 职责边界 |
|---|---|
| `PageContainer` | 基础布局容器：统一处理水平边距、安全区与宽屏最大宽度（`max-w-*`） |
| `ScreenScaffold` | 完整页面骨架：组合 `PageContainer`、固定顶栏（`TopBar` / `BrandHeader`）、滚动区、`OfflineBanner` 与底部 `StickyActionBar`；按聚焦页与 `branded` 状态同步状态栏深浅字色 |
| `PageHeader` / `TopBar` | 页面顶部栏：二级页默认固定在滚动区上方（返回、标题、轻量右侧动作或「更多 `···`」） |
| `DetailHero` | 核心单据详情页顶部紧凑深藏青摘要头（无插画）：展示对象名、核心等宽大数字、状态与关键指标 |
| `SectionCard` / `FormSection` | 无外边框纯白 `rounded-2xl` 分组容器（深色模式微描边），统一承载详情分组、表单分组与列表分组 |
| `SectionHeader` | 页面内分组标题与右侧次级动作 |
| `StickyActionBar` | 固定在底部安全区的主次操作栏（严格 ≤ 2 按钮，键盘弹起不强行顶起挤压视野） |
| `FloatingActionDock` | 方向 2 悬浮操作底岛：单主操作纯香槟金全圆角胶囊，双操作纤细深藏青底岛（`p-1`）左次右主 |
| `FloatingActionButton` | 列表页右下角深藏青配香槟金圆形 `+` 徽标悬浮胶囊（单手拇指热区的高频新建/发起入口） |
| `FilterBar` | 列表顶部筛选条（方案 B+C）：3~4 个高频文字主 Tab（香槟金短指示横条）+ 右侧「筛选 ▾」抽屉入口 |
| `FilterSheet` / `FilterOptionGroup` | 方向 2 通用多维筛选抽屉与 2/3 列无边框柔和选项网格（支持单选、多选与「重置 + 查看结果」胶囊底栏） |
| `PeriodBar` | 常用时段切换条（今天 / 本周 / 本月 / 自定义）与自定义起止日期入口，支持 `navy` / `default` 双态 |
| `GroupedList` | 标准业务虚拟列表壳：自动封装连续浮影白卡、计数小条、下拉刷新、触底加载、空/错/骨架态与 FAB 避让 |
| `MetricSummaryStrip` | 2~4 栏等宽指标条（带竖向细分割线与 `tabular-nums`），支持 `surface` 纯白浮影与 `navy` 毛玻璃双态 |
| `HeroFormStage` | 方向 2 表单顶部深藏青焦点舞台：承载核心香槟金大主值与毛玻璃主选择胶囊，底部平直供首卡 `-mt-4` 上叠 |
| `FormRow` / `FormInputRow` | 方向 2 无灰框纯白表单交互行与书写行（左柔和标签、右值与轻箭头） |
| `FormChoiceRow` / `FormSwitchRow` | 方向 2 行内 2~4 项轻选胶囊与统一样式开关/勾选行（支持 `standalone` 柔和提醒卡） |
| `ProgressBar` | 精致纤细进度条（默认暖铜色），用于合同执行进度等轻量指标展示 |
| `RecordRow` / `StepDots` | 业务单据统一列表项（含左侧柔和业务色块图标、降噪状态与等宽主值）及紧凑点状步骤条 |
| `KeyValueGroup` | 详情页统一属性键值列表（替代各页面私有 `InfoRow`） |
| `Timeline` | 审批轨迹与业务流转进度时间轴 |
| `AppNavigation` | 响应式导航容器（Compact 底部 Tab / Medium Rail / Expanded 侧边栏） |
| `StatusBadge` | 语义状态标签（默认无边框柔和色块 `soft`，深蓝底 `frosted`，按需提供 `outline` 态） |
| `SearchBar` | 统一搜索输入框与清除操作（支持 `surface` / `filled` / `navy` 三态） |
| `FormField` | 表单项包装：上置 Label、必填标识、Description、Error 提示与可访问关联，配合浅灰填充槽控件使用 |
| `ConfirmDialog` | 标准二次确认弹窗（`rounded-3xl` 无硬框柔影 + 底部全圆角胶囊按钮，含危险操作警示态） |
| `EmptyState` | 查询成功但无数据的占位与 `tonal` 圆角胶囊引导操作 |
| `ErrorState` | 无硬框柔和底色加载/操作失败展示（明确原因 + `tonal` 圆角胶囊重试） |
| `LoadingState` / `ListSkeleton` | 统一加载态与匹配 `RecordRow` 轮廓的柔和骨架占位卡片 |
| `OfflineBanner` | 无硬框柔和底色页面顶部离线/同步异常横幅 |
| `NetworkStatus` | 紧凑网络与同步状态指示器（用于顶栏/工作台状态区） |

## 3. Business Components (`components/business`)

- `ApprovalRiskCard`（审批风控摘要卡：无框微影纯白卡 + 暖铜 `ProgressBar` + 等宽金额）
- `VehiclePlateInput`（车牌号专用输入与省份键盘策略）
- `PlateRecognitionView`（车牌拍摄与候选确认视图）
- `OCRResultReview`（OCR 识别结果人工复核与修正视图）
- `WeighingRecordItem`（过磅记录列表行，非 Card）
- `InboundOrderItem`（入厂单列表行/摘要项，避免默认卡片化）
- `MaterialInspectionForm`（原粮检验表单模块）
- `ExitPermitStatus`（出门放行状态展示）

## 4. 进入公共组件库的条件

1. 至少有两个明确复用场景，或具有跨业务稳定语义。
2. TypeScript API 清晰表达职责且不耦合特定业务 API。
3. 适用交互状态、Light/Dark 主题、字体缩放与响应式行为已验证。
4. 具备最小使用说明与基础测试。
