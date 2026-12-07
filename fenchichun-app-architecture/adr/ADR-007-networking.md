# ADR 007 networking：网络请求与 API 通信

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-007-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

客户端需要统一处理 Go REST API 请求、Token、超时、弱网、重复提交和错误反馈。

## 2. 考虑过的方案

页面直接 fetch；统一 fetch 封装；Axios + TanStack Query；引入 GraphQL/实时协议作为主通信方式。

## 3. 最终决策

采用 REST API；Axios 作为统一 HTTP Client，TanStack Query 管理查询和 Mutation。NetInfo 辅助网络状态检测。普通请求超时建议 10 秒、上传建议 60 秒；查询可重试最多 2 次，业务 Mutation 默认不自动重试。

## 4. 决策理由

与现有 Go 后端 REST API 直接匹配，工具成熟，易于统一拦截和测试。

## 5. 后果与约束

业务页面不得直接使用 Axios。请求超时不代表服务端未执行；业务提交必须通过幂等键或状态查询防止重复办理。超时和重试参数需按现场网络测试调整。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
