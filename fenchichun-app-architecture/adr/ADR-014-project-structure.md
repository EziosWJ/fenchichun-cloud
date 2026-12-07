# ADR 014 project structure：项目结构与代码规范

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-014-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

项目将持续增加岗位业务、原生能力和公共组件，需要保持模块边界和可测试性。

## 2. 考虑过的方案

按技术类型分层；按业务 Feature 组织；单体页面目录。

## 3. 最终决策

采用 Feature-based Architecture，客户端独立仓库 `fenchichun-app`。`app/` 只放 Expo Router 路由；`src/features/` 按业务拆分；公共服务、原生接口、Store、主题和组件独立组织。TypeScript strict，ESLint + Prettier。

## 4. 决策理由

业务模块边界清晰，适合多人或 AI Agent 并行维护，降低页面、API 和硬件 SDK 耦合。

## 5. 后果与约束

模块间不得随意引用内部实现；共享能力放公共模块。API、数据库、原生能力均通过统一接口访问。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
