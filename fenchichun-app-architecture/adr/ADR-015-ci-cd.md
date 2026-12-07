# ADR 015 ci cd：构建、测试与 CI/CD

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-015-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

需要支持 WSL2 本地开发、自动质量检查、正式 APK 签名和企业内部分发。

## 2. 考虑过的方案

仅本地手工构建；EAS 云构建为唯一方式；本地构建 + GitHub Actions + R2。

## 3. 最终决策

采用 Windows + WSL2 本地开发；Node 24.x（初始化时锁定补丁版本）、npm、JDK、Android SDK；本地可独立 Gradle 构建；GitHub Actions 对 PR 执行质量检查和 Debug 构建；Git Tag 触发 Release 构建；签名后上传 Cloudflare R2。

## 4. 决策理由

沿用现有 GitHub 和 Cloudflare 资产，保持自主构建与发布，不强制依赖 EAS 云构建。

## 5. 后果与约束

签名密钥必须备份并使用 GitHub Secrets/Environment 保护；PR 不得访问生产密钥和 R2 写权限。JDK/Android SDK 版本需按选定 Expo SDK 锁定。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
