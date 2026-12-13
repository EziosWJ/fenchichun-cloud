# 汾池春 APP V1 接口与迁移

对应[产品规格](app-productization-spec.md)、[生成的 Swagger](../../server/docs/swagger.yaml)和[验收记录](../acceptance/app-productization-v1.md)。以下路径均相对 `/api/v1`。使用 Bearer 会话和原有 `code/message/data` 响应信封，SSE 例外。金额字段按各原始契约解释，工作台预览 amountFen 和酒糟账务金额为分。

## 会话与授权

- 登录或恢复后先读 `GET /auth/me`。新增 appIdentity、moduleIds、customerParty 和 customerName。employee 才能继续取 /auth/permissions 与 /auth/menus。customer 需要有效 DG_CUSTOMER 角色和有效正式客户绑定，混合角色以客户为准。受限 restricted、缺字段和解析失败均停止业务查询，支持重试与退出。
- 非员工的菜单、权限和模块为空，隐藏内部岗位、部门和登录 IP。结算拦截器在工作台、财务、原粮、系统及员工事件流注册前安装。仅按 HTTP 方法和完整匹配的路径放行客户本人资料写操作、本人账务与消息。查询主体从服务端会话解析。
- `PUT /system/user/me/avatar` 接受 APP 本地头像标识，客户限 /app-avatars/ 下的 wheat、mountain、flower、sun、tree、user 六种 .svg 标识。客户端本地绘制。改密 `PUT /system/user/me/password` 传 oldPassword、newPassword，成功后旧会话失效。
- 切换服务器、身份或绑定重建路由，取消旧请求，清理查询和图片，按会话版本拒绝迟到结果。最近使用按设备、服务地址和用户 ID 保留四项。主题随设备。本机付款草稿沿用 SQLite 存储，按服务地址和用户 ID 读取，退出保留。

## 员工

| 请求 | 约束与响应 |
|---|---|
| GET /app/me/preferences | 首次 moduleIds 为 null，按岗位推荐最多四项。显式保存的 [] 表示清空。返回时过滤失效入口和首选操作 |
| PUT /app/me/preferences | 原子覆盖当前账号的有序 moduleIds 和可空 primaryAction。数组必传，0 至 8 项且唯一，首选可独立于常用。均须授权。4 KiB 以内。返回生效值 |
| GET /app/workspace | 可选 siteCode 只过滤原粮，省略取启用厂区，空参数或超长拒绝，停用或未知不扩大范围。queues 内每项含 moduleId、available、total、items。不可用时不显示数字。预览最多两条，按业务对象 ID 跳转 |
| GET /grain-intake/trips | 新增 queue=guard、store、lab。分别对应出门证或拒收退厂、待卸粮、待化验，复用工作台查询和分页。核验及实际放行仍调用原业务校验 |
| GET /workflow/tasks/pending | 取待本人办理总数及前两条，riskContext 携带业务摘要。实际审批校验任务、办理人及状态 |
| GET /finance/payment-requests | 新增 mine=true，在现有权限范围内只取当前申请人。服务端草稿再按 DRAFT 筛选 |
| GET /finance/payment-records | 新增 currentMonth=true，使用北京时间当月付款日，支持 companyId 等原筛选。资金、欠票及出纳队列复用原财务接口 |
| GET /grain-settlement/ledger | 财务默认待确认收款为 submitted 与 review 两种付款批次，按批次计数，未逐车或逐转账累加笔数。定价权限仅由 DG_OWNER 授予 |

## 消息

员工前缀 `/app/messages`，客户前缀 `/grain-settlement/messages`。员工使用原通知接收记录和有效内部公告，客户只按当前用户与当前客户主体共同过滤。业务操作与已读互不触发。

| 方法与后缀 | 约定 |
|---|---|
| GET 前缀本身 | category 可选 business、notice、system，unread=true 仅未读，page 从 1 起，pageSize 默认 20、最大 100。records 和 total 使用所选筛选，unreadCount 为全部可见分类合计 |
| POST /{source}/{id}/read | notification、announcement 或 settlement 与 ID 联合定位，校验可见性后标记并返回详情。跳转前再次校验模块与对象归属 |
| POST /read-all | 同一可重复读事务快照内标记全部当前可见消息，不含随后提交的新消息 |

员工 SSE 为 `GET /system/notification/events`，客户为 `GET /grain-settlement/messages/events`，使用独立订阅集合。每次发送重验会话与身份。前台连接，断线退避重连，收到 ready 或变化提示时重新读库。沿用 [ADR-0012](../adr/0012-notification-realtime-boundary.md) 单实例边界。心跳不变更状态。

付款审批和实付通知跟随业务事务。确认、退回、撤销事件随结算事务写入。可结算、临期、逾期按用户、主体、事件、对象和版本去重，在消息请求及后台五分钟任务中校准。到期按出单与首次生效定价中较晚者加账期，临期窗口 24 小时。变化后隐藏过时提醒。

## 结算、异常和迁移

客户复用[酒糟结算契约](grain-settlement.md)的 ledger、proofs/{id} 和 commands。整车提交按 tickets、prices 同序，transfers 各笔正整数分、PNG/JPEG Base64 单图最多 8 MiB，整个 JSON 最多 40 MiB。每个新操作使用 UUID Idempotency-Key。结果不确定先查记录，页面内原请求重试复用内容与键。409 刷新并重选。400 校验输入，401 清会话，403 拒绝越权。禁止记录凭证和口令。

1. 备份并核对目标 PostgreSQL 的 Goose 版本。执行仓库的 `task db:migrate:schema`，无需新增 seed。此处仅记录操作步骤，本次仅在隔离测试库迁移。
2. [00049](../../server/migrations/schema/00049_app_preferences.sql) 新建 app_preferences，按用户唯一。[00050](../../server/migrations/schema/00050_app_messages.sql) 新建 app_announcement_read 和 dg_message 及可见消息索引。均为增量，不更改原付款及账单。
3. 迁移完成后先更新服务端，再更新 APP。原路由保留，可选查询条件省略时保持原语义。原客户入口映射至账单。新版遇到旧服务端缺失身份时进入受限页。
4. 回退移动端时保留新增表及历史业务数据。Down 会删除新表和偏好、消息、已读状态，常规应用回退不执行。观察授权失败、队列异常、消息重复、事件重连与结算冲突。
