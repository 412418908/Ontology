# Ontology Platform

对标 Palantir（Foundry + AIP 裁剪版）的**本体驱动企业数据分析 / 决策平台**。

> 设计边界：本系统是 **Ontology 层**，不是数据中台层。数据治理与管道编排由下层数据中台负责，本系统只**接入与映射**已治理好的数据，并在 Ontology 内核之上提供分析、应用与 AI 决策能力。地图可视化与 Apollo 式独立部署运维本期不做。

## 子系统导航

| 子系统 | 文档 | 对标 Palantir | 定位 |
|---|---|---|---|
| S1 数据接入与映射 | [S1-data-integration.md](docs/S1-data-integration.md) | Foundry Data Connection（只读） | 连接已治理数据源 + 对象↔源映射 |
| S2 Ontology 内核 | [S2-ontology-core.md](docs/S2-ontology-core.md) | Ontology（Object/Link/Action/Function） | 语义中枢、单一事实来源 |
| S3 分析与探索 | [S3-analysis-explorer.md](docs/S3-analysis-explorer.md) | Object Explorer / Quiver / Vertex | 搜索 / 图表 / 图谱 |
| S4 应用构建 | [S4-app-builder.md](docs/S4-app-builder.md) | Workshop / Object Views / Dashboards | 低代码应用与看板（当前仅契约） |
| S5 AI 决策编排 | [S5-ai-orchestration.md](docs/S5-ai-orchestration.md) | AIP（重要） | 语义搜索 / LLM 函数 / 智能体 / NL2Query |
| S6 权限与治理 | [S6-governance.md](docs/S6-governance.md) | Foundry Security / Ontology Manager | RBAC / 对象级授权 / 审计（当前仅契约） |
| S7 技术栈选型 | [S7-tech-stack.md](docs/S7-tech-stack.md) | — | 语言/框架/运行时工程约束 |
| S1 接口文档（实现态） | [S1-api.md](docs/S1-api.md) | — | 映射 SDK / 质量门禁 |
| S2 接口文档（实现态） | [S2-api.md](docs/S2-api.md) | — | 元数据仓库 / 方法运行时 |
| Automation 自动化 | [AUTOMATION-DESIGN.md](docs/AUTOMATION-DESIGN.md) | Automate | 多 effect 规则引擎、运行历史、级联防护、暂存审批 |
| Workflow 工作流 | （暂无独立设计文档，见 `packages/workflow-builder`） | Pipeline Builder | 画布编排 + 执行引擎 + 版本发布 |
| MCP 对外工具接口 | [MCP.md](docs/MCP.md) | — | 智能体工具集暴露给外部 MCP 客户端 |
| 对标差距与路线（主键/关系） | [PALANTIR-PK-ALIGNMENT.md](docs/PALANTIR-PK-ALIGNMENT.md) | Ontology 主键与 Link Type | 自选主键待实现；join table 已对齐 |
| 规则引擎设计 | [RULE-ENGINE-DESIGN.md](docs/RULE-ENGINE-DESIGN.md) | — | 条件求值（属性/聚合/组合/函数） |
| 待办与技术债 | [BACKLOG.md](docs/BACKLOG.md) | — | 已知体验/技术债清单 |

## 架构

```
前端 Vue 3/ElementPlus(:5173) ──Vite 代理──> Express API(:4000)
                                              ├─ S1/S2 元数据路由（ontology-core / data-integration）
                                              ├─ S2 探索/聚合（object_write / link_instance，含派生属性实时计算）
                                              ├─ Automation 引擎（RuleScheduler：周期/事件触发 → 多 effect → 运行历史/暂存审批）
                                              ├─ Workflow 运行时（WorkflowRuntime：cron/事件触发 + 节点执行器）
                                              ├─ 应急响应场景（emergency-response：A0~A8 案件流程）
                                              ├─ S5 AIP（ai-orchestration：Provider/Model/Agent + SSE 流式）
                                              └─ MCP 端点（POST /mcp，工具与内置智能体同源）
                                                          └─> LLM 网关（OpenAI 兼容，默认 http://127.0.0.1:8731/v1，支持本地 qwen 等）

存储：
  - PostgreSQL(ontology)      # S2 元数据 + S3 可写侧(object_write / link_instance) + Automation 运行记录 + Workflow + AIP 配置
  - PostgreSQL(enterprise_biz)# S1 只读业务源库（organization / employee / leave_record / product / device / project 等）
```

- **元数据驱动**：S2 以"定义即数据"方式建模，所有子系统复用同一份元数据。
- **统一 PostgreSQL**：图模型以邻接表（`link_instance`）+ 索引表达，不引入独立图数据库；派生属性（count / avg / sum）通过 SQL 聚合 `link_instance` 实时计算，不落库。
- **事件驱动自动化**：对象写入发布 `onObjectWrite` 事件，Automation（去抖/批量/级联防护）与 Workflow（事件触发节点）均可订阅；级联以 `chainId/depth` + 循环检测 + 冷却防护。
- **AI 重点投入**：S5 通过本体语义注入 + 工具调用（functions / actions / rules / explore / alerts）让 LLM 多步串联完成复杂任务，并以 SSE 流式推送到前端；同一套工具经 MCP 暴露给外部客户端。
- **前端 Vue 3 + ElementPlus**：团队熟悉度优先；后端类型层（TS）与前端框架无关，可直引。

## 目录结构

```
ontology/
├── docs/                    # 子系统需求/设计文档（S0~S7 + Automation / MCP / Rule Engine）
├── packages/
│   ├── ontology-core/       # S2 核心 + Automation 引擎：类型定义 + PostgresMetadataRepository + 函数沙箱(TS) + RuleScheduler + 建表 DDL
│   ├── data-integration/    # S1：源连接 + 字段映射 + 质量门禁(MappingService)
│   ├── enterprise-biz/      # 业务场景引导：S1 接入 + S2 建模 + S3 全量下推 + 离职预警函数
│   ├── emergency-response/  # 应急响应场景：对象/关系定义 + A0~A8 流程 + AI 抽取/研判 + 演示数据
│   ├── workflow-builder/    # 工作流：画布模型 + 执行引擎 + 版本/发布 + LLM/Loop/子图节点 + 调度运行时
│   ├── ai-orchestration/    # S5：LLM 网关抽象 + AIPAgent（工具调用/流式 runStream）
│   ├── analysis-explorer/   # S3 契约（接口定义）
│   ├── app-builder/         # S4 契约（接口定义）
│   └── governance/          # S6 契约（接口定义）
├── apps/
│   ├── web/                 # 前端（Vue3 + ElementPlus + vue-router + ECharts + markdown-it + Vue Flow）
│   └── server/              # 后端（Express + tsx，单入口聚合 S1~S5 / Automation / Workflow / Emergency / MCP 路由）
├── scripts/                 # seed-emergency（应急演示数据）+ qa-automation（API/UI 回归）
└── package.json             # npm workspaces（monorepo）
```

## 已实现功能（当前状态）

| 能力 | 状态 | 说明 |
|---|---|---|
| S1 数据源接入 | ✅ | 只读源连接 CRUD（PostgreSQL/MySQL）、连接测试、库/表/字段探测、数据预览、字段级映射 + 质量门禁 |
| S2 对象/关系建模 | ✅ | object_type / link_type CRUD，字段内嵌 S1 映射，共享属性（提升/复用/转换），值类型（enum/range/regex）+ 写入校验（WRITE_VALIDATION） |
| S2 函数 | ✅ | TS 函数体存库后可在线编辑、`new Function` 运行时编译注册；函数语义（kind/pure/outputSpec）+ 输入输出校验 + 只读隔离（Python 函数体可保存，执行尚未实现） |
| S2 动作 | ✅ | action_type CRUD；前置条件 + `effect.kind='function'` 触发（手动 / Automation / Workflow） |
| Automation | ✅ | Trigger（schedule：interval/cron；event：变更类型/字段级 + 去抖/批量策略）+ Condition + Effects[]（action/notify/webhook）；运行历史、重试/回退、评估模式、staged writes 人工审批、级联防护（chainId/depth/循环检测/冷却） |
| S3 实例下推 | ✅ | 命令式 seed 脚本（bootstrap / reingest API 全量 clear+重插），RID 指向 object_write |
| S3 探索 | ✅ | 实例查询（过滤/orderBy TopN）、关联/时间过滤、Search Around、聚合（过滤/指标/分组/排序，派生属性参与聚合）、直方图、关系图谱（ECharts） |
| S4 应用构建 | 🔲 | 仅契约（docs）；当前由 Explore 图表看板（按对象类型持久化 explore_config）承担部分看板能力 |
| S5 AIP | ✅ | Provider/Model/Agent 三层配置；流式对话（SSE，思考块/工具调用块/中断标记）；对象与关系「草案确认卡片」；问数走本体查询工具（默认禁用 run_sql 查本体） |
| MCP | ✅ | `POST /mcp`（Streamable HTTP）+ stdio 桥（`apps/server/mcp-stdio.mjs`）；与内置智能体同一套工具（默认组 functions/actions/rules/explore/alerts/modeling，`sql` 需显式开启） |
| Workflow | ✅ | 画布编辑（Vue Flow）；节点：触发（schedule/event）、action、function、fork/join、LLM、loop、subgraph；变量映射 `{{trigger.x}}/{{item.x}}/{{outputs.nodeId}}`；版本/发布/回滚；运行历史、节点状态高亮、重跑；子流程循环检测 |
| 应急响应场景 | ✅ | A0 境外涉密舆情自动建案 → A1 初始关联（文档候选）→ A2 新单位自动建核查任务 → A3 单位回复 AI 抽取 → A4 专家发起检查 → A7 AI 研判 → A8 结案草稿/结案；案件图谱、收发件箱、数据池（纳入/关注/排除） |
| S6 权限 | 🔲 | 仅定义了契约（docs），未实现运行时 RBAC |

> 业务示例场景一（**人事域离职预警**）：`evaluateDimissionRisk`（派生属性，阈值默认 0.8）写 `Employee.dimissionRisk`；后台 AlertScheduler 按 `alert_rule` 周期运行【可配置】函数 +【可配置】动作（`createDimissionAlert` 生成 Alert 对象）。
>
> 业务示例场景二（**应急响应**，`packages/emergency-response`）：境外涉密舆情事件写入后由规则自动建案（EmergencyResponse），数据池聚合关联文档/单位/员工，单位自查回复经 AI 抽取实体，专家发起检查，AI 研判风险，最终生成结案草稿并结案。

## 快速开始

### 1. 前置依赖
- Node.js ≥ 18（建议 LTS）
- PostgreSQL ≥ 14，建两个库：`ontology`（元数据+实例）与 `enterprise_biz`（只读业务源）
- （可选，AIP/Workflow/应急 AI 需要）本地 LLM 网关：OpenAI 兼容服务，默认 `http://127.0.0.1:8731/v1`

```sql
CREATE DATABASE ontology;
CREATE DATABASE enterprise_biz;
-- enterprise_biz 需先灌入业务源表（organization / employee / leave_record / product / device / project 等）
-- 见 packages/enterprise-biz/sql/seed.sql
```

### 2. 安装依赖
```bash
npm install        # workspaces 一并安装
```

### 3. 初始化数据库（一键，推荐）
```bash
node scripts/init-database.mjs --yes
```
自动完成：建库（`ontology` / `enterprise_biz`）→ ontology-core + workflow-builder 建表 → enterprise_biz schema + 种子数据 → 扩展域 220 张表（每表 210 行）→ bootstrap（S1 接入 + S2 建模 + S3 全量下推）→ 应急响应演示数据（案件 ER-2026-001）→ 自动验证并打印汇总。
- `--skip-data`：只建库建表，不灌数据；`--skip-emergency`：跳过应急演示数据
- 连接凭据默认 `127.0.0.1:5432 postgres`，可用 `PGHOST / PGPORT / PGUSER / PGPASSWORD` 覆盖；可重复执行（幂等重建）
- 设计说明见 [docs/DB-INIT-DESIGN.md](docs/DB-INIT-DESIGN.md)

手动方式（备选）：
```bash
# 建 ontology 库的 S1/S2/AIP 元数据与实例表（含 Automation 四表）
DATABASE_URL="postgresql://<user>:<pass>@localhost:5432/ontology" npm run db:init
# 建 workflow 三张表（workflow / workflow_run / workflow_version）
psql "postgresql://<user>:<pass>@localhost:5432/ontology" -f packages/workflow-builder/sql/schema.sql
```
Windows PowerShell 等价写法：
```powershell
$env:DATABASE_URL="postgresql://<user>:<pass>@localhost:5432/ontology"; npm run db:init
psql $env:DATABASE_URL -f packages/workflow-builder/sql/schema.sql
```

### 4. 灌业务数据（按需）
```bash
npm run bootstrap -w @ontology/enterprise-biz   # S1 接入 + S2 建模 + S3 全量下推
npm run seed:emergency    # 应急响应：本体定义 + 自动化规则 + 演示数据（含在办案件 ER-2026-001）
# 后端运行中也可调 POST /api/admin/reingest 全量重建（S1+S2+S3）
```
> 后端冷启动**不再自动 bootstrap**（2026-11-23 起关闭）；启动时仅拉起规则调度器与 Workflow 运行时。

### 5. 启动后端（端口 4000）
```bash
cd apps/server
# 环境变量（有默认值，可省略）
export META_DATABASE_URL="postgresql://<user>:<pass>@localhost:5432/ontology"
export ENTERPRISE_BIZ_URL="postgresql://<user>:<pass>@localhost:5432/enterprise_biz"
npm start          # tsx 运行
```
启动行为：
- 有启用的 Automation 规则才拉起 `RuleScheduler`（10s tick）；`WorkflowRuntime.start()` 总是启动（cron/interval + 对象事件触发）。
- LLM 网关变量：`AIP_BASE_URL`（默认 `http://127.0.0.1:8731/v1`）/ `AIP_MODEL` / `AIP_API_KEY`。
- MCP 变量：`MCP_TOKEN`（设置后 `/mcp` 要求 Bearer 鉴权）、`MCP_TOOL_GROUPS`（限制工具组）。

> 后端为 **tsx 非热重载**：改代码后需 `pkill -f "tsx apps/server"` 再 `npm start` 才生效（Windows 下结束对应 node 进程后重启）。

### 6. 启动前端（端口 5173）
```bash
cd apps/web
npm run dev        # Vite；/api 代理到 :4000（已关闭 SSE 缓冲 buffer:false）
```
浏览器打开 `http://localhost:5173`。左侧图标导航：总览 / 数据源 / 本体（对象、关系、函数、动作、自动化、工作流、探索）/ 告警 / AIP / 应急响应。

### 7. 测试与回归
```bash
npm test                  # vitest run（需本地 PostgreSQL）
npm run qa:automation     # Automation API 回归（需后端 :4000 运行）
npm run qa:automation:ui  # Automation 页面 UI 回归（Playwright，需前端 :5173 运行）
```

### 8. MCP 接入（可选）
```bash
cd apps/server
MCP_URL=http://127.0.0.1:4000/mcp [MCP_TOKEN=xxx] node mcp-stdio.mjs   # stdio 桥（Claude Desktop 等）
```
详细配置与安全提示见 [docs/MCP.md](docs/MCP.md)。

## 主要 API 一览（后端 Express）

| 分组 | 路径 | 说明 |
|---|---|---|
| 运维 | `GET /api/health`；`POST /api/admin/reingest` + `/status` | 健康检查；全量重建 S1/S2/S3 |
| S1 | `/api/s1/connections` (GET/POST/PUT/DELETE) | 只读源连接管理 |
| S1 | `/api/s1/connections/:id/probe` `/test` `/schemas` `/tables` `/tables/:t/rows` `/databases` | 连接测试 / 表字段探测 / 数据预览 |
| S2 | `/api/s2/object-types[/:apiName]` (GET/POST/PUT/DELETE) | 对象类型 CRUD |
| S2 | `/api/s2/object-types/with-mapping` (POST) | 组合创建：对象类型 + 字段映射 + 质量门禁 |
| S2 | `/api/s2/object-types/:t/derived/:p`、`/explore-config`、`/:apiName/sync` | 派生属性实时计算 / 探索配置 / 实例同步 |
| S2 | `/api/s2/shared-properties`（+`/convert` `/apply`）、`/api/s2/value-types` | 共享属性 / 值类型 |
| S2 | `/api/s2/link-types`（+`/from-draft`、`/:apiName/sync`） | 关系类型 CRUD |
| S2 | `/api/s2/functions[/:fn]`、`/functions/:fn/invoke` | 函数 CRUD 与手动执行 |
| S2 | `/api/s2/actions[/:a]`、`/actions/:a/trigger` | 动作 CRUD 与手动触发 |
| S2 | `/api/s2/automations[/:apiName]`（+`/run` `/runs`）、`/api/s2/automation-runs/:id` | Automation CRUD、手动运行、运行历史 |
| S2 | `/api/s2/staged-effects`（+`/approve` `/reject`） | 暂存写入人工审批 |
| S2 | `/api/s2/rules/preview` `/run`、`/api/s2/notifications`、`/api/s2/alerts` | 规则预览/兼容入口、通知、告警实例 |
| S2 | `/api/s2/explore/instances/:t`、`/explore/query`、`/explore/links`、`/explore/aggregate`、`/explore/histogram` | 实例、关联、聚合、直方图 |
| AIP | `/api/aip/providers`（+`/probe`）`/models` `/agents` | Provider/Model/Agent 三层配置 CRUD |
| AIP | `/api/aip/agent/:id/stream` (POST) | **流式对话（SSE）** |
| AIP | `/api/aip/agent/:id/run` (POST)、`/agents/:id/conversations` | 非流式对话（兼容）、会话管理 |
| Workflow | `/api/workflows`（+`/validate` `/run` `/publish` `/versions` `/versions/:v/rollback` `/runs`） | 工作流 CRUD/校验/运行/发布/版本/回滚/历史 |
| Workflow | `/api/workflow-runs/:id` | 单次运行详情（节点状态/耗时/输出） |
| Emergency | `/api/emergency/events` (POST) | 舆情事件写入（触发 A0 建案） |
| Emergency | `/api/emergency/cases[/:id]`（+`/graph` `/candidates` `/tasks` `/analysis` `/analyze` …） | 案件列表/详情/图谱/候选/任务/研判 |
| Emergency | `/api/emergency/tasks/:id/receive|submit`、`/inbox`、`/candidates/:id/accept|reject`、`/extracted/:id/accept|reject`、`/closure-draft`、`/close` | 收发件箱、候选裁决、结案 |
| MCP | `POST /mcp` | Streamable HTTP MCP 端点（工具与内置智能体同源） |

## 已知边界与后续方向

- **实例下推为命令式全量覆盖**：当前 `seed*` 函数每次 `clear + 重插`，源库单条变更需整表重推（未做增量 upsert / 调度解耦）。后续拟向 Palantir Foundry Sync 模式靠拢：增量 upsert（基于 RID）+ 可手动/定时触发 API + source 列→属性映射配置化。
- **S6 权限未实现**：RBAC / 对象级授权仅为文档契约；AIP/MCP 工具调用暂无审计表与风险分级（见 BACKLOG B9–B13）。
- **MCP 安全**：工具集含管理类能力（create_rule / delete_instance 等），暴露前应设置 `MCP_TOKEN` 并用 `MCP_TOOL_GROUPS` 收敛为只读组（见 docs/MCP.md）。
- **前端业务域归类**：当前 Ontology Manager 按原语类型（对象/关系/函数/动作/规则）分页浏览，尚无「按业务域聚合视图」（对标 Palantir Object type groups）。此能力待设计。

详见各 `docs/S*.md` 子系统文档与 `docs/BACKLOG.md`。
