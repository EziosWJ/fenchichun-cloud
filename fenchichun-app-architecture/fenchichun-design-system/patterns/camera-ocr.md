# Camera / Plate / OCR Pattern

## 1. 标准状态流转

```text
Idle → Capturing → Processing → ResultReady → UserReview → Confirmed → BusinessSubmit → ServerAcknowledged
```

## 2. 规则

- **权限引导**：相机权限被拒绝时提供清晰原因说明与跳转系统设置的可执行指引。
- **容错与重试**：拍摄失败、对焦模糊或识别超时允许立即重拍或从相册重选。
- **防重复触发**：`Processing` 与 `BusinessSubmit` 期间展示明确加载反馈并锁定触发按钮。
- **强制人工复核**：识别结果只能作为候选值预填，**绝对不得默认等同于最终业务数据**；用户必须可确认、修正或直接人工录入。
- **不阻断主流程**：识别失败或无相机权限时，必须保留畅通的人工录入路径。
- **离线边界**：允许在离线状态下执行本地识别并保存为草稿（`local-only` / `pending`），但正式业务提交必须等待 Go 服务端确认（`ServerAcknowledged`）。
- **置信度表达**：若展示识别置信度，必须明确说明其为“识别参考可信度”，低置信度字段须高亮提醒人工核对，不得伪装成业务成功率。

## 3. 模块边界

`modules/camera`、`modules/plate`、`modules/ocr` 原生模块仅提供采集与结构化识别结果；业务层负责人工复核、字段校验、幂等提交与状态更新，原生模块不得绕过业务层直接写入正式业务数据。
