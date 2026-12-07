# ADR 008 persistence：本地数据持久化

> 项目：汾池春管理客户端（fenchichun-app）  
> 决策编号：ADR-008-  
> 状态：**已确认**  
> 基线日期：2026-12-05  
> 关联总览：[SPEC.md](../SPEC.md) · [决策登记表](../DECISION-REGISTER.md)

## 1. 背景与问题

客户端需要保存凭据、配置、结构化草稿、缓存和图片/日志文件，并支持应用升级后的数据库迁移。

## 2. 考虑过的方案

仅 AsyncStorage；Realm；Expo SQLite；SQLite + Drizzle ORM 并组合安全存储和文件系统。

## 3. 最终决策

结构化数据采用 Expo SQLite + Drizzle ORM；普通 KV 配置采用 expo-sqlite/kv-store；Token 使用 Expo SecureStore；图片、附件和日志使用 Expo FileSystem；服务端查询缓存使用 TanStack Query。

## 4. 决策理由

SQLite 适合结构化草稿和迁移，Drizzle 提供 TypeScript 类型和迁移管理，SecureStore 负责敏感凭据。

## 5. 后果与约束

数据库访问统一经过 Repository；维护 schema/migration；事务和外键必须正确配置。SQLCipher 暂时仅作为安全评估项，不是第一阶段强制要求。

## 6. 实施注意事项

- 实施时应使用与当前 Expo SDK 兼容的依赖版本，并提交锁文件。
- 任何尚未验证的第三方库能力、性能或设备兼容性，都应通过原型或真机测试确认。
- 若实现需要偏离本 ADR，应先提出 ADR 修订并同步更新总体 Spec。
