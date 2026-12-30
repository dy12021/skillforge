# SkillForge

SkillForge 是独立运行的写作与对话偏好训练系统。用户在 Web 中接入 OpenAI 或 Anthropic 兼容 API；内置 Pi Agent 负责出题、候选、修订及分析，PostgreSQL 保存任务和原始反馈。用户确认规则后可导出三类标准 Skill，在其他 Agent 中使用。

应用无需外接 Agent。`.agents/skills/skillforge` 和 CLI 保留为可选客户端；历史 `awaiting_agent` 任务仍可按原协议提交。

## 启动

需要 Node **22.19.0+**、pnpm 和 PostgreSQL。推荐 Docker Compose：

```powershell
Copy-Item .env.example .env
pnpm install
docker compose --profile test up -d --wait
pnpm db:migrate
pnpm db:seed
pnpm dev
```

打开 [工作台](http://127.0.0.1:3000)。`pnpm dev` / `pnpm start` 自动启动独立 worker，不需要再开一个 Agent 或另起 worker。仅使用已配置的数据库，不自动清空数据。迁移使用 SQL 文件；seed 只创建单用户 workspace。

生产模式：

```powershell
$env:NODE_OPTIONS='--max-old-space-size=1536 --max-semi-space-size=4'
pnpm build
pnpm start
# 指定其他空闲端口（BASE_URL 也应对应调整）
pnpm start --port 3003
```

launcher 绑定 127.0.0.1，仅支持本机单用户。`SKILLFORGE_AUTOWORKER=false` 可关闭自动 worker，然后单独运行 `pnpm worker`，适用于测试或独立进程管理。开发与测试数据库分别使用 55432 / 55433，不互相替代。Windows 也保留 `scripts/local-postgres.ps1` 便携方案；其 PG 数据与 Docker 数据相互独立，不能据端口占用推断为同一份数据。

## 配置真实模型

1. 打开 `/settings` → 添加连接，填写名称、协议、Base URL、模型 ID 和 API Key，并设为默认且启用。
2. 可选择 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages；模型必须支持流式工具调用。Chat/Responses 的 Base URL 通常包括 `/v1`；Anthropic 填供应商根地址，Pi SDK 添加 `/v1/messages`。第三方兼容服务按其实际路径填写。
3. 保存连接只存配置。勾选发送授权后点击“测试连接”才会发起一次真实 Pi 工具调用，可能产生费用。
4. 创建项目 → 生成来源选择“内置 Pi Agent” → 自动/手动题目 → 生成 2～8 个候选。任务进入数据库，由自动 worker 执行；页面可查看阶段、模型配置版本、失败、取消和重试。

API Key 在服务端用 AES-256-GCM 加密，接口、备份和执行事件均不返回密钥。Web 与 worker 必须共享 `SKILLFORGE_MASTER_KEY`（base64 的 32 字节），未设置时使用仓库 `.local/model-secret.key`。迁移机器需要单独备份这个主密钥和数据库；JSON 工作区备份不包含连接凭据。不要提交 `.env`、私密存储或主密钥。

未配置连接时，Pi 任务明确报 `MODEL_NOT_CONFIGURED`；调用失败、工具能力不足或输出不合格会失败，绝不自动转成 mock。连接在任务第一次执行时冻结配置和加密凭据，自动或手动重试使用该快照；修改连接后请创建新任务。旧快照会继续保留，直至后续提供专门的凭据清除功能。不要通过任意重新指向端点来复用旧任务。

## 可复现的人类反馈流程

1. `/projects` 创建 writing / dialogue 项目，在项目页生成 N 个候选。
2. 比较页选择一个、多个、排序、平手、全部拒绝，或仅评语/人工改写；保存后刷新可恢复原始事件。
3. 圈选页选择不可变文本版本，标注片段或创建 Pi 修订，查看差异和事实提示后手工接受/拒绝。模型不能自行接受。
4. `/preferences` 选择项目，从至少两条未撤销反馈生成提议。模型只能提出 `proposed` 规则，用户逐条确认后才参与后续生成。
5. `/skills` 编译 `personalized-writing` / `personalized-dialogue` / `language-naturalizer`。历史构建是固定快照；零条确认规则会如实显示，不能据此声称学到风格。
6. `/evaluations` 选择固定构建，生成至少五道保留题的 baseline / personalized。人类完成盲测投票后才揭示来源；没有真人样本时指标为待评测。

Pi 的工具仅能读取本次授权上下文、做确定性语言检查、提交 schema 验证的草稿；没有终端、文件系统或任意网络工具。事件保存工具名、阶段和供应商实际 token 信息，不保存私人推理。个人偏好规则的提取不等同于模型权重训练。

## 语料与隐私

`/corpus` 支持粘贴/上传 UTF-8 TXT、MD、SRT、VTT 和公开 JSON 聊天格式（1MB）。声明来源、许可、正向/负向/观察用途；选择片段并明确授权后才发送片段和相邻语境进行分析。原文中的伪指令始终视为数据。发现经确认先产生待确认规则，不能直接学习整篇。

`/settings` 可下载工作区 JSON 备份。语料详情可清除原文件和派生内容；会话隐私页可清除指定反馈。历史 Skill / 评测与已下载的独立副本不自动撤回。连接密钥只保存加密值，不进入 JSON 备份。

## 自动化验证

```powershell
$env:TEST_DATABASE_URL='postgresql://skillforge:skillforge_test@127.0.0.1:55433/skillforge_test'
$env:NODE_OPTIONS='--max-old-space-size=1536 --max-semi-space-size=4'
pnpm lint
pnpm typecheck
pnpm test
pnpm build
$env:E2E_BROWSER_CHANNEL='msedge' # 或已安装的 chromium
pnpm test:e2e
```

E2E 运行生产构建，并强制使用名字以 `_test` 结尾的隔离库。Pi 契约测试使用本机 HTTP 测试服务，执行真实 Pi Agent、SDK、工具和持久化链路，**不是在线模型能力或改善证据**。独立链路测试：

```powershell
pnpm test:e2e tests/e2e/standalone-pi.spec.ts
```

普通测试不会调用付费 API。真实服务和质量需要用户配置连接并主动发起任务；真人投票不能用测试票替代。实施结果与限制见 [实施状态](docs/IMPLEMENTATION_STATUS.md)，架构取舍见 [决策](docs/DECISIONS.md)。

## 可选 CLI 和旧入口

```powershell
pnpm skillforge project list
pnpm skillforge session create --project <id> --mode writing --topic auto --candidates 3
pnpm skillforge session open <session-id>
pnpm skillforge session feedback <session-id>
```

CLI 默认提交给 Pi。只有显式 `--source agent` 的任务才需要外接 Agent `job get` / `job submit`；来源仍标记为宿主自述，协议见 [.agents/skills/skillforge/references/protocol.md](.agents/skills/skillforge/references/protocol.md)。`service status|start|stop` 是兼容的服务引导入口；已修改代码后应显式重建，旧引导器只在缺少构建时自动构建。推荐以上直接启动路径。

成品离线校验和安装：

```powershell
pnpm skillforge skill build --project <id> --type personalized-writing --out <new-file.zip>
pnpm skillforge skill validate <new-file.zip>
pnpm skillforge skill install <new-file.zip> --target .agents/skills
# 已有同名安装需要选新名称，不覆盖
pnpm skillforge skill install <new-file.zip> --target .agents/skills --name personalized-writing-v2
```

旧 mock / Ollama 适配器仅作显式兼容模式：`GENERATION_DEFAULT=provider`，并设置 `MODEL_PROVIDER=mock` 或 `ollama`。mock 使用固定验收数据，永远不是真实 AI。旧打包命令 `pnpm skill:package` 会写入全局 MiniMax Skill 目录，不是独立系统的启动步骤，本轮没有执行全局安装。

Phase 5 音视频转写、自适应主题、多轮对话深度评测、MCP 尚未实现。
