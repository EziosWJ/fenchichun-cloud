# 汾池春 APP 产品化升级 V1 验收记录

2026-12-12 · 本地开发与隔离联调

[产品规格](../requirements/app-productization-spec.md) · [13 屏逐页对照](app-v1/README.md) · [接口和迁移](../requirements/app-productization-api.md) · [变更文件](app-v1/files.md)

本次验证使用 Playwright MCP 独立浏览器、Expo Web、Go HTTP 路由和一次性 PostgreSQL 17。浏览器测试账号、车辆、付款和磅单只写入临时库。测试结束后已关闭服务并清理临时库。APP 无演示身份、静态业务数值或 HTML 原型。未连接生产环境，未部署、发布 OTA 或推送。

## 验收矩阵

“通过”指表中合同或业务测试已覆盖该项。“部分验证”列出剩余验证，不作为原生发布签字。

| 编号 | 状态 | 实测证据 | 尚待验证 |
|---|---|---|---|
| A01 | 部分验证 | 登录后员工和客户分别进入工作台与首页。混合身份、无绑定、停用主体、残留绑定、身份缺失、切换服务器迟到结果和会话过期有自动化用例。客户直接打开 /finance/requests [回到客户首页](app-v1/denied.png) | 原生冷启动和退出换号的逐帧检查，跨实际服务器切换 |
| A02 | 通过 | PostgreSQL 验证客户读取他户截图和消息、员工列表、工作台、通知、财务与原粮均受拒。伪造 party 只能读本户。头像白名单生效，改密后旧令牌 401，新密码可登录。客户无法订阅员工事件流 | 原生头像外观随 A08 复核 |
| A03 | 部分验证 | 真实审批三笔，首页展示三笔和两条摘要。首笔从详情同意，回到首页显示两笔。再从审批中心办完两笔，[资金与欠票上移](app-v1/cleared.png)。财务直达[待确认记录](app-v1/receipts.png)。核对出纳、经办、定价人和管理员首屏。服务端验证两车两笔转账在待审核及审核中均只计一批 303 分，撤回或确认后清零 | 尚未逐岗实点所有资金明细、非空财务收款界面和多岗组合 |
| A04 | 通过 | 三厂区含一停用，共 31 笔混合车辆。启用范围化验 25、卸粮 2、核验 1。化验第二页 5 笔，停用与未知厂区均为空。不同岗位实登。门卫直达[核验依据](app-v1/basis.png)，化验员打开[全队列](app-v1/labqueue.png)。原粮状态机回归通过 | 未在真实现场执行放行或采集 |
| A05 | 部分验证 | 14 个模块及四组、旧名和说明检索、无匹配、空列表、4/8 项、超限、重复、撤权过滤与最近去重有用例。浏览器验证排序返回取消，保存 0、8 项后新会话读取，主动阻断保存请求后[保留编辑](app-v1/savefail.png)并成功重试 | 两台实体设备同步及在线撤权全过程 |
| A06 | 部分验证 | 同 ID 通知和公告分别计数，撤回公告不可读。使用数据库锁确认全部已读事务已进入写阶段，此时并发提交的新公告仍未读，浏览器[未读筛选为空](app-v1/readempty.png)。独立 SSE 连接实收 ready、read 和 settlement，事件拆包、合包及重连提示有单测。换绑和重放通过。消息已读后三笔审批仍可办理 | 原生断网重连和长时间后台恢复 |
| A07 | 部分验证 | 未启用、待定价、跨日、部分逾期 201/303 分、临期、跨期到账、两车两笔、金额和凭证校验、超限、同键重放、409、审核前撤回与审核后禁止、退回重提、撤销下账和磅单更改保护有测试。浏览器三车全选合计 7,560 元并进入凭证页 | 实机相册选图、上传中断及超时核对后重试，未做真实资金操作 |
| A08 | 部分验证 | 原型 13 屏及明暗主题走查。实现页面主视口 390×844，另测 360×844、430×844、768×1024、1024×1024，深色和减少动态效果使用浏览器偏好。检查空队列、加载、失败重试及凭证禁用。服务端草稿与本机草稿入口分开 | 本机无 adb、Android SDK 和运行中的模拟器。未验证安装包、SQLite 离线草稿退出恢复、系统大字、读屏、键盘、安全区、折叠姿态、平板与真机主题 |
| A09 | 部分验证 | 隔离 PostgreSQL 应用完整 Goose 迁移，旧接口回归与新增接口验证通过。生成并检查 Swagger，品牌检查和 Android 离线资源导出通过 | 未使用已发布旧版二进制对接新版服务，未演练生产数据库回退 |

## 可重复执行的检查

| 命令 | 本次结果 |
|---|---|
| `task app:check` | ESLint、TypeScript、Vitest 通过，16 个测试文件共 79 项 |
| `task backend:check` | Go 单测及 go vet 通过 |
| `task backend:integration` | 隔离 PostgreSQL 全套通过，最终一次 30.699 秒 |
| `task backend:swagger` | docs.go、swagger.json、swagger.yaml 生成成功。核对新增的偏好、队列、两类消息、客户 SSE、身份字段与筛选参数 |
| `task branding:check` | 配置、原图和临时生成结果通过 |
| `EXPO_OFFLINE=1 node_modules/.bin/expo export --platform android --output-dir /tmp/fcc-android-v1 --max-workers 3` | app 目录执行成功，产物为离线 JS 和资源，未签名、未安装 |
| `git diff --check` | 通过 |

后端重点入口为 [移动端契约](../../server/integration/mobile_integration_test.go)、[酒糟结算](../../server/integration/settlement_integration_test.go)、[原粮回归](../../server/integration/grain_intake_integration_test.go) 和 [偏好校验](../../server/internal/mobile/service_test.go)。原粮历史测试按已定稿的解耦规则调整，覆盖无供应商检验、开证、撤销及失效出门证过滤。APP 重点入口为 [身份](../../app/tests/auth.store.test.ts)、[模块](../../app/tests/permissions.test.ts)、[结算](../../app/tests/settlement.test.ts) 和 [消息流](../../app/tests/message-stream.test.ts)。

## 实施选择与差异

- 共用 ScreenScaffold、PageContainer、PageHeader、Button、Text、Input、SegmentedControl、SearchableSelect、DateField、ConfirmDialog、BottomSheetModal、LoadingState、ErrorState、OfflineBanner。新增 BrandHeader、LeadAction、ActionRow、ModuleGrid，复用既有支付凭证表单与收款记录组件。
- 工作台用队列完整总数和两条预览，单岗财务不因具有部分现场权限而把出厂核验提到首位。授权现场工具仍在应用中心，兼岗或指定首选可显示对应队列。无审批时资金区上移。
- 员工和客户各用三项导航，宽屏保持相同顺序并限制正文宽度。系统原生状态栏、字体和相册不会出现在浏览器截图。登录使用已确认的 FC 原稿，去掉原型演示账号。金额以实际数据直接显示。
- 本人头像使用本地资源白名单。消息详情和单条已读合并为一次操作，列表同时返回全分类未读数。客户独立 SSE 只发送刷新提示。保留原版业务路径和后端授权，归档小程序与司机网页未改。
