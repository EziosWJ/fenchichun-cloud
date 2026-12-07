# 实施计划与 AI Agent 开发顺序

## 阶段 0：仓库和工程验证

1. 创建 `EziosWJ/fenchichun-app` 独立仓库。
2. 初始化 Expo 项目，选择稳定 Expo SDK。
3. 配置 Development Build，确保 Android 真机可运行。
4. 验证 Reusables、NativeWind、Expo Router、SQLite、SecureStore。
5. 建立本地 Debug APK 构建流程。

交付：可运行的空壳 App、锁定的依赖、开发说明。

## 阶段 1：公共基础设施

1. 主题和基础 UI 组件。
2. Expo Router 路由骨架。
3. Axios Client、TanStack Query、NetInfo。
4. Zustand、登录初始化和权限加载。
5. SQLite + Drizzle、Repository、迁移。
6. SecureStore、FileSystem、Logger。
7. 单元测试和组件测试配置。

交付：可以登录现有 Go 后端的基础 App。

## 阶段 2：Camera / OCR / Plate

1. 摄像头权限和拍照。
2. 图片裁剪、压缩和临时文件管理。
3. 通用 OCR 本地识别原型。
4. 车牌识别引擎对比。
5. 定义 `CameraService`、`OcrService`、`PlateRecognitionService`。
6. 使用现场样本做准确率和性能评估。

交付：可供业务页面调用的独立视觉能力模块。

## 阶段 3：业务 MVP

按已确认业务流程优先级实现岗位工作台、车辆查询、登记、化验、库管和出门证相关页面。每个流程先核实后端接口和权限编码，再实现 UI。

交付：端到端业务闭环及业务验收记录。

## 阶段 4：发布与现场验收

1. Keystore 与正式签名。
2. GitHub Actions Release。
3. R2 APK 分发。
4. Go 版本检查接口。
5. 现场弱网、后台恢复、识别、升级和诊断验收。

交付：可供内部员工安装的正式 APK 和运维说明。

## Agent 执行约束

- 先阅读 `README.md`、`SPEC.md` 和相关 ADR。
- 不得擅自替换已确认的主技术选型。
- 不得把建议新增的 Go API 当作已经存在。
- 不得在未验证许可证和准确率前锁定车牌识别模型。
- 不得将断网草稿显示为服务端业务成功。
- 每个阶段完成后更新文档、测试和决策登记表。
