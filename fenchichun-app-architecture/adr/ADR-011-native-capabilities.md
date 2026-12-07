# ADR 011 native capabilities：原生能力扩展机制

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-011-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

客户端第一阶段需要摄像头、通用 OCR 和中国车牌识别，未来可能增加 NFC、BLE、USB 串口。

## 2. 考虑过的方案

仅 JS；第三方 RN 插件；Expo Modules API；直接编写 TurboModule。

## 3. 最终决策

自定义原生模块采用 Expo Modules API；Android 优先，保留 iOS 扩展；第一阶段能力为 Camera、Plate Recognition、OCR。摄像头优先使用成熟 Expo/RN 库；OCR 评估 ML Kit；车牌评估 HyperLPR3 等专用引擎。

## 4. 决策理由

统一扩展方式，降低业务层对 SDK 的耦合。优先使用经过验证的 RN 封装，缺少能力时再写 Kotlin 模块。

## 5. 后果与约束

通用 OCR 与车牌识别必须是独立接口。识别库的许可、模型、中文和新能源车牌覆盖、现场准确率及真机性能均需验证。USB、BLE、NFC 不在第一阶段实现。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
