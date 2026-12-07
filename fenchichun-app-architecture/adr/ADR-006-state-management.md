# ADR 006 state management：状态管理

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-006-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

应用包含登录和设备等客户端状态、服务端业务数据、表单状态、页面临时状态和持久化草稿。需要避免状态重复和过度全局化。

## 2. 考虑过的方案

全部 useState/Context；Redux Toolkit；Zustand + TanStack Query；其他全局状态库。

## 3. 最终决策

Zustand 管理全局客户端状态；TanStack Query 管理服务端状态和请求缓存；React Hook Form 管理表单；组件局部状态使用 useState；需要跨进程保留的业务草稿存 SQLite。

## 4. 决策理由

区分客户端状态、服务端状态、表单状态和持久化数据，避免把服务端缓存复制到 Store。

## 5. 后果与约束

TanStack Query Cache 不作为离线业务数据库。退出登录和切换服务器时需清理用户级缓存。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
