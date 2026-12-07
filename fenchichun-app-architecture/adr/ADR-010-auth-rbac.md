# ADR 010 auth rbac：登录认证与权限管理

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-010-  
> 状态：**已确认（对齐现有 Go 后端）**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

客户端必须复用现有 Go 后端身份认证和 RBAC，不另建一套用户、角色和权限体系。

## 2. 考虑过的方案

客户端自建认证；新增 OAuth/Refresh Token 体系；复用现有 Go JWT 和 RBAC。

## 3. 最终决策

复用 `fenchichun-cloud` 的 JWT + RBAC。登录响应使用 `tokenName`、`tokenValue`、`expiresIn`；当前 `tokenValue` 已含 `Bearer ` 前缀。Token 存 SecureStore。启动时调用 `/api/v1/auth/me` 验证。调用 `/auth/menus`、`/auth/permissions` 加载菜单和权限。401 时清理登录态并重新登录。第一阶段不实现 Refresh Token 流程。

## 4. 决策理由

现有后端已有认证、会话和 RBAC 能力。检查时 JWT 默认 TTL 为 2h，且未发现 Refresh Token 接口。客户端不应臆造后端能力。

## 5. 后果与约束

客户端不得重复拼接 Bearer 前缀。生产 TTL 以登录响应 `expiresIn` 为准。权限最终由后端接口校验。检查时 `/auth/permissions` 已有实现但未出现在读取的 Swagger 文档中，需要补文档并按部署版本验证。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
