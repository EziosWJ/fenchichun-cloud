---
name: fenchichun-deploy
description: 用项目 Taskfile 快速更新汾池春云端管理后台和 API，首次使用时交互配置本机 SSH 和服务器地址。适用于「更新部署云端服务」「初始化部署配置」「查看云端版本」以及明确请求的备份和回滚。厂端、酒糟网页和移动 APP 使用各自的流程。
---

# 汾池春云端部署

在包含 Taskfile.yml 的汾池春仓库根目录操作。目标是已有的 systemd 服务。新服务器装机不属于本机配置初始化。

## 首次配置

1. 运行 `task deploy:config`，仅检查本机配置。已就绪且符合用户指定目标时直接进入所请求的操作。不要重复询问。
2. 缺少配置时，按输出中的缺失字段向用户交互提问。首次可一次询问 SSH 主机、用户名、端口、管理后台和 API 的 HTTPS 地址。用户名默认 ubuntu，端口默认 22。若同事使用现有汾池春环境，可从 docs/deployment-two-domains.md 提取候选值供其选择。不要自动把文档示例用作发布目标。
3. 其他参数沿用 .deploy.env.example 或保留已有配置。默认使用 SSH 密钥或 agent。用户指定其他密钥时仅询问本机绝对路径，不收集私钥、密码或令牌。
4. 通过交互终端运行 `task deploy:init`，根据提示输入用户给出的值。没有交互终端时，可将回答作为 DEPLOY_HOST、DEPLOY_USER、DEPLOY_PORT、DEPLOY_ADMIN_URL、DEPLOY_API_URL、可选 DEPLOY_KEY 等环境变量传入该任务，使用安全的参数传递或 shell 引用。脚本仅补齐缺失或无效字段。配置冲突时先确定目标，避免覆盖已有有效值。
5. 只要求初始化时，报告保存路径并结束。用户已要求发布时，初始化后直接继续。无需另跑测试、完整构建或手动 SSH 查找服务。

## 按用户意图执行

- 更新云端服务用 `task deploy`。直接发布当前工作区，脚本负责增量构建、备份、迁移、替换和验证。程序一致且无迁移时报告已是当前版本。
- 只读预检用 `task deploy:check`，查状态和历史用 `task deploy:status` 和 `task deploy:history`。
- 明确要求时用 `task deploy:backup` 手动备份，或用 `task deploy:rollback` 回滚。指定发布 ID 时传 VERSION。
- 断线时先查历史和状态，远端可能仍在执行。若有阻塞标记，按 README 的云端一键更新章节排查。禁止绕开脚本直接恢复旧库。
- 简要报告实际目标、是否发布、发布 ID 或跳过原因、耗时及失败环节。
