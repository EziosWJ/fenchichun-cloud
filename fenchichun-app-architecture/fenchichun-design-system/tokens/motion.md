# Motion & Animation Tokens

## 1. 原则

- 默认使用简短、自然的状态过渡，服务于空间关系和状态反馈。
- 禁止无业务意义的装饰性动画或纯炫技转场。
- 动画不得阻塞高频业务操作（如连续过磅、快速表单切换、扫码录入）。
- **MUST** 尊重系统“减少动态效果（Reduce Motion）”设置。

## 2. 时长档位

| Token | 时长 (ms) | 适用场景 |
|---|---:|---|
| `duration-instant` | 100 | 按钮按压态、Switch/Checkbox 状态切换 |
| `duration-fast` | 150 | Toast 出现、轻量展开/收起、Tab 指示器 |
| `duration-normal` | 220 | Dialog 淡入、Bottom Sheet 滑入、页面局部过渡 |
| `duration-slow` | 320 | 复杂布局切换、抽屉导航展开 |

## 3. 缓动与降级

- 进入/展开：Ease-out（快进慢出，响应轻快）。
- 退出/收起：Ease-in（干脆利落，不拖泥带水）。
- 开启系统 `Reduce Motion` 时，位移/缩放动画降级为极短淡入淡出（<= 100ms）或直接切换。
