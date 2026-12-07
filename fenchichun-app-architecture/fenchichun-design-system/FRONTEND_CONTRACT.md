# 汾池春移动端前端工程契约
**Frontend Engineering Contract**

- 文档编号：FE-001
- 版本：1.1
- 状态：基线规范
- 日期：2026-12-05
- 适用范围：全部 React Native 页面、组件及原生模块 UI

## 1. 技术栈约束

| 层次 | 技术 |
|---|---|
| Application | React Native |
| Framework | Expo |
| Language | TypeScript |
| Routing | Expo Router |
| UI Components | React Native Reusables |
| Styling | NativeWind |
| Client State | Zustand |
| Server State | TanStack Query |
| Local Database | Expo SQLite |
| Database ORM | Drizzle ORM |
| Secure Storage | Expo SecureStore |
| File Storage | Expo FileSystem |
| Native Extensions | Expo Modules API |
| Native Android | Kotlin |
| Backend Interface | Go REST API |

不得擅自更换基础技术栈。新增技术依赖必须说明用途、必要性、维护情况和对现有架构的影响。具体包版本及兼容性以仓库 lockfile 和官方兼容矩阵为准。

### 1.1 待团队冻结的配套组件选型

在进入大规模业务页面开发前，团队应统一冻结以下三项 RN 生态选型，避免不同页面各造轮子：

- **Bottom Sheet**：评估 `@gorhom/bottom-sheet` 或统一封装的 Modal Sheet。
- **软键盘适配**：评估 `react-native-keyboard-controller` 或统一封装的 `KeyboardAvoidingView` + 安全区策略。
- **长列表渲染**：大数据量业务列表（如过磅记录、入厂台账）优先评估 `@shopify/flash-list`；若使用 `FlatList`，必须统一分页、稳定 `keyExtractor` 与虚拟化参数。

## 2. 工程分层

- **Layer 1：Design Tokens** — 统一管理 Color、Typography、Spacing、Radius、Border、Elevation、Z-Index、Motion（明细见 `tokens/`，接入模板见 `templates/`）。禁止业务页面自行定义设计变量。
- **Layer 2：Primitive Components** — 来源于 React Native Reusables（清单见 `components/component-inventory.md`）。允许按项目规范修改源码，但须保持向后兼容，除非明确批准破坏性变更。
- **Layer 3：Shared UI Components** — 项目公共 UI 组件（清单与职责见 `components/component-inventory.md`），必须具备稳定、明确的 TypeScript API，不含业务流程决策。
- **Layer 4：Business Components** — 业务领域组件（清单见 `components/component-inventory.md`），必须复用基础组件和公共组件。
- **Layer 5：Pages** — 负责页面数据获取、组合业务组件、页面级交互、生命周期和导航，不得重复实现已有公共组件功能。

## 3. 建议目录结构

以下为目标目录建议。实际合并时应先检查现有仓库结构，不得为了符合目录示例而破坏已有模块。

```text
src/
├── app/
│   ├── (auth)/
│   ├── (tabs)/
│   ├── inbound/
│   ├── inspection/
│   ├── warehouse/
│   └── weighing/
├── components/
│   ├── ui/
│   ├── shared/
│   ├── feedback/
│   ├── navigation/
│   └── business/
├── design-system/
│   ├── tokens/
│   ├── themes/
│   ├── typography/
│   ├── layout/
│   └── icons/
├── features/
│   ├── auth/
│   ├── inbound/
│   ├── inspection/
│   ├── warehouse/
│   ├── vehicle/
│   └── weighing/
├── hooks/
├── services/
├── stores/
├── database/
├── schemas/
├── types/
├── utils/
└── constants/

modules/
├── camera/
├── plate/
└── ocr/
```

分层依赖方向（推荐通过 ESLint 强制约束，参考 `templates/eslint-boundaries.example.js`）：
- `components/ui` 禁止依赖 `components/shared`、`components/business`、`features`、`services`、`database`。
- `components/shared` 禁止依赖 `components/business`、`features`、`services`、`database`。
- `features` 负责业务功能与数据编排；`design-system` 负责统一视觉变量；`modules` 负责原生扩展；`services` 负责后端通信；`database` 负责本地持久化。

## 4. 组件开发契约

### 4.1 基本原则

所有公共组件必须：
1. 使用 TypeScript 并明确 Props 类型。
2. 提供合理默认值。
3. 通过有限且语义明确的 `variant` / `size` 控制外观，禁止暴露任意颜色、字号、圆角 Props 绕过设计系统。
4. 明确声明适用的组件状态：`Default`、`Pressed`、`Focused`、`Disabled`、`Loading`、`Error`、`Selected`。
5. 支持 Light / Dark 主题、响应式布局和可访问性属性。
6. 单一职责：禁止单个组件同时承担网络请求、业务判断、数据库操作与复杂布局；禁止通过大量布尔 Props 组合不可控行为。

示例：

```tsx
type ButtonProps = {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  onPress?: () => void;
};
```

## 5. Styling Contract

### 5.1 样式来源与命名

统一使用 NativeWind 消费 Design Tokens（类名规范见 `tokens/colors.md` 与 `tokens/spacing.md`，配置草案见 `templates/global.css` 与 `templates/tailwind.config.js`）。

### 5.2 禁止事项

禁止业务页面硬编码十六进制颜色、使用 13/17/23 等非标准间距、重复定义已有 Token、局部覆写破坏公共组件规范，或为单个页面创建独立主题。

### 5.3 允许使用动态 Style 的例外

仅限原生动画、运行时测量、手势交互、动态位置/尺寸、第三方原生控件要求及 NativeWind 无法合理表达的动态样式。必须注明原因，且颜色/间距等仍须引用 Design Tokens。

## 6. Responsive & Safe Area Contract

- **唯一断点源**：断点定义与适配策略统一见 [`layout/responsive-layout.md`](layout/responsive-layout.md)，禁止页面自行定义断点。
- **Android Edge-to-Edge 与安全区**：页面必须通过 `PageContainer` / `ScreenScaffold` 统一处理状态栏、导航手势条与刘海屏安全区，不得手写固定顶部/底部像素占位。
- **软键盘**：表单页与带输入的 Sheet 必须使用统一的键盘避让方案，确保键盘弹出时当前输入字段和主提交操作仍可触达。
- **禁止事项**：禁止固定宽度强行适配、平板简单放大控件、隐藏关键按钮、用水平滚动规避响应式、假定设备永远竖屏。

## 7. State Management Contract

- **Zustand**：仅用于客户端状态（UI 状态、临时筛选、跨页短期交互状态）。禁止将全部后端业务数据复制进 Zustand。
- **TanStack Query**：用于服务端状态（查询、缓存、刷新、失效、重试、加载与错误态）。页面不得重复手写缓存逻辑。
- **SQLite + Drizzle**：用于持久化本地数据（业务缓存、本地草稿、离线辅助数据、离线操作队列）。必须明确本地数据与服务端权威数据的关系。

## 8. Online / Offline & Backend API Contract

本项目采用**在线优先**模式。必须明确区分：1) 本地保存成功；2) 正在同步；3) 服务端确认成功；4) 同步失败。**本地保存绝对不能展示为正式业务提交成功，禁止通过乐观更新将未确认状态伪装成正式完成。**

允许离线的能力：查看已缓存数据、保存本地草稿、执行允许的本地 OCR 与车牌识别、浏览本地资源。正式业务提交与状态流转必须由 Go 服务端确认。

统一同步状态类型：

```ts
export type SyncState =
  | 'local-only'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'failed';
```

### 8.1 与 Go REST API 的关键工程约定

为支撑“防重复提交、弱网重试、明确错误提示与离线同步”，前后端须遵循以下契约：

- **写操作幂等性**：所有关键业务提交（如入厂登记、过磅提交、化验录入、出门放行）在请求头携带客户端生成的 `Idempotency-Key`（UUID），防止弱网超时重试或离线队列补发导致重复建单。
- **离线冲突处理**：本地草稿或离线修改提交时携带记录版本号/更新时间戳（如 `version` 或 `updated_at`）；若服务端返回版本冲突（如 HTTP `409`），前端必须阻断静默覆盖，展示冲突原因并引导用户刷新最新数据后确认。
- **统一错误响应结构**：后端错误须返回机器可读的 `code`、面向业务用户的可读 `message` 以及可选的字段级 `details`，前端据此展示“具体原因 + 下一步可执行操作”，禁止吞掉错误仅提示“操作失败”。

## 9. Business Interaction Contract

- **表单**：见 [`patterns/forms.md`](patterns/forms.md)（必填、校验、防重提交、未保存离开拦截、草稿与提交区分）。
- **Camera / Plate / OCR**：见 [`patterns/camera-ocr.md`](patterns/camera-ocr.md)（8 步状态机，强制人工复核）。
- **危险操作**：删除、撤销、拒绝等不可逆操作必须明确说明后果并进行二次确认。

## 10. Navigation Contract

统一采用 Expo Router，具体布局切换与路由约束见 [`layout/navigation.md`](layout/navigation.md)。

## 11. Native Module Contract

原生扩展使用 Expo Modules API。第一阶段能力为 Camera、Plate、OCR（后续如接入扫码枪、蓝牙地磅或打印机等现场外设，同样适用本契约）。

技术评估方向：
- Camera：优先评估 Expo Camera。
- OCR：评估 Google ML Kit。
- Plate：独立评估车牌识别方案及授权、模型体积、离线能力和准确率。

原生模块必须明确 TypeScript 接口、原生参数、返回数据结构、错误码、权限申请、生命周期、Android 实现和 iOS 扩展接口，且**不得绕过业务层直接修改正式业务数据**。

## 12. AI Agent Development Contract

AI Agent 与 Vibe Coding 的开发前、开发中、开发后强制规则与例外流程统一维护在 [`ai/AGENT_RULES.md`](ai/AGENT_RULES.md)。不能仅以 TypeScript 编译成功作为 UI 完成标准。

## 13. Visual QA Contract

### 13.1 逻辑尺寸测试基准

| 测试类别 | 窗口逻辑尺寸 |
|---|---|
| 小屏手机 | 360 × 800 |
| 常规手机 | 390 × 844 |
| 大屏手机 | 430 × 932 |
| 中型平板 | 768 × 1024 |
| 大型平板 | 1024 × 1366 |

同时检查横屏、分屏、折叠窗口变化与 Light / Dark 双主题。

### 13.2 必测状态

正常数据、空数据、加载中、请求失败、无网络、服务端超时、无权限、表单校验失败、重复提交、本地草稿、服务端确认成功、版本冲突（适用时）。

## 14. Code Review & CI Contract

合并代码前必须通过以下自动化检查（推荐纳入 CI）：
1. TypeScript 严格类型检查（`tsc --noEmit`）。
2. ESLint 静态检查，包含分层导入边界规则与禁止硬编码十六进制色值规则（参考 `templates/eslint-boundaries.example.js`）。
3. 单元测试与核心公共组件/业务状态流测试。

人工 Review 聚焦：是否复用已有组件、是否存在离线/同步状态误报、异常与空态是否完整、是否完成基础视觉自检。

## 15. Design Change Management

涉及主色和主题体系、字体层级、间距体系、响应式断点、公共组件 API、导航体系、全局页面结构或业务交互模式的修改，必须记录设计变更（原因、影响范围、兼容性、迁移方式、验收方法）并同步更新 `CHANGELOG.md`。重大变更记录 ADR。

## 16. Definition of Done（分阶段）

### Phase 1：单页交付必选（所有页面 P0 阻断）

- [ ] 遵循 Design System Specification 与 Design Tokens（无硬编码色值/非标间距）。
- [ ] 复用统一组件体系（Primitive / Shared / Business）。
- [ ] 完成 `Compact` 布局，且在宽屏/横屏下不溢出、不拉伸变形、核心操作可触达。
- [ ] 支持 Light / Dark 双主题。
- [ ] 具备适用的组件交互状态与空数据、加载、异常、无权限状态。
- [ ] 正确区分本地草稿、同步中、服务端确认与同步失败，写操作具备防重与幂等键。
- [ ] 通过 TypeScript、ESLint 检查及 `ai/UI_REVIEW_CHECKLIST.md` 全部 P0 项。

### Phase 2：宽屏增强（平板/折叠屏高频页面，如列表详情、工作台、复杂表单）

- [ ] 完成 `Medium` 过渡布局（主从结构或分组双列）。
- [ ] 完成 `Expanded` 多栏布局与内容最大宽度限制。
- [ ] 完成平板/折叠屏分屏与横竖屏切换视觉验收。
