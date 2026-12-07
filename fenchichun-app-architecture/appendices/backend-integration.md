# 附录 A：现有 Go 后端集成基线

> 对应仓库：`https://github.com/EziosWJ/fenchichun-cloud`  
> 检查基线：2026-12-05 架构讨论期间读取的仓库内容（Phase 0/1 暂于 `fenchichun/app/` 独立目录孵化，后续拆分为独立仓库）  
> 重要说明：代码仓库可能继续变化；实施前必须以目标分支和部署环境重新核对。

## 1. 已核实的后端技术栈

- Go 1.26（以 `server/go.mod` 为准）
- Gin
- GORM
- PostgreSQL
- Goose 数据库迁移
- JWT 认证
- RBAC 用户、角色、菜单和权限体系
- Prometheus 监控
- Swagger API 文档

后端 README 明确说明数据库结构通过 Goose migration 管理，API 启动时不执行 GORM AutoMigrate。

## 2. 已检查的认证契约

登录接口返回结构示意：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "tokenName": "Authorization",
    "tokenValue": "Bearer eyJ...",
    "expiresIn": 7200
  }
}
```

注意：
- 已核对 `server/internal/platform/http/response.go`，成功业务码 `CodeSuccess = 200`（业务失败时部分历史接口仍可能返回 HTTP 200 + 非 200 `code`）。
- `tokenValue` 已带 `Bearer ` 前缀，客户端不得重复拼接。
- `expiresIn` 是本次登录返回的有效期秒数，客户端应读取响应值。
- 检查时配置默认 JWT TTL 为 2 小时；部署环境可能覆盖。
- 检查时没有发现 Refresh Token 或 Token 刷新接口。

## 3. 已检查的认证相关接口

| 接口 | 用途 | 客户端用途 |
|---|---|---|
| `POST /api/v1/auth/login` | 登录 | 获取 Token |
| `GET /api/v1/auth/me` | 当前用户 | 初始化用户资料 |
| `GET /api/v1/auth/menus` | 当前用户菜单 | 映射移动端功能入口 |
| `GET /api/v1/auth/permissions` | 当前用户权限编码 | 控制 UI 操作入口 |
| `POST /api/v1/auth/logout` | 退出 | 注销会话 |

以上路径应在客户端接入前，按目标后端分支和 Swagger 再次验证。检查时 `/auth/permissions` 已在代码 Handler/Service/Repository 中实现，但未出现在读取的 Swagger 文档中，建议补齐 Swagger。

## 4. 客户端认证流程

1. 用户输入账号和密码。
2. 客户端调用登录接口。
3. 保存 `tokenName`、`tokenValue` 和过期时间信息；敏感 Token 存 SecureStore。
4. 调用 `/auth/me`、`/auth/menus`、`/auth/permissions` 初始化用户上下文。
5. 后续请求使用服务端返回的 Header 名称和值。
6. 收到 401 后，第一阶段清理会话并要求重新登录。
7. 退出时调用 logout，再清理本地凭据及用户级缓存。

## 5. 权限设计约束

- 后端是角色、菜单、权限和数据范围的权威来源。
- 移动端维护自己的页面注册表，使用权限编码映射到移动端路由。
- 不直接把 Web 菜单的 component/path 当作 React Native 页面路径。
- UI 隐藏按钮不是授权措施；后端必须对每个业务 API 做权限验证。
- 多角色权限汇总由后端决定，客户端不自行推导或修改。

## 6. 建议新增或补齐的后端能力

以下不是本次检查确认的既有接口：

### 6.1 应用版本检查

建议新增类似：

`GET /api/v1/app/version?platform=android`

返回最新版本、versionCode、最低支持版本、下载 URL、SHA-256、是否强制升级和更新说明。

### 6.2 诊断日志上报

建议新增受认证保护的诊断上报接口，限制请求体大小、字段白名单、频率和保留周期。不得允许客户端上传 Token、密码、原始图片或无必要的完整业务敏感信息。

### 6.3 幂等性支持

对会创建业务记录或推进业务状态的 Mutation，评估支持 Idempotency-Key 或业务请求编号，并提供可查询处理结果的接口。

### 6.4 Swagger 契约维护

补齐 `/auth/permissions` 文档，建议建立 OpenAPI 导出和客户端类型生成/校验流程。是否引入代码生成，应先验证现有 Swagger 版本和响应结构。

## 7. 实施前复核清单

- [ ] 确认 API Base URL 和版本前缀。
- [ ] 在目标后端分支验证登录响应字段和错误码。
- [ ] 确认生产 JWT TTL 和会话撤销行为。
- [ ] 验证 `/auth/me`、`menus`、`permissions`、`logout`。
- [ ] 确认权限编码命名规范。
- [ ] 获取真实业务 API 的 OpenAPI 契约。
- [ ] 确认业务提交接口幂等和超时后的状态查询方式。
