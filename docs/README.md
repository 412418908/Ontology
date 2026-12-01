# 文档索引

本目录包含子系统需求文档（S0~S7，结构一致：概述 / 边界与依赖 / 一级功能需求 / 接口契约 / 对比 Palantir 的裁剪说明）与专项设计/运行文档。

## 子系统需求文档（S0~S7）

| 文档 | 子系统 | 一级功能 |
|---|---|---|
| [S0-storage-design.md](S0-storage-design.md) | 存储设计总纲 | 统一 PG 单一事实库 · 邻接表图拓扑 · 表结构示意 |
| [S1-data-integration.md](S1-data-integration.md) | 数据接入与映射 | F1.1 数据源连接 · F1.2 数据映射 · F1.3 质量校验 · F1.4 血缘目录 |
| [S2-ontology-core.md](S2-ontology-core.md) | Ontology 内核 | F2.1 对象类型 · F2.2 关系类型 · F2.3 属性/派生 · F2.4 接口 · F2.5 动作 · F2.6 函数 · F2.7 接口方法运行时引擎 |
| [S3-analysis-explorer.md](S3-analysis-explorer.md) | 分析与探索 | F3.1 对象浏览器 · F3.2 图表分析 · F3.3 图谱探索 |
| [S4-app-builder.md](S4-app-builder.md) | 应用构建 | F4.1 低代码应用 · F4.2 对象视图 · F4.3 仪表盘看板 |
| [S5-ai-orchestration.md](S5-ai-orchestration.md) | AI 决策编排 | F5.1 语义搜索 · F5.2 LLM 函数 · F5.3 智能体 · F5.4 NL2Query |
| [S6-governance.md](S6-governance.md) | 权限与治理 | F6.1 角色权限 · F6.2 定义治理 · F6.3 审计日志 |
| [S7-tech-stack.md](S7-tech-stack.md) | 技术栈选型 | 语言 / 框架 / 运行时工程约束 |

## 接口文档（实现态）

| 文档 | 说明 |
|---|---|
| [S1-api.md](S1-api.md) | S1 映射 SDK / 质量门禁 |
| [S2-api.md](S2-api.md) | S2 元数据仓库 / 方法运行时 |

## 专项设计 / 对标 / 运行文档

| 文档 | 说明 |
|---|---|
| [AUTOMATION-DESIGN.md](AUTOMATION-DESIGN.md) | Automation 模块设计（多 effect / 运行历史 / 级联防护 / staged writes）——部分表结构已演进为 `automation` 表 |
| [RULE-ENGINE-DESIGN.md](RULE-ENGINE-DESIGN.md) | 规则条件引擎（属性 / 聚合 / 组合 / 函数） |
| [MCP.md](MCP.md) | MCP 对外工具接口（Streamable HTTP + stdio 桥、鉴权与安全提示） |
| [PALANTIR-PK-ALIGNMENT.md](PALANTIR-PK-ALIGNMENT.md) | 与 Palantir 的主键 / 关系对标差距与路线 |
| [S3-vs-palantir.md](S3-vs-palantir.md) | S3 探索与 Palantir Vertex/Quiver 对比 |
| [P0-TEST-REPORT.md](P0-TEST-REPORT.md) | 查询能力 P0 批次测试报告 |
| [BACKLOG.md](BACKLOG.md) | 待办与技术债清单 |

> Workflow（`packages/workflow-builder`）暂无独立设计文档；应急响应场景（`packages/emergency-response`）以代码内定义与 A0~A8 流程注释为准。
> 总纲与项目说明见根目录 [../README.md](../README.md)。
