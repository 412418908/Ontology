# Ontology Platform — Code Wiki

> 对标 Palantir（Foundry + AIP 裁剪版）的**本体驱动企业数据分析 / 决策平台**。
> 设计边界：本系统是 **Ontology 层**，不是数据中台层。数据治理与管道编排由下层数据中台负责，本系统只**接入与映射**已治理好的数据，并在 Ontology 内核之上提供分析、应用与 AI 决策能力。

---

## 目录

- [1. 项目总览](#1-项目总览)
- [2. 技术栈与构建](#2-技术栈与构建)
- [3. 目录结构](#3-目录结构)
- [4. 系统架构](#4-系统架构)
- [5. 核心模块详解](#5-核心模块详解)
  - [5.1 `packages/ontology-core` — S2 Ontology 内核](#51-packagesontology-core--s2-ontology-内核)
  - [5.2 `packages/data-integration` — S1 数据接入与映射](#52-packagesdata-integration--s1-数据接入与映射)
  - [5.3 `packages/enterprise-biz` — 业务场景引导包](#53-packagesenterprise-biz--业务场景引导包)
  - [5.4 `packages/emergency-response` — 应急响应场景](#54-packagesemergency-response--应急响应场景)
  - [5.5 `packages/workflow-builder` — 工作流引擎](#55-packagesworkflow-builder--工作流引擎)
  - [5.6 `packages/ai-orchestration` — S5 AIP 编排](#56-packagesai-orchestration--s5-aip-编排)
  - [5.7 `apps/server` — 后端 API 聚合层](#57-appsserver--后端-api-聚合层)
  - [5.8 `apps/web` — 前端管理界面](#58-appsweb--前端管理界面)
- [6. 数据模型](#6-数据模型)
- [7. 关键机制深入](#7-关键机制深入)
  - [7.1 RID（对象实例标识）](#71-rid对象实例标识)
  - [7.2 派生属性计算](#72-派生属性计算)
  - [7.3 对象写入事件总线](#73-对象写入事件总线)
  - [7.4 级联防护机制](#74-级联防护机制)
  - [7.5 函数沙箱](#75-函数沙箱)
- [8. 模块依赖关系](#8-模块依赖关系)
- [9. API 一览](#9-api-一览)
- [10. 运行与部署](#10-运行与部署)
- [11. 测试](#11-测试)
- [12. 已知边界与后续方向](#12-已知边界与后续方向)

---

## 1. 项目总览

**Ontology Platform** 是一个多子系统协同的单体后端 + SPA 前端的 TypeScript 项目，以 **"元数据驱动"** 为核心设计思想，所有子系统复用同一份 Ontology 元数据。

| 子系统 | 定位 | 对标 Palantir | 实现状态 |
|---|---|---|---|
| S1 数据接入与映射 | 只读源连接 + 字段映射 + 质量门禁 | Foundry Data Connection | ✅ 完整实现 |
| S2 Ontology 内核 | 语义中枢、对象/关系/函数/动作/规则 | Ontology | ✅ 完整实现 |
| S3 分析与探索 | 搜索 / 图表 / 图谱 / 聚合 | Object Explorer / Quiver | ✅ 完整实现 |
| S4 应用构建 | 低代码看板 | Workshop / Dashboards | 🔲 仅契约 |
| S5 AI 决策编排 | Agent + SSE 流式 + 本体工具调用 | AIP | ✅ 完整实现 |
| S6 权限与治理 | RBAC / 对象级授权 | Foundry Security | 🔲 仅契约 |
| Automation | 多 effect 规则引擎 + 运行历史 | Automate | ✅ 完整实现 |
| Workflow | 画布编排 + 执行引擎 + 版本发布 | Pipeline Builder | ✅ 完整实现 |
| Emergency Response | A0~A8 应急案件流程 | — | ✅ 完整实现 |

### 核心设计原则

1. **元数据驱动**：S2 以"定义即数据"方式建模，所有子系统复用同一份元数据（`MetadataRepository` 接口）。
2. **统一 PostgreSQL**：图模型以邻接表（`link_instance`）+ 索引表达，不引入独立图数据库。派生属性通过 SQL 聚合 `link_instance` 实时计算，不落库。
3. **事件驱动自动化**：对象写入发布 `onObjectWrite` 事件，Automation 与 Workflow 均可订阅；级联以 `chainId/depth` + 循环检测 + 冷却防护。
4. **AI 重点投入**：S5 通过本体语义注入 + 工具调用让 LLM 多步串联完成复杂任务，以 SSE 流式推送到前端；同一套工具经 MCP 暴露给外部客户端。
5. **前端 Vue 3 + ElementPlus**：团队熟悉度优先；后端类型层（TS）与前端框架无关，可直引。

---

## 2. 技术栈与构建

### 后端

| 技术 | 版本 | 用途 |
|---|---|---|
| Node.js | ≥ 18 | 运行时 |
| TypeScript | ^5.5.4 | 类型系统 |
| tsx | ^4.23.12 | TS 运行器（非热重载） |
| Express | ^4.19.2 | HTTP 框架 |
| pg | ^8.12.0 | PostgreSQL 客户端 |
| @modelcontextprotocol/sdk | ^1.32.2 | MCP 协议 |

### 前端

| 技术 | 版本 | 用途 |
|---|---|---|
| Vue | 3.x | SPA 框架 |
| ElementPlus | — | UI 组件库 |
| vue-router | — | 前端路由 |
| Vite | — | 构建工具 + 开发服务器 |
| ECharts | ^5.6.0 | 图表与图谱可视化 |
| vue-echarts | ^7.0.3 | Vue + ECharts 适配 |
| Vue Flow | — | 工作流画布 |
| axios | — | HTTP 客户端 |
| markdown-it | — | Markdown 渲染 |

### 存储

| 存储 | 用途 |
|---|---|
| PostgreSQL ≥ 14 — `ontology` 库 | S2 元数据 + S3 可写侧 + Automation + Workflow + AIP 配置 |
| PostgreSQL ≥ 14 — `enterprise_biz` 库 | S1 只读业务源库 |

### 构建系统

项目使用 **npm workspaces** 管理 monorepo：

```json
// package.json
"workspaces": ["packages/*", "apps/*"]
```

---

## 3. 目录结构

```
ontology/
├── AGENT.md                              # Agent 配置
├── README.md                             # 项目说明（含架构图、API 一览、快速开始）
├── CODE_WIKI.md                          # ← 本文件
├── package.json                          # workspace 根配置
├── tsconfig.base.json                    # 共享 TS 配置
├── vitest.config.ts                      # 测试框架配置
├── start.ps1                             # Windows PowerShell 启动脚本（后端）
├── docs/                                 # 设计文档
│   ├── S0-storage-design.md              # 存储设计
│   ├── S1-data-integration.md            # S1 设计
│   ├── S2-ontology-core.md               # S2 设计
│   ├── S2-api.md                         # S2 API 实现态
│   ├── S3-analysis-explorer.md           # S3 设计
│   ├── S4-app-builder.md                 # S4 设计
│   ├── S5-ai-orchestration.md            # S5 设计
│   ├── S6-governance.md                  # S6 设计
│   ├── S7-tech-stack.md                  # 技术栈选型
│   ├── AUTOMATION-DESIGN.md              # Automation 设计
│   ├── DB-INIT-DESIGN.md                 # 数据库初始化设计
│   ├── MCP.md                            # MCP 对外接口
│   ├── RULE-ENGINE-DESIGN.md             # 规则引擎设计
│   ├── PALANTIR-PK-ALIGNMENT.md          # 对标差距分析
│   └── BACKLOG.md                        # 技术债清单
├── packages/
│   ├── ontology-core/                    # ★ S2 Ontology 内核
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── sql/
│   │   │   ├── schema.sql                # 建表 DDL（20+ 表）
│   │   │   └── migrations/              # 迁移脚本
│   │   └── src/
│   │       ├── types.ts                  # ★ 核心类型定义（单一事实来源）
│   │       ├── metadata-repository.pg.ts # ★ PostgreSQL 存储实现
│   │       ├── function-sandbox.ts       # ★ TS 函数沙箱
│   │       ├── rule-scheduler.ts         # ★ 规则调度器
│   │       ├── rule-condition.ts         # 条件求值器
│   │       ├── cron.ts                   # Cron 表达式解析
│   │       ├── change-bus.ts             # 对象写入事件总线
│   │       ├── automation-context.ts     # 自动化级联上下文
│   │       ├── interface-method-engine.ts# 接口方法多态分派
│   │       └── rid.ts                    # RID 生成/解析工具
│   ├── data-integration/                 # ★ S1 数据接入
│   │   ├── package.json
│   │   └── src/
│   │       ├── mapping-model.ts          # 映射类型定义
│   │       ├── mapping-service.ts        # MappingService（连接测试、字段探测、质量门禁）
│   │       └── mapping-store.pg.ts       # PostgreSQL 映射存储
│   ├── enterprise-biz/                   # 业务场景引导包
│   │   ├── package.json
│   │   ├── sql/                          # enterprise_biz 库建表 + 种子数据
│   │   └── src/
│   │       ├── definitions.ts            # 核心对象/关系类型定义（Department/Employee/...）
│   │       ├── definitions-ext.ts        # 扩展域 220 张表的对象/关系定义
│   │       ├── dimission-risk.ts         # 离职风险函数定义
│   │       ├── mappings.ts               # S1→S2 映射配置
│   │       └── bootstrap.ts              # seed + reingest 实现
│   ├── emergency-response/               # 应急响应场景
│   │   ├── package.json
│   │   └── src/
│   │       ├── definitions.ts            # 应急对象/关系定义
│   │       ├── automations.ts            # 自动化规则（A0~A8 流程）
│   │       ├── bootstrap.ts              # seed 实现
│   │       ├── service.ts                # EmergencyService 业务逻辑
│   │       └── ai.ts                     # AI 抽取/研判/结案草稿
│   ├── workflow-builder/                 # ★ 工作流引擎
│   │   ├── package.json
│   │   ├── sql/schema.sql                # workflow / workflow_run / workflow_version
│   │   └── src/
│   │       ├── types.ts                  # 画布类型定义（节点/边/图）
│   │       ├── engine.ts                 # WorkflowEngine（校验 + 执行）
│   │       ├── runtime.ts                # WorkflowRuntime（调度 + 事件触发）
│   │       ├── repository.ts             # WorkflowRepository（PG 存储）
│   │       └── llm.ts                    # LLM 节点执行
│   ├── ai-orchestration/                 # ★ S5 AIP 编排
│   │   ├── package.json
│   │   └── src/
│   │       ├── llm-gateway.ts            # ★ OpenAICompatibleLLM（chat + chatStream）
│   │       ├── agent.ts                  # ★ AIPAgent（多能力 Agent + ToolSpec 构建）
│   │       ├── context.ts                # trimHistory / estimateTokens
│   │       └── xml-tool-calls.ts         # XML 格式工具调用解析
│   ├── analysis-explorer/                # S3 契约（仅 interfaces）
│   ├── app-builder/                      # S4 契约（仅 interfaces）
│   └── governance/                       # S6 契约（仅 interfaces）
├── apps/
│   ├── server/                            # ★ 后端 API 聚合层
│   │   ├── package.json
│   │   ├── mcp-stdio.mjs                 # MCP stdio 桥（Claude Desktop 等）
│   │   └── src/index.ts                  # ★ 单入口 Express App（7000+ 行）
│   └── web/                              # ★ 前端 SPA
│       ├── package.json
│       ├── vite.config.ts
│       ├── index.html
│       └── src/
│           ├── main.ts                   # Vue 入口
│           ├── App.vue                   # 根组件（导航 + 侧边面板）
│           ├── api.ts                    # 前端 API 客户端封装
│           ├── router/index.ts           # 前端路由
│           ├── markdown.ts               # Markdown 工具
│           ├── components/
│           │   └── RuleExpressionBuilder.vue
│           ├── pages/
│           │   ├── Overview.vue          # 总览仪表盘
│           │   ├── s1/Connections.vue    # S1 数据源管理
│           │   ├── s2/                   # S2 Ontology Manager
│           │   │   ├── ObjectTypes.vue / ObjectTypeDetail.vue
│           │   │   ├── LinkTypes.vue
│           │   │   ├── Functions.vue / FunctionHelp.vue
│           │   │   ├── Actions.vue
│           │   │   ├── Alerts.vue (Automation)
│           │   │   ├── SharedProperties.vue
│           │   │   ├── ValueTypes.vue
│           │   │   └── Explore.vue
│           │   ├── workflow/
│           │   │   ├── WorkflowList.vue
│           │   │   └── WorkflowEditor.vue
│           │   ├── AIPPage.vue           # AIP Chat（SSE 流式）
│           │   ├── AIPAgentManagement.vue
│           │   ├── ProviderPage.vue
│           │   ├── emergency/
│           │   │   ├── EmergencyList.vue
│           │   │   ├── EmergencyDetail.vue
│           │   │   └── EmergencyInbox.vue
│           │   └── AlertsPage.vue
│           ├── utils/error.ts
│           └── styles/dialogs.css
└── scripts/
    ├── init-database.mjs                 # 一键数据库初始化
    ├── seed-emergency.ts                 # 应急响应演示数据
    ├── qa-automation.mjs                 # Automation API 回归
    └── qa-automation-ui.mjs              # Automation 页面 UI 回归（Playwright）
```

---

## 4. 系统架构

### 高层架构图

```
┌─────────────────────────────────────────────────────────────────────┐
│                      前端 Vue 3 / ElementPlus (:5173)               │
│                                                                     │
│  导航: 总览 │ 数据源 │ 本体 │ 告警 │ AIP │ 应急响应 │ 工作流        │
└──────────────┬──────────────────────────────────────────────────────┘
               │ HTTP (Vite proxy) / SSE 流式 / MCP
               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   Express API Server (:4000)                        │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                    apps/server/src/index.ts                  │    │
│  │  S1 路由 │ S2 路由 │ Automation │ Workflow │ AIP │ MCP │ Emergency │
│  └──┬─────────┬──────────┬──────────┬─────────┬──────┬────────────┘    │
│     │         │          │          │         │      │                │
│     ▼         ▼          ▼          ▼         ▼      ▼                │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │              packages/* — 共享类型与实现                     │    │
│  │                                                             │    │
│  │  ontology-core ─── MetadataRepository (interface)            │    │
│  │         │        PostgresMetadataRepository (impl)          │    │
│  │         │        TypeScriptFunctionSandbox                  │    │
│  │         │        RuleScheduler                              │    │
│  │         │        change-bus (onObjectWrite/emitObjectWrite)  │    │
│  │         ▼                                                   │    │
│  │  data-integration ── MappingService / PostgresMappingStore  │    │
│  │                                                             │    │
│  │  workflow-builder ── WorkflowEngine / WorkflowRuntime       │    │
│  │                                                             │    │
│  │  ai-orchestration ── OpenAICompatibleLLM / AIPAgent         │    │
│  │                                                             │    │
│  │  enterprise-biz ─── seed / bootstrap / 业务函数            │    │
│  │                                                             │    │
│  │  emergency-response ── EmergencyService / AI 抽取         │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                                                                     │
│     ▲ 事件总线                              ▲ 事件总线              │
│     │ onObjectWrite()                       │ onObjectWrite()       │
│     │                                       │                       │
│  RuleScheduler                         WorkflowRuntime               │
└─────────────────────────────────────┬───────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      PostgreSQL 数据库                              │
│                                                                     │
│  ┌─────────────────────────┐      ┌─────────────────────────────┐   │
│  │   ontology 库           │      │   enterprise_biz 库 (只读)   │   │
│  │                         │      │                             │   │
│  │  object_type ─┐         │      │  organization               │   │
│  │  link_type    │         │      │  employee                   │   │
│  │  ontology_function      │      │  leave_record               │   │
│  │  action_type           │      │  product                    │   │
│  │  link_instance    邻接表│      │  device                     │   │
│  │  object_write   可写侧  │      │  project                    │   │
│  │  automation ────────────│      │  ... (220+ 扩展域表)       │   │
│  │  automation_run         │      └─────────────────────────────┘   │
│  │  workflow / version / run│                                       │
│  │  aip_provider/model/agent│                                       │
│  │  source_connection      │                                       │
│  │  shared_property        │                                       │
│  │  value_type             │                                       │
│  └─────────────────────────┘                                       │
                                                                      │
┌─────────────────────────────────────────────────────────────────────┐
│               LLM 网关（OpenAI 兼容）                               │
│               默认 http://127.0.0.1:8731/v1                         │
└─────────────────────────────────────────────────────────────────────┘
```

### 架构分层

```
┌───────────────────────────────────────────────────┐
│  表现层     │ apps/web       Vue 3 + ElementPlus  │
├───────────────────────────────────────────────────┤
│  API 层     │ apps/server    Express (tsx)        │
├───────────────────────────────────────────────────┤
│  领域层     │ packages/*     业务逻辑与类型       │
│            │  ontology-core ── 核心类型 + 仓储   │
│            │  data-integration ── 数据接入      │
│            │  workflow-builder ── 工作流引擎     │
│            │  ai-orchestration ── AI Agent       │
├───────────────────────────────────────────────────┤
│  存储层     │ pg             PostgreSQL           │
└───────────────────────────────────────────────────┘
```

---

## 5. 核心模块详解

### 5.1 `packages/ontology-core` — S2 Ontology 内核

这是整个平台的**语义中枢**，被所有其他包依赖。定义了核心数据模型（类型/接口）、存储抽象（`MetadataRepository` 接口）、以及多个运行时组件。

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/index.ts)

#### 导出一览

```typescript
// 类型
export * from './types';                        // 所有核心类型定义

// RID 工具
export { rid, ridParts, ensureRid } from './rid';

// 规则条件求值
export { evaluateRuleCondition } from './rule-condition';

// Cron 表达式（支持 schedule 触发器）
export { parseCron, cronMatches, cronMinuteKey, isCronExpression } from './cron';

// 自动化级联上下文
export { runWithAutomationContext, getAutomationContext } from './automation-context';

// 对象写入事件总线
export { onObjectWrite, emitObjectWrite } from './change-bus';

// 存储实现
export { PostgresMetadataRepository } from './metadata-repository.pg';

// 运行时引擎
export { DefaultInterfaceMethodEngine } from './interface-method-engine';
export { TypeScriptFunctionSandbox } from './function-sandbox';

// 规则调度器
export { RuleScheduler } from './rule-scheduler';
```

#### 核心类型 (`types.ts`)

**文件**: [types.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/types.ts)

定义了约 **1300+ 行**的 TypeScript 接口与类型，是整个平台的"单一事实来源"。关键类型：

| 类型 | 说明 |
|---|---|
| `PropertyType` | 属性类型枚举：`string / integer / float / boolean / date / timestamp / geopoint / array / object` |
| `PropertyDef` | 属性定义：apiName、displayName、type、sourceMapping、reducer（派生属性规格）、derived 等 |
| `DerivedSpec` | 派生属性算法规格：`countLinks / avgLinks / sumLinks / minLinks / maxLinks / collectLinks / expression` |
| `ObjectType` | 对象类型：apiName、displayName、properties[]、sourceConnectionId（S1 内嵌映射）、childTableMappings |
| `LinkType` | 关系类型：sourceType、targetType、sourceCardinality、targetCardinality、instanceSource、junctionTable |
| `SharedProperty` | 共享属性：跨对象类型复用的属性元数据（元数据集中，数据各自实例持有） |
| `ValueType` | 值类型：跨对象复用的语义类型 + 约束（range/regex + allowedValues） |
| `OntologyFunction` | 函数：language（typescript/python）、entry、body、kind（query/edit）、pure、outputSpec |
| `ActionType` | 动作：parameters、effect（function/write/notify/approval）、preconditions（前置校验） |
| `AutomationRule` | 自动化规则：trigger（schedule/event）、condition（声明式/函数式）、effects[]（多效果）、execution（策略） |
| `RuleTrigger` | 触发器：schedule（interval/cron）或 event（on: object_write + debounce/batchMode/changeTypes/scope） |
| `RuleCondition` | 声明式条件：function / property / aggregate / all / any |
| `AutomationEffect` | 效果：action / function / notify / webhook（支持 retry / fallback / staging） |
| `AutomationRun` | 规则执行历史：status、matchedCount、effectResults[]、chainId、depth |
| `MetadataRepository` | **存储抽象接口**（约 40+ 方法）：对象类型 CRUD / 关系类型 CRUD / 实例查询 / 聚合 / 直方图 / 派生属性计算 / 接口方法绑定 / Automation 运行历史等 |
| `InterfaceDef` | 接口定义（多态）：properties[] + methods[] |
| `InterfaceMethod` | 接口方法：签名声明（inputs/outputs），实现由 `implementedBy='object-function'` 绑定 |
| `MethodInvocationContext / Result` | 接口方法调用上下文与返回结果 |
| `FunctionSandbox` | 函数沙箱接口：`register / execute` |
| `AIPProvider / AIPModel / AIPAgentConfig` | S5 AIP 三层配置体系 |

#### PostgresMetadataRepository

**文件**: [metadata-repository.pg.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/metadata-repository.pg.ts)

`MetadataRepository` 接口的 PostgreSQL 实现，**约 3000+ 行**。关键实现：

- **对象类型存储**：`object_type` 表，`properties` 字段为 JSONB 存储 `PropertyDef[]`
- **关系实例**：`link_instance` 表（邻接表），索引 `(link_type, source_rid)` 和 `(link_type, target_rid)` 加速双向查询
- **对象可写侧**：`object_write` 表，每个 `(object_type, object_rid)` 唯一一行，patch 合并而非覆盖
- **派生属性计算**：根据 `DerivedSpec.reducer` JSON，动态构建 SQL 聚合查询（count/sum/avg/min/max/collect `link_instance`）
- **实例查询**：`listInstances` 支持属性级过滤 + 游标分页；`searchAround` 支持关系级过滤
- **聚合查询**：`aggregateQuery` 支持 filter + groupBy（property/date/related/link）+ metrics
- **直方图**：`histogramByProperty` 用 SQL `width_bucket` 实现数值分桶
- **Automation 运行历史**：`automation_run / automation_staged_effect / notification` 四张表

#### TypeScriptFunctionSandbox

**文件**: [function-sandbox.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/function-sandbox.ts)

```typescript
export interface FunctionContext {
  repo: MetadataRepository;
  objects: (objectType: string) => Promise<Array<{ objectRid: string; properties: Record<string, unknown> }>>;
  links: (linkType: string) => Promise<Array<{ sourceRid: string; targetRid: string }>>;
}

export class TypeScriptFunctionSandbox implements FunctionSandbox {
  private registry = new Map<string, TsFn>();
  private ctx: FunctionContext | null = null;

  // 注入上下文（server 启动时注入 repo）
  setContext(ctx: FunctionContext): void;

  // 预注册函数（代码方式）
  register(apiName: string, fn: TsFn): void;
  has(apiName: string): boolean;

  // 从存库的 TS 源码编译注册（new Function 运行时编译）
  registerFromSource(apiName: string, body: string): void;

  // 执行函数
  async execute(fnApiName: string, args: Record<string, unknown>): Promise<unknown>;
}
```

**设计**：当前以"按 entry 注册的可调用函数表"模拟沙箱隔离；真实环境应替换为 `@isolated-vm` 等资源隔离方案。Python 函数体可存库但暂不支持运行时执行。

#### RuleScheduler

**文件**: [rule-scheduler.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/rule-scheduler.ts)

```typescript
export class RuleScheduler {
  constructor(repo: MetadataRepository, sandbox: FunctionSandbox, opts?: RuleSchedulerOptions)

  start()                              // 启动定时轮询
  stop()                               // 停止

  // 核心评估方法：可被 API 手动触发，或 event 触发器调用
  async evaluateRule(rule: AutomationRule, now?: number, triggerContext?: Record<string, unknown>, opts?: { force?: boolean }): Promise<RuleEvaluationResult>

  // 事件触发入口：按 rule 的 event trigger 配置进行 debounce/batch
  async dispatchObjectWrite(objectType: string, objectRid: string, patch: Record<string, unknown>, chain?: AutomationContext, opts?: { changeType?: string; beforePatch?: any; afterPatch?: any }): Promise<void>
}
```

**设计要点**：

1. **Trigger 可配置**：schedule（interval/cron 节流）/ event（对象写入事件 + debounce/batchMode/changeTypes/scope）
2. **Condition 可配置**：声明式（property/aggregate/all/any/function）或函数式（conditionFunction）
3. **多 Effect**：action/function/notify/webhook，各自可 retry/fallback/staging
4. **级联防护**：
   - `chainId` + `path[]` 检测循环引用
   - `depth` + `chainDepthLimit` 限制最大深度（默认 5）
   - `cooldownSeconds` 冷却：同一 automation + 对象在窗口内只执行一次
5. **Action 前置校验**：`preconditions[]` 对每个命中对象逐条校验（requiredProperty / minValue / maxValue / notEmpty）

#### change-bus（事件总线）

**文件**: [change-bus.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/change-bus.ts)

进程内发布-订阅总线，连接 `writeObjectPatch`（存储层）与 `RuleScheduler`/`WorkflowRuntime`（订阅方）。

```typescript
interface ObjectWriteEvent {
  objectType: string;
  objectRid: string;
  patch: Record<string, unknown>;
  actor: string;
  at: number;
  changeType?: 'created' | 'updated' | 'deleted';
  beforePatch?: Record<string, unknown> | null;
  afterPatch?: Record<string, unknown>;
  chain?: { chainId: string; depth: number; path: string[] };  // 自动化链路
}

function onObjectWrite(listener: ObjectWriteListener): () => void;  // 订阅，返回取消函数
function emitObjectWrite(e: ObjectWriteEvent): void;                 // 发布
```

**注意**：只覆盖"平台自身写入"（同步 / 动作 / 函数），源库直接变更不会触发。

#### 其他模块

| 模块 | 文件 | 功能 |
|---|---|---|
| `rid.ts` | [rid.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/rid.ts) | `rid(type, id)` → `"Type:primaryKey"`；`ridParts` 反解析；`ensureRid` 幂等补前缀 |
| `cron.ts` | `cron.ts` | `parseCron / cronMatches / cronMinuteKey / isCronExpression` |
| `rule-condition.ts` | `rule-condition.ts` | `evaluateRuleCondition` 递归求值声明式条件 |
| `automation-context.ts` | `automation-context.ts` | 级联上下文：`chainId / depth / path`，自动检测循环 |
| `interface-method-engine.ts` | `interface-method-engine.ts` | 多态分派：objectType → interface → method → resolve Function → sandbox 执行 |

---

### 5.2 `packages/data-integration` — S1 数据接入与映射

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/data-integration/src/index.ts)

```
src/
├── mapping-model.ts     # 映射类型定义（SourceConnection 等）
├── mapping-service.ts   # ★ MappingService：连接测试、表/字段探测、字段级映射、质量门禁
└── mapping-store.pg.ts  # ★ PostgresMappingStore：源连接 CRUD + 映射存储
```

#### 核心类

| 类 | 方法 | 说明 |
|---|---|---|
| `PostgresMappingStore` | `listSourceConnections / getSourceConnection / registerSourceConnection / ...` | 存储 `source_connection` 表 |
| `MappingService` | `registerSourceConnection(id, kind, connectionMeta, ...)` | 连接管理 + 探测 + 质量门禁 |

**连接探测**：支持 PostgreSQL 和 MySQL，可探测库列表、schema 列表、表结构、表数据预览。

**质量门禁**：在对象类型创建时校验映射完整性（必填属性必须有 sourceMapping）。

---

### 5.3 `packages/enterprise-biz` — 业务场景引导包

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/enterprise-biz/src/index.ts)

这是一个**业务场景引导包**，定义了完整的 S1→S2→S3 建模方案 + seed 脚本。

#### 核心文件

| 文件 | 功能 |
|---|---|
| `definitions.ts` | 核心对象/关系类型定义：Department、Organization、Employee、LeaveRecord、Product、Device、Project |
| `definitions-ext.ts` | 扩展域 220 张表的对象/关系定义 |
| `dimission-risk.ts` | 离职风险函数定义（`evaluateDimissionRisk` / `createDimissionAlert`） |
| `mappings.ts` | S1 源表 → S2 对象的映射配置 |
| `bootstrap.ts` | `seedEnterpriseBiz`（S1/S2 建模）、`seedEmployeeInstances` 等实例下推函数 |

#### 导出函数

```typescript
// seed 函数（S3 实例下推）
seedEnterpriseBiz(pool)          // S1/S2 建模定义同步
seedDepartmentInstances(repo)    // Department 实例 + 层级关系
seedEmployeeInstances(repo)     // Employee 实例 + 隶属/汇报关系
seedLeaveRecordInstances(repo)   // LeaveRecord 实例
seedBusinessObjectInstances(repo)// Product / Device / Project 实例
seedExtensionInstances(repo)    // 扩展域 220 表
seedChildDetailInstances(repo)  // 父子明细实例

// 函数注册 + 沙箱
buildSandbox(repo)               // 创建沙箱 + 注册函数
registerDbFunctions(repo, sb)    // 从 DB 加载可编辑函数体，注册到沙箱
functions                        // 预定义函数数组（含 dimission-risk）
registerDimissionRisk(repo, sb) // 注册离职风险函数

// 调度器辅助
startScheduler(repo, tickMs)     // 启动 RuleScheduler
runWithReadOnly(fn)              // 只读隔离包装（函数沙箱内执行查询类函数时用）
makeExecuteCondition(sb, opts)   // 构建规则条件执行器
```

#### 业务示例：离职预警

```
Employee 源库字段
  ↓ S1 映射
Employee 对象类型（含 dimissionRisk / riskScore / riskLevel 可写属性）
  ↓ evaluateDimissionRisk 函数（后台周期执行）
dimissionRisk=true 的 Employee 实例
  ↓ Automation 规则（trigger: schedule + condition: property dimissionRisk=true + effect: action createDimissionAlert）
Alert 对象实例（写入 object_write）
```

---

### 5.4 `packages/emergency-response` — 应急响应场景

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/emergency-response/src/index.ts)

完整的 A0~A8 应急响应案件流程实现，演示 Ontology 内核在真实业务场景中的用法。

| 文件 | 功能 |
|---|---|
| `definitions.ts` | EmergencyResponse（案件）、DocumentCandidate（候选文档）、EmergencyTask（核查任务）、UnitReply（单位回复）、ExpertCheck（专家检查）、AIJudgement（AI 研判）、ClosureDraft（结案草稿） |
| `automations.ts` | A0~A8 自动化规则定义（境外涉密舆情自动建案 → 关联 → 核查 → 抽取 → 检查 → 研判 → 结案） |
| `bootstrap.ts` | `ensureEmergencyOntology`（S1/S2 建模）、`ensureEmergencyAutomations`（规则定义）、`seedEmergencyDemo`（ER-2026-001 演示数据） |
| `service.ts` | `EmergencyService`：案件 CRUD、图谱构建、候选管理、任务管理、研判、结案 |
| `ai.ts` | `extractFromText`（AI 实体抽取）、`analyzeCaseText`（AI 研判）、`generateClosureDraftText`（结案草稿生成） |

---

### 5.5 `packages/workflow-builder` — 工作流引擎

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/workflow-builder/src/index.ts)

完整的画布编排工作流引擎，支持触发 → action → function → fork/join → LLM → loop → subgraph。

#### 核心类型 (`types.ts`)

| 类型 | 说明 |
|---|---|
| `WorkflowNodeType` | `trigger / action / function / fork / join / llm / loop / subgraph` |
| `WorkflowNode` | 节点：id、type、position（画布坐标）、config |
| `WorkflowEdge` | 边：source、target、branch（true/false）、label |
| `WorkflowGraph` | 画布图：nodes[] + edges[] |
| `WorkflowDefinition` | 工作流定义：apiName、displayName、status、graph、version、publishedVersion |
| `WorkflowRun` | 运行实例：id、status、triggerContext、nodeRuns[]、durationMs |

#### 核心类

| 类 | 文件 | 说明 |
|---|---|---|
| `WorkflowRepository` | `repository.ts` | workflow / workflow_version / workflow_run 三张表的 PG 存储 |
| `WorkflowEngine` | `engine.ts` | 校验（环检测、必填配置检查）+ 路径执行（BFS/DAG 遍历）+ 子流程循环检测 |
| `WorkflowRuntime` | `runtime.ts` | 调度（interval/cron 节流）+ 事件触发（debounce/batchMode）+ 对象写入事件订阅 |

#### WorkflowEngine 执行流程

```
1. validate(workflow) ── 环检测（DFS 三色标记）+ 必填配置检查
2. run(workflow, input, stack) ──
   a. resolveItems(input) ── 从 triggerContext 解析 items
   b. executePath(graph, trigger.id, ctx) ── 从 trigger 节点开始 BFS 遍历边
      ├─ trigger → 跳过（已校验）
      ├─ action → sandbox.execute(actionApiName, params)
      ├─ function → sandbox.execute(function, params)
      ├─ fork → evaluateRuleCondition(condition) → 选边
      ├─ join → 等待所有入边
      ├─ llm → runLlm(prompt)
      ├─ loop → 遍历 items/query，逐次调用 action/function
      └─ subgraph → 递归调用 engine.run(子 workflow, items, stack + [当前])
3. 变量映射：{{trigger.x}} / {{item.x}} / {{outputs.nodeId}}
```

---

### 5.6 `packages/ai-orchestration` — S5 AIP 编排

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ai-orchestration/src/index.ts)

AIP（AI Platform）三层配置体系 + 多能力 Agent 运行时。

#### 核心类

| 类 | 文件 | 说明 |
|---|---|---|
| `OpenAICompatibleLLM` | [llm-gateway.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ai-orchestration/src/llm-gateway.ts) | OpenAI 协议客户端：`chat(req)` + **`chatStream(req)` AsyncGenerator**（SSE 流式） |
| `AIPAgent` | [agent.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ai-orchestration/src/agent.ts) | 多能力 Agent：通过 function-calling 承载本体全部能力 |

#### AgentRuntime 接口（进程内能力执行器）

Agent 不直接拼 SQL，而是通过 `AgentRuntime` 接口调用 server 注入的能力：

```typescript
interface AgentRuntime {
  // 函数/动作/规则
  listFunctions / listActions / listRules
  invokeFunction(name, args)
  triggerAction(name, args)
  runRules()

  // 本体探索
  listObjectTypes / getInstances / getObjectLinks
  aggregate / aggregateQuery / histogram / searchAround
  listLinkTypes / getObjectType

  // 建模
  createFunction / deleteFunction / upsertObjectTypeProperty
  computeDerived / createAction / createRule / deleteInstance
  listSourceConnections / listSourceTables / inspectSourceTable

  // 受限 NL2SQL
  runSql(sql, allowTables, limit?)
}
```

#### 工具分组（TOOL_GROUPS）

| 组名 | 包含工具 |
|---|---|
| `functions` | `invoke_function / list_functions` |
| `actions` | `trigger_action / list_actions` |
| `rules` | `run_rules / list_rules` |
| `explore` | `list_object_types / get_instances / get_object_links / search_around / aggregate / histogram` |
| `alerts` | `list_alerts` |
| `sql` | `run_sql`（受限 NL2SQL，默认禁用） |
| `modeling` | 数据源建模全流程工具（含建函数/动作/规则） |

#### 流式对话（runStream）

Agent 按 step 循环：

```
loop (maxSteps 次):
  1. 调用 LLM（chat/chatStream），传入 systemPrompt + 历史 + 可用工具
  2. 处理 LLM 返回：
     - 有 tool_calls → 逐个执行 runtime 工具 → 结果回传
     - 有 content → 流式推送 reply_chunk
     - 两者都有 → 先处理 tool_calls，content 在下一轮输出
  3. 推送事件（call → thought → action → result → reply_chunk → done）
```

**事件类型**：`AgentEvent = call | call_status | thought | action | result | reply_chunk | error | done`

#### XML 工具调用解析

`xml-tool-calls.ts` 支持解析模型以 XML 格式返回的工具调用（部分推理模型偏好 XML 而非 JSON function-calling）。

---

### 5.7 `apps/server` — 后端 API 聚合层

**入口文件**: [index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/apps/server/src/index.ts) （7000+ 行）

这是整个系统的**聚合入口**，单 Express App 承载所有子系统路由。

#### 启动流程

```typescript
// 1. 连接 PostgreSQL
const META_URL = process.env.META_DATABASE_URL || 'postgresql://ontology:ontology@localhost:5432/ontology';
const pool = new Pool({ connectionString: META_URL });

// 2. 初始化核心仓储
const repo = new PostgresMetadataRepository(pool);
const store = new PostgresMappingStore(pool);
const mappingSvc = new MappingService(store, repo);

// 3. 共享沙箱（惰性构建）
let sharedSandbox: TypeScriptFunctionSandbox | null = null;
async function getSandbox() {
  if (!sharedSandbox) {
    sharedSandbox = buildSandbox(repo);
    await registerDbFunctions(repo, sharedSandbox);
  }
  return sharedSandbox;
}

// 4. 事件总线订阅（onObjectWrite）
//    → RuleScheduler.dispatchObjectWrite
//    → WorkflowRuntime.dispatchObjectWrite
onObjectWrite((e) => {
  void ruleScheduler.dispatchObjectWrite(...);
  void getWorkflowRuntime().then(rt => rt.dispatchObjectWrite(...));
});

// 5. 启动调度器（仅当存在启用规则时）
async function startRuleSchedulerIfNeeded() { ... }

// 6. WorkflowRuntime.start() 总是启动
async function getWorkflowRuntime() { ... }
```

#### Reingest（全量重建）

可通过 `POST /api/admin/reingest` 触发：

```typescript
async function runReingest(): Promise<ReingestReport> {
  // 1. S1/S2 建模定义同步
  await seedEnterpriseBiz(pool);
  // 2. S3 实例下推（clear + 重插）
  await seedDepartmentInstances(repo);
  await seedEmployeeInstances(repo);
  // ...（6 步）
  // 3. 函数定义 + 沙箱注册
  // 4. 告警调度器
}
```

#### 关键辅助函数

| 函数 | 说明 |
|---|---|
| `startRuleSchedulerIfNeeded()` | 启动时检查是否有启用的 Automation 规则，有则启动 RuleScheduler |
| `refreshRuleScheduler(reason)` | 函数 CRUD 后重建调度器沙箱 |
| `runReingest()` | 全量重建 S1/S2/S3（幂等） |
| `getSandbox()` / `getWorkflowRuntime()` | 惰性初始化单例 |

---

### 5.8 `apps/web` — 前端管理界面

#### 路由结构

**文件**: [router/index.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/apps/web/src/router/index.ts)

| 路由 | 组件 | 说明 |
|---|---|---|
| `/` | `Overview.vue` | 总览仪表盘 |
| `/alerts` | `AlertsPage.vue` | 告警列表 |
| `/s1/connections` | `Connections.vue` | 数据源管理 |
| `/s2/object-types[/:apiName]` | `ObjectTypes.vue / ObjectTypeDetail.vue` | 对象类型 CRUD |
| `/s2/link-types` | `LinkTypes.vue` | 关系类型 CRUD |
| `/s2/functions` | `Functions.vue` | 函数管理 + 在线编辑 |
| `/s2/actions` | `Actions.vue` | 动作 CRUD |
| `/s2/automations` | `Alerts.vue` | Automation 规则（原 Alerts 页） |
| `/s2/workflows` | `WorkflowList.vue` | 工作流列表 |
| `/s2/workflows/:apiName` | `WorkflowEditor.vue` | 画布编辑（Vue Flow） |
| `/s2/shared-properties` | `SharedProperties.vue` | 共享属性 |
| `/s2/value-types` | `ValueTypes.vue` | 值类型 |
| `/s2/explore/:objectType?` | `Explore.vue` | 探索页（实例/聚合/直方图/图谱） |
| `/aip` | `AIPPage.vue` | AIP Chat（SSE 流式） |
| `/aip/agents` | `AIPAgentManagement.vue` | Agent 配置 |
| `/aip/providers` | `ProviderPage.vue` | Provider 管理 |
| `/emergency[/inbox|:id]` | `Emergency*.vue` | 应急响应 |

#### 导航布局（App.vue）

```
┌────────────────────────────────────────────┐
│  左侧 48px 图标导航 (home/s1/s2/alerts/aip) │
├──────┬─────────────────────────────────────┤
│      │                                     │
│ 次级 │         主内容区                    │
│ 侧边 │                                     │
│ 面板 │                                     │
│      │                                     │
└──────┴─────────────────────────────────────┘
```

#### API 客户端（api.ts）

**文件**: [api.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/apps/web/src/api.ts)

基于 axios 封装 `http.get<SourceConnection[]>('/s1/connections')` 风格的调用，按 S1/S2/AIP/emergency/enterprise-biz 分组导出。

---

## 6. 数据模型

### ontology 库核心表

| 表名 | 说明 |
|---|---|
| `object_type` | 对象类型元数据：api_name (PK)、display_name、properties (JSONB)、source_connection_id、source_table、explore_config |
| `shared_property` | 共享属性元数据（跨对象类型复用） |
| `value_type` | 值类型约束：base_type、allowed_values (JSONB)、constraint_def (JSONB) |
| `link_type` | 关系类型元数据：source_type → target_type、source_cardinality、target_cardinality、instance_source、junction_table |
| `link_instance` | **邻接表**关系实例：link_type (FK)、source_rid、target_rid |
| `object_write` | **本体可写侧**实例数据：object_type、object_rid、patch (JSONB)、actor（UNIQUE object_type + object_rid） |
| `interface_def` | 接口定义（多态） |
| `object_interface` | 对象→接口映射（M:N） |
| `interface_method_impl` | 接口方法→实现函数绑定 |
| `ontology_function` | 函数定义：api_name (PK)、language、entry、body (TS 源码)、kind、pure、output_spec |
| `action_type` | 动作定义：parameters、effect (JSONB)、preconditions (JSONB) |
| `automation` | 自动化规则：trigger (JSONB)、condition (JSONB)、effects (JSONB)、execution (JSONB) |
| `automation_run` | 规则运行历史：status、matchedCount、effectResults (JSONB)、chainId、depth |
| `automation_staged_effect` | 暂存写入（人工审批） |
| `notification` | 通知记录 |
| `source_connection` | S1 数据源连接元数据 |
| `aip_provider / aip_model / aip_agent` | S5 AIP 三层配置 |
| `aip_conversation / aip_message` | AIP 会话 + 消息（含 timeline 思考/工具调用过程） |

### 实例数据流

```
enterprise_biz (只读)
  │  S1 连接 + 源表扫描
  ▼
S1 字段映射 (sourceColumn → property.apiName)
  │
  ▼
ontology 库
  ├── object_type 元数据（定义即数据）
  ├── link_instance（邻接表）── 关系实例
  ├── object_write ── 本体可写侧实例（Action 写入 / 用户修改）
  │
  ▼
S3 探索查询（实时计算派生属性）
  ├── listInstances: 合并 object_write patch + 源表数据
  ├── aggregate: SQL 聚合 link_instance
  ├── histogram: SQL width_bucket
  └── searchAround: 关系级过滤
```

---

## 7. 关键机制深入

### 7.1 RID（对象实例标识）

**文件**: [rid.ts](file:///c:/notes/20261130-ontology/ontologysource/Ontology/packages/ontology-core/src/rid.ts)

```typescript
rid('Employee', '12345')           // → "Employee:12345"
ridParts('Employee:12345')          // → { type: 'Employee', id: '12345' }
ensureRid('Employee', 'Employee:12345') // → "Employee:12345"（幂等）
ensureRid('Employee', '12345')      // → "Employee:12345"（补前缀）
```

**目的**：不同对象类型的主键值可能重叠（`Department.id=2` / `Organization.id=2`），带类型前缀后 RID 全局唯一。

### 7.2 派生属性计算

`PropertyDef.reducer` 存储序列化的 `DerivedSpec` JSON：

```typescript
// Department.employeeCount：部门人数
{ op: 'countLinks', linkType: 'EmployeeDepartment', side: 'target' }

// Department.avgWorkHours：部门平均上班时长
{ op: 'avgLinks', linkType: 'EmployeeDepartment', side: 'target', prop: 'workHours' }

// Employee.annualLeaveDays：年请假天数
{ op: 'sumLinks', linkType: 'EmployeeLeave', side: 'source', prop: 'durationDays' }
```

**计算时机**：查询时实时计算（不落库）。`PostgresMetadataRepository.computeDerived` 动态构建 SQL 聚合：

```sql
-- countLinks
SELECT count(*) FROM link_instance
WHERE link_type = 'EmployeeDepartment' AND target_rid = $1

-- avgLinks
SELECT avg(e.properties->>'workHours')::float
FROM link_instance li
JOIN object_write e ON e.object_rid = li.source_rid
WHERE li.link_type = 'EmployeeDepartment' AND li.target_rid = $1
```

### 7.3 对象写入事件总线

**连接图**：

```
writeObjectPatch() ──emitObjectWrite(e)──▶ 进程内 Set<ObjectWriteListener>
                                              │
                          ┌───────────────────┴───────────────────┐
                          ▼                                       ▼
              RuleScheduler                            WorkflowRuntime
              dispatchObjectWrite()                   dispatchObjectWrite()
              ├── debounce 定时                       ├── debounce 定时
              ├── batchMode 合并                     ├── batchMode 合并
              └── evaluateRule()                     └── engine.run()
```

### 7.4 级联防护机制

当 Automation effect 触发 Action 写入对象时：

```
Action(effect.kind='write') → writeObjectPatch()
  → emitObjectWrite({ chain: { chainId, depth: depth+1, path: [..., currentRule] } })
    → 订阅方收到事件，检查：
       1. path.includes(currentRule) → 循环检测，skip
       2. depth > chainDepthLimit(默认5) → 深度超限，skip
       3. cooldown 窗口内重复触发 → skip
       4. 上述都通过 → 执行下一条规则
```

### 7.5 函数沙箱

`TypeScriptFunctionSandbox.registerFromSource(apiName, body)` 从存库的 TS 源码编译注册：

```typescript
// 约定 body 格式：
// return (args, ctx) => {
//   const emps = await ctx.objects('Employee');
//   return { flagged: emps.filter(e => e.properties.riskScore > 80) };
// }

// 编译过程
const outer = new Function(body) as (...a: unknown[]) => (args: unknown, ctx: FunctionContext) => unknown;
const fnWithCtx = outer();  // 调用 body 字符串定义的工厂函数
const fn: TsFn = (args) => fnWithCtx(args, this.ctx);  // 绑定注入的 FunctionContext
```

`FunctionContext` 提供受限的本体访问能力：
- `ctx.repo` — MetadataRepository（完整接口）
- `ctx.objects(objectType)` — 某对象类型全部实例属性
- `ctx.links(linkType)` — 某关系类型全部实例

---

## 8. 模块依赖关系

### 依赖图（顶层）

```
apps/server ─────────────────────────────────────────┐
  ├── ontology-core (核心类型 + 存储 + 运行时)       │
  ├── data-integration (MappingService)              │
  ├── enterprise-biz (业务引导 + seed)               │
  ├── emergency-response (应急场景)                  │
  ├── workflow-builder (工作流引擎)                  │
  ├── ai-orchestration (AIP Agent)                   │
  └── express, pg, @modelcontextprotocol/sdk        │
                                                      │
packages/                                             │
  ontology-core ──────────────── 被所有其他包依赖    │
  data-integration ──── 依赖 ontology-core          │
  workflow-builder ───── 依赖 ontology-core          │
  ai-orchestration ──── 依赖 ontology-core          │
  enterprise-biz ────── 依赖 ontology-core          │
  emergency-response ── 依赖 ontology-core + enterprise-biz │
  analysis-explorer ─── 仅契约                       │
  app-builder ───────── 仅契约                       │
  governance ────────── 仅契约                       │
                                                      │
apps/                                                 │
  web ────── 独立（Vue3 + ElementPlus + axios + Vite）│
           通过 HTTP API 与 server 通信               │
           不直接 import packages/*                   │
```

### npm workspace 依赖

| 包 | 依赖 |
|---|---|
| `@ontology/server` | `@ontology/ontology-core`, `@ontology/data-integration`, `@ontology/enterprise-biz`, `@ontology/emergency-response`, `@ontology/workflow-builder`, `@ontology/ai-orchestration`, express, pg |
| `@ontology/ontology-core` | （仅 dev：pg, vitest） |
| `@ontology/data-integration` | `@ontology/ontology-core` |
| `@ontology/enterprise-biz` | `@ontology/ontology-core`, `@ontology/data-integration` |
| `@ontology/emergency-response` | `@ontology/ontology-core`, `@ontology/ai-orchestration` |
| `@ontology/workflow-builder` | `@ontology/ontology-core` |
| `@ontology/ai-orchestration` | `@ontology/ontology-core`（仅类型） |
| `@ontology/web` | （独立 SPA，通过 Vite proxy 访问后端） |

---

## 9. API 一览

详见 [README.md](file:///c:/notes/20261130-ontology/ontologysource/Ontology/README.md) 第"主要 API 一览"章节。

后端单 Express App 承载所有路由，按 `/api/<分组>/<资源>` 组织：

| 分组 | 前缀 | 说明 |
|---|---|---|
| 运维 | `/api/health`, `/api/admin/reingest` | 健康检查 + 全量重建 |
| S1 | `/api/s1/connections` | 只读源连接 CRUD + 探测 + 预览 |
| S2 元数据 | `/api/s2/object-types`, `/link-types`, `/functions`, `/actions` | 对象/关系/函数/动作 CRUD |
| S2 语义 | `/api/s2/shared-properties`, `/value-types` | 共享属性 / 值类型 |
| S2 自动化 | `/api/s2/automations`, `/automation-runs`, `/staged-effects`, `/rules` | Automation CRUD + 运行历史 + 暂存审批 |
| S2 探索 | `/api/s2/explore/instances`, `/query`, `/links`, `/aggregate`, `/histogram` | 实例查询 / 聚合 / 直方图 |
| AIP | `/api/aip/providers`, `/models`, `/agents` | Provider/Model/Agent 三层配置 |
| AIP 对话 | `/api/aip/agent/:id/stream` (POST) | **SSE 流式对话** |
| Workflow | `/api/workflows` | CRUD + 校验 + 运行 + 发布 + 版本/回滚 |
| Workflow 运行 | `/api/workflow-runs/:id` | 运行详情 |
| Emergency | `/api/emergency/events`, `/cases`, `/candidates`, `/tasks`, ... | 案件全流程 |
| MCP | `POST /mcp` | Streamable HTTP MCP 端点 |

---

## 10. 运行与部署

### 前置依赖

- **Node.js** ≥ 18（建议 LTS）
- **PostgreSQL** ≥ 14（两个库：`ontology` + `enterprise_biz`）
- （可选）**LLM 网关**：OpenAI 兼容服务，默认 `http://127.0.0.1:8731/v1`

### 一键初始化

```bash
# Windows PowerShell
node scripts/init-database.mjs --yes
```

自动完成：建库 → ontology-core + workflow-builder 建表 → enterprise_biz schema + 种子数据 → bootstrap → 应急演示数据。

### 手动数据库初始化

```bash
# 1. 建 ontology 库的 S1/S2/AIP 元数据与实例表
$env:DATABASE_URL="postgresql://<user>:<pass>@localhost:5432/ontology"
npm run db:init

# 2. 建 workflow 三张表
psql $env:DATABASE_URL -f packages/workflow-builder/sql/schema.sql
```

### 启动后端（端口 4000）

```bash
# 方式 A：使用 start.ps1（推荐）
powershell -ExecutionPolicy Bypass -File .\start.ps1

# 方式 B：直接运行
cd apps/server
$env:META_DATABASE_URL="postgresql://<user>:<pass>@localhost:5432/ontology"
npm start          # tsx 非热重载
```

**环境变量**：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `META_DATABASE_URL` | `postgresql://ontology:ontology@localhost:5432/ontology` | ontology 库连接串 |
| `ENTERPRISE_BIZ_URL` | — | enterprise_biz 库连接串（S1 只读） |
| `PORT` | `4000` | 后端端口 |
| `AIP_BASE_URL` | `http://127.0.0.1:8731/v1` | LLM 网关 |
| `AIP_MODEL` | — | 默认模型名 |
| `AIP_API_KEY` | — | API Key |
| `MCP_TOKEN` | — | 设置后 `/mcp` 要求 Bearer 鉴权 |
| `MCP_TOOL_GROUPS` | — | 限制 MCP 工具组 |

### 启动前端（端口 5173）

```bash
cd apps/web
npm run dev        # Vite；/api 代理到 :4000
```

浏览器打开 `http://localhost:5173`。

### 灌业务数据

```bash
# S1 接入 + S2 建模 + S3 全量下推
npm run bootstrap -w @ontology/enterprise-biz

# 应急响应演示数据
npm run seed:emergency

# 后端运行中也可调用
POST /api/admin/reingest
```

### MCP 接入（可选）

```bash
cd apps/server
MCP_URL=http://127.0.0.1:4000/mcp node mcp-stdio.mjs   # stdio 桥（Claude Desktop 等）
```

---

## 11. 测试

```bash
# 单元测试（vitest，需要本地 PostgreSQL）
npm test                  # vitest run
npm run test:watch        # vitest 监听

# Integration 测试（需要后端 :4000 运行）
npm run qa:automation     # Automation API 回归

# UI 回归（需要前端 :5173 运行 + Playwright）
npm run qa:automation:ui
```

### 测试文件分布

| 文件 | 测试对象 |
|---|---|
| `apps/server/src/server.integration.test.ts` | 服务器集成测试 |
| `packages/ontology-core/src/metadata-repository.pg.test.ts` | 仓储层 |
| `packages/enterprise-biz/src/dimission-risk.test.ts` | 离职风险函数 |
| `packages/data-integration/src/mapping-service.test.ts` | 映射服务 |

---

## 12. 已知边界与后续方向

| 编号 | 边界 | 说明 |
|---|---|---|
| B1 | **实例下推为命令式全量覆盖** | 当前 `seed*` 每次 clear + 重插；后续向 Palantir Foundry Sync 模式靠拢：增量 upsert（基于 RID） |
| B2 | **S6 权限未实现** | RBAC / 对象级授权仅为文档契约；AIP/MCP 工具调用暂无审计表与风险分级 |
| B3 | **MCP 安全** | 工具集含管理类能力（create_rule / delete_instance 等），暴露前应设置 `MCP_TOKEN` 并用 `MCP_TOOL_GROUPS` 收敛为只读组 |
| B4 | **前端业务域归类** | 当前 Ontology Manager 按原语类型分页浏览，尚无"按业务域聚合视图" |
| B5 | **Python 函数未实现执行** | `OntologyFunction.language='python'` 可存库但执行时抛"未实现" |
| B6 | **函数沙箱隔离** | 当前 `new Function` 仅注册式隔离，未做资源限制/权限隔离（生产应换 `@isolated-vm`） |
| B7 | **Migrations** | 建表用 DROP + CREATE，无迁移管理（生产应引入 drizzle/prisma） |
| B8 | **前端热重载** | 后端 tsx 非热重载，改代码需重启 |

更多技术债清单见 [docs/BACKLOG.md](file:///c:/notes/20261130-ontology/ontologysource/Ontology/docs/BACKLOG.md)。

---

> **文档生成时间**: 2026-12-01
> **项目版本**: 0.1.0
> 本文档基于源代码静态分析生成，所有类/方法签名以实际代码为准。
