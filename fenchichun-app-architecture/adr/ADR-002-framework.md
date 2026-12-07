# ADR 002 framework：客户端开发框架

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-002-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

需要选择 React Native 原生工程管理路线，并兼顾开发效率、原生 SDK 接入、独立 APK 构建和未来跨平台能力。

## 2. 考虑过的方案

A. React Native Community CLI；B. React Native + Expo + Development Build；C. 仅使用 Expo Go。

## 3. 最终决策

采用 React Native + Expo，正式开发和调试使用 Expo Development Build。允许本地 Prebuild/Gradle 构建，不强制依赖 EAS 云构建或其他 Expo 云服务。

## 4. 决策理由

Expo 提供工程化、依赖管理、路由和原生模块生态，同时 Development Build 可加载项目自定义原生模块。Expo Go 不能作为正式项目运行容器，因为其原生模块集合受限。

## 5. 后果与约束

增加或修改原生依赖时需要重新构建 Development Build；纯 TS/JS 修改可使用开发刷新。必须锁定 Expo SDK 与原生依赖兼容版本。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
