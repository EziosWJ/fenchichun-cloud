# Theme Contract

## 1. 支持范围

- **MUST**：完整支持 Light Theme 与 Dark Theme。
- **MUST**：默认跟随系统主题。
- **SHOULD**：在设置页提供应用内手动选择（跟随系统 / 浅色 / 深色）。
- **MUST**：主题切换不得改变业务语义、对比度等级和信息层级。

## 2. 实现规则

- 页面与组件只消费语义 Token，不得自行维护独立色板。
- 图片、空态插图、图标、状态指示器与阴影必须在暗色背景下核验可读性。
- 表单、Dialog、Bottom Sheet、导航栏与系统栏（Android StatusBar / NavigationBar、Edge-to-Edge 透明栏图标亮暗切换）均须覆盖主题适配。

## 3. 验收范围

至少对工作台、应用中心、表单、列表详情和 Camera/OCR 页面进行 Light / Dark 双主题真机或模拟器检查。
