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
| `ScreenScaffold` | 完整页面骨架：组合 `PageContainer`、`PageHeader`、滚动区、`OfflineBanner` 与键盘安全底部操作区 |
| `PageHeader` | 页面顶部栏：标题、返回按钮、右侧辅助操作 |
| `SectionHeader` | 页面内分组标题与右侧次级动作 |
| `AppNavigation` | 响应式导航容器（Compact 底部 Tab / Medium Rail / Expanded 侧边栏） |
| `StatusBadge` | 语义状态标签（消费状态色 `subtle/foreground/border` 配对 + 图标/文字） |
| `SearchBar` | 统一搜索输入框与清除操作 |
| `FormField` | 表单项包装：Label、必填标识、Description、Error 提示与可访问关联 |
| `ConfirmDialog` | 标准二次确认弹窗（含危险操作警示态） |
| `EmptyState` | 查询成功但无数据的占位与引导操作 |
| `ErrorState` | 加载或操作失败的展示（明确原因 + 重试/下一步操作） |
| `LoadingState` | 统一加载态与骨架屏容器 |
| `OfflineBanner` | 页面顶部离线/同步异常横幅 |
| `NetworkStatus` | 紧凑网络与同步状态指示器（用于顶栏/工作台状态区） |

## 3. Business Components (`components/business`)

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
