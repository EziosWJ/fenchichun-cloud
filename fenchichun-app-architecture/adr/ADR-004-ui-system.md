# ADR 004 ui system：UI 组件库与样式体系

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-004-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

需要构建面向现场操作的企业管理 UI，支持手机和平板、品牌主题、表单和高频操作组件，并考虑团队已有 React/Tailwind/shadcn 经验。

## 2. 考虑过的方案

React Native Paper；React Native Reusables；gluestack-ui；Tamagui；完全自研。

## 3. 最终决策

采用 React Native Reusables + NativeWind。图标采用 Lucide React Native；表单采用 React Hook Form + Zod；Reanimated、Gesture Handler 按需使用；FlashList 经性能验证后引入。

## 4. 决策理由

Reusables 的源码可纳入项目并定制，NativeWind 与既有 Tailwind 使用习惯接近，适合建立汾池春自己的移动端 Design System。

## 5. 后果与约束

必须验证 Reusables、NativeWind、Expo SDK 的版本兼容性。不得假设 Web shadcn/ui 组件可直接运行于 React Native。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
