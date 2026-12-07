# Page Structure Contract

## 1. 标准页面区域

页面按业务需要组合以下区域，不要求每页全部具备：

1. **System Safe Area**：状态栏、底部手势条与刘海安全区（由 `ScreenScaffold` / `PageContainer` 统一处理）。
2. **Navigation**：导航区域。
3. **Page Header**：页面标题、返回、辅助操作。
4. **Context / Status**：当前岗位、离线/同步横幅（`OfflineBanner`）或弱网提示。
5. **Main Content**：主要业务内容区（具备明确滚动边界）。
6. **Primary Action**：底部固定或页面内主要操作区域（不遮挡滚动内容，且适配软键盘）。
7. **Supporting Content**：辅助说明或次级信息。

## 2. 规则

- 页面标题必须明确，一个操作区域原则上只有一个主操作按钮。
- 固定底部操作区必须预留列表/表单底部安全内边距，避免遮挡最后一项内容。
- 不要把每个区域都包装成 Card；页面结构服务于业务效率，而非机械套模板。
