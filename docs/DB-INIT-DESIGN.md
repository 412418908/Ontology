# 数据库初始化设计（DB-INIT-DESIGN）

> 目的：在全新环境（本机 PostgreSQL `127.0.0.1:5432`）一次性完成 **建库 → 建表（结构）→ 灌初始数据**，并提供幂等的一键初始化脚本。
> 状态：**已评审确认**（2026-12-01，§8 决策已定）。实施物见 §5。所有路径/行号基于当前代码库（2026-12-01）。

---

## 1. 目标与范围

- 建立 2 个数据库：`ontology`（元数据 + 可写实例）、`enterprise_biz`（只读业务源）
- 补齐已知 DDL 缺口：`automation` / `automation_run` / `automation_staged_effect` / `notification`（README L126 明确标注"没有入库 DDL"）
- 灌入初始数据：业务源样例数据 + 本体元数据/实例（S1/S2/S3 bootstrap）+ 应急响应演示数据
- 产出幂等脚本 `scripts/init-database.mjs`，可重复执行

**不在范围**：后端/前端启动（由 start_server.ps1 负责）、LLM 网关与 AIP 配置（§4.4，可选）。

---

## 2. 目标环境与连接策略（已确认：方案 B）

| 项 | 值 |
|---|---|
| PostgreSQL 服务器 | `127.0.0.1:5432`，超级用户 `postgres` / `Njzf1984!(*$!!!` |
| 代码默认连接串 | `postgresql://ontology:ontology@localhost:5432/{ontology\|enterprise_biz}`（`META_DATABASE_URL` / `ENTERPRISE_BIZ_URL`，见 [index.ts L34-38](../apps/server/src/index.ts)） |

密码含特殊字符 `! ( * $`，放进连接 URL 需百分号编码：`Njzf1984%21%28%2A%24%21%21%21`。

**已确认：方案 B —— 全程使用 postgres 超管 + 环境变量**

- init 脚本自身：用 pg Client 显式参数 `{host:127.0.0.1, port:5432, user:postgres, password:...}` 直连，**绕开 URL 编码与 PowerShell 引号问题**（仅脚本内部使用）。
- 子进程（bootstrap / seed:emergency / 扩展域生成器）：由 init 脚本注入环境变量
  - `META_DATABASE_URL=postgresql://postgres:Njzf1984%21%28%2A%24%21%21%21@127.0.0.1:5432/ontology`
  - `ENTERPRISE_BIZ_URL=postgresql://postgres:Njzf1984%21%28%2A%24%21%21%21@127.0.0.1:5432/enterprise_biz`
- 后续 **start_server.ps1（服务器启动脚本）必须携带同样两个环境变量**，否则后端会回落到默认连接串（`ontology:ontology`）连不上库。

> 备选方案 A（创建专用角色 `ontology`，全部脚本零环境变量）已评估，用户选择不采用。

---

## 3. 数据库结构（DDL）

### 3.1 总览

**ontology 库 —— 26 张表**（移除废弃 alert_rule 后）

| 来源 | 表 | 说明 |
|---|---|---|
| [ontology-core/sql/schema.sql](../packages/ontology-core/sql/schema.sql)（现有 20 张，见 §3.2 变更后为 19+4） | `object_type` `shared_property` `validation_issue` `value_type` `link_type` `link_instance` `object_write` `interface_def` `object_interface` `interface_method_impl` `ontology_function` `action_type` `aip_provider` `aip_model` `aip_agent` `aip_conversation` `aip_message` `source_connection` `object_mapping` | S2 本体元数据 + S1 映射 + AIP |
| **本次新增**（追加进同一文件） | `automation` `automation_run` `automation_staged_effect` `notification` | 补齐 README L126 已知缺口 |
| [workflow-builder/sql/schema.sql](../packages/workflow-builder/sql/schema.sql)（现有） | `workflow` `workflow_run` `workflow_version` | CREATE IF NOT EXISTS，幂等 |

**enterprise_biz 库 —— 231 张表**（11 核心 + 220 扩展）

| 来源 | 表 | 说明 |
|---|---|---|
| [enterprise-biz/sql/schema.sql](../packages/enterprise-biz/sql/schema.sql) | `organization` `department` `employee` `leave_record` `product` `device` `device_department` `project` `project_member` `project_product` `monitor_log` | 治理后"干净数据"，含约束/注释 |
| 备份生成器 [sql-backup-20261123/generate-ext.mjs](../packages/enterprise-biz/sql-backup-20261123/generate-ext.mjs) | hr/erp/crm/wms/am/pm/pd/ar/fin/sec 十域 220 张表 | 自建表 + 自灌数据（见 §3.3） |

> 迁移文件 0003（function body）/0004（child_table_mappings）的列已并入主 schema.sql，新库无需执行。

### 3.2 需要修改的 SQL 文件 —— 3 处变更（均在 schema.sql）

**变更 1（必须）：追加 automation 4 张表的 DDL**

不补齐则 bootstrap 在 `createRule`（[metadata-repository.pg.ts L1637](../packages/ontology-core/src/metadata-repository.pg.ts)）直接报"relation automation does not exist"，服务端规则调度器也无法启动。列集合从代码 INSERT/UPDATE/SELECT 用法逐一反推（`docs/AUTOMATION-DESIGN.md` §5 已过时）：

```sql
-- ---------- Automation（通用自动化规则，替代旧 alert_rule） ----------
CREATE TABLE automation (
  api_name           TEXT PRIMARY KEY,
  display_name       TEXT NOT NULL,
  enabled            BOOLEAN NOT NULL DEFAULT TRUE,
  trigger            JSONB NOT NULL,                     -- {kind:'schedule'|'event', ...}
  condition_function TEXT,
  action_api_name    TEXT REFERENCES action_type(api_name),
  params             JSONB NOT NULL DEFAULT '{}'::jsonb,
  target_object_type TEXT NOT NULL DEFAULT '',
  version            INT  NOT NULL DEFAULT 1,
  condition          JSONB,                              -- 事件条件
  effects            JSONB NOT NULL DEFAULT '[]'::jsonb,
  execution          JSONB NOT NULL DEFAULT '{}'::jsonb, -- staging / cascade 链执行策略
  description        TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE automation_run (
  id                  TEXT PRIMARY KEY,
  automation_api_name TEXT NOT NULL,
  trigger_kind        TEXT NOT NULL,                     -- schedule | event
  trigger_context     JSONB NOT NULL DEFAULT '{}'::jsonb,
  status              TEXT NOT NULL,
  matched_count       INT NOT NULL DEFAULT 0,
  effect_results      JSONB NOT NULL DEFAULT '[]'::jsonb,
  error               TEXT,
  chain_id            TEXT,
  depth               INT NOT NULL DEFAULT 0,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at         TIMESTAMPTZ,
  duration_ms         INT
);
CREATE INDEX idx_automation_run_api ON automation_run (automation_api_name, started_at DESC);

CREATE TABLE automation_staged_effect (
  id                  TEXT PRIMARY KEY,
  automation_api_name TEXT NOT NULL,
  run_id              TEXT,
  effect              JSONB NOT NULL,
  flagged             JSONB NOT NULL DEFAULT '[]'::jsonb,
  status              TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','approved','rejected')),
  decided_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_staged_effect_status ON automation_staged_effect (status, created_at DESC);

CREATE TABLE notification (
  id          BIGSERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  body        TEXT,
  level       TEXT NOT NULL DEFAULT 'info',
  recipient   TEXT,
  source      TEXT,
  run_id      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_automation_updated BEFORE UPDATE ON automation
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
```

设计说明：
- `automation.action_api_name` 保留 FK（对应平台"规则必须有动作"约束；bootstrap 先建 action 后建规则，顺序满足）。
- 运行历史三表（run/staged_effect/notification）**不加外键**：qa 脚本会直接 `DELETE FROM automation_run`，代码删除规则/动作也不做级联，加 FK 反而制造运行时错误。
- `trigger`/`condition` 为保留字/易混词，作为列名在 PG 中合法（非保留关键字），与代码引号写法一致。

**变更 2（必须）：头部 DROP 列表补全，保证可重复执行**

现状 drop 列表缺 `alert_rule`（其 FK 指向 `action_type`/`ontology_function`），导致第二遍执行 `DROP TABLE action_type` 会因外键依赖失败，违背文件头"可重复执行"的声明。既然变更 3 将移除 alert_rule，drop 列表只需在块首按依赖顺序补 automation 四表：
`automation_run → automation_staged_effect → notification → automation`（automation 有 FK 指向 `action_type`，必须先删）。

**变更 3（已确认）：移除已废弃的 `alert_rule` 建表段**

代码已全部迁移到 `automation` 表，全库仅剩 3 处注释提及 alert_rule。保留会产生无用表 + 误导。
→ 从 schema.sql 删除 alert_rule 的 CREATE 段（它本来就不在 DROP 列表里，正是变更 2 所述"不可重复执行"问题的根源；删除后该问题随之消失）。

### 3.3 扩展域 220 张表 —— 从备份生成器恢复（已确认 C2）

- **执行对象**：备份生成器 [sql-backup-20261123/generate-ext.mjs](../packages/enterprise-biz/sql-backup-20261123/generate-ext.mjs)（含完整 220 表清单的原始版本）。
- 生成器**自包含**：逐表 `DROP IF EXISTS + CREATE TABLE + INSERT 210 行`（确定性随机种子 mulberry32，数据可重复），外键值从当前 department/employee/product 实际 id 中取，约束必然满足；并回写 DDL 到其所在备份目录（不影响主 sql/）。
- 由此 init **无需单独执行** `sql/schema_ext.sql`（生成器自行建表灌数据）。
- **结果**：220 张扩展表 × 210 行 ≈ 4.62 万行源数据，bootstrap S3 将下推同量级实例。
- ⚠️ **大坑**：当前主目录的 [generate-ext.mjs](../packages/enterprise-biz/sql/generate-ext.mjs) DOMAINS 已于 2026-11-23 清空，**绝不可运行**（会以空清单覆写 `sql/schema_ext.sql`）。只能运行备份目录里的版本。
- 生成器需要 `ENTERPRISE_BIZ_URL` 环境变量（由 init 脚本注入）。

---

## 4. 初始化数据（种子）

### 4.1 enterprise_biz 业务源数据（[seed.sql](../packages/enterprise-biz/sql/seed.sql)，TRUNCATE 重插）

| 表 | 行数 | 备注 |
|---|---|---|
| organization | 5 | 集团 → 4 子单位层级 |
| department | 17 | 跨 5 单位、3 层级 |
| employee | 28 | 含低工时预警样本 E0005/E0008 |
| leave_record | 14 | Employee 派生属性数据源 |
| product | 5 | 含 1 个 eol |
| device | 6 | 4 种状态 |
| device_department | 6 | 多对多 |
| project | 4 | done/running/closed |
| project_member / project_product | 10 / 5 | 多对多 |
| monitor_log | 8 | info/warn/error 样本 |
| 扩展域 220 表 | 210 行/表（约 4.62 万行） | 备份生成器，见 §3.3 |

### 4.2 ontology 元数据 + 实例（`npm run bootstrap -w @ontology/enterprise-biz`）

| 步骤 | 内容 | 数量 |
|---|---|---|
| S1 | 只读数据源 `src_enterprise_biz` 注册 | 1 |
| S2 对象类型 | 核心 7（Department/Employee/Alert/Product/Device/Project/LeaveRecord）+ 扩展 220 | 227 |
| S2 共享属性 | name/status/title/location/managerId/empCode 的提升与复用 | 6 |
| S2 关系类型 | 核心 12 + 扩展 220 | 232 |
| S2 函数 | `evaluateDimissionRisk`、`createDimissionAlert`（含可在线编辑 body） | 2 |
| S2 动作 | `createDimissionAlert`（含 preconditions） | 1 |
| S2 自动化规则 | `dimissionRiskRule`（schedule 60s，启用） | 1 |
| S3 实例下推 | Employee 28 / Department 17 / LeaveRecord 14 / Product 5 / Device 6 / Project 4 + 扩展域 220×210 ≈ 4.62 万，及 EmployeeDepartment 等全部关系实例 + 父子明细聚合 | 约 4.63 万 |

幂等：S1/S2 为 upsert/已存在跳过；S3 先清空再全量写入。后端运行中也可用 `POST /api/admin/reingest` 全量重建。

### 4.3 应急响应演示数据（`npm run seed:emergency`，已确认包含）

- 应急本体：约 17 个对象类型 + 约 20 个关系类型（PublicOpinionEvent / EmergencyResponse / Document / InspectionTask / RiskFinding 等）
- 应急自动化规则若干（依赖 §3.2 变更 1 先完成）
- 演示案件 **ER-2026-001**（在办状态），使前端"应急响应"页开箱可用

### 4.4 AIP 配置（可选，不进 init 脚本）

`aip_provider/aip_model/aip_agent` 表由 schema.sql 建立；默认 Provider/Model/Agent 通过前端"AIP 配置"页写入，需要本地 LLM 网关（默认 `http://127.0.0.1:8731/v1`，OpenAI 兼容）。不影响 init。

---

## 5. 一键初始化脚本设计（新增 `scripts/init-database.mjs`）

**为什么用 Node（pg 驱动）而不是 psql：**
- Windows 不保证 psql 在 PATH（README 的 `db:init` 依赖 psql）
- 密码特殊字符 `! ( * $`：pg Client 走 `{host, port, user, password}` 显式参数，完全绕开 URL 编码与 PowerShell 引号问题
- pg 简单查询协议可一次执行整份多语句 SQL 文件（含 `$$` 函数体）

**调用方式：**

```
node scripts/init-database.mjs [--skip-data]     # 只建库建表，不灌 bootstrap/应急数据
                               [--skip-emergency] # 跳过应急演示数据
                               [--yes]            # 跳过破坏性确认提示
```

**流程（幂等，可重复执行）：**

| 步骤 | 动作 | 幂等方式 |
|---|---|---|
| 0 | 连 `postgres` 库：创建两个数据库 `ontology` / `enterprise_biz`（不存在才建，不建角色） | 查 catalog |
| 0.5 | 检查 `node_modules`，缺失则自动 `npm install`（tsx/pg 依赖） | — |
| 1 | `ontology` 库执行 ontology-core `schema.sql`（**drop-first 全重建**，含 §3.2 三处变更） | 破坏性，见 §6 |
| 2 | `ontology` 库执行 workflow-builder `schema.sql` | IF NOT EXISTS |
| 3 | `enterprise_biz` 库执行 `schema.sql` + `seed.sql` | TRUNCATE 重插 |
| 3.5 | 子进程运行备份生成器 `node packages/enterprise-biz/sql-backup-20261123/generate-ext.mjs`（注入 `ENTERPRISE_BIZ_URL`）：重建 220 张扩展表并各灌 210 行 | DROP+CREATE 重灌，确定性种子 |
| 4 | 子进程执行 `npm run bootstrap -w @ontology/enterprise-biz`（注入 `META_DATABASE_URL` / `ENTERPRISE_BIZ_URL`） | S1/S2 upsert，S3 清空重推 |
| 5 | 子进程执行 `npm run seed:emergency`（注入 `META_DATABASE_URL`） | upsert |
| 6 | 自动跑 §7 验证清单并打印汇总 | — |

凭据：脚本默认内置 `127.0.0.1 / 5432 / postgres / Njzf1984!(*$!!!`，支持 `PGHOST/PGPORT/PGUSER/PGPASSWORD` 环境变量覆盖。脚本自身与全部子进程统一使用 postgres 超管（§2 方案 B）。

**与 start_server.ps1 的关系**：init 只管数据库，服务器启动（端口 4000）由 start_server.ps1 负责，二者解耦。初始化通常只跑一次；日常重建用 `POST /api/admin/reingest`。
**注意**：start_server.ps1 需设置 `META_DATABASE_URL` / `ENTERPRISE_BIZ_URL`（见 §2），否则后端连默认 `ontology:ontology` 失败。

---

## 6. 风险与注意事项

1. **破坏性重建**：schema.sql（两库）+ 备份生成器均为 DROP/TRUNCATE 先行 —— 重复执行 init 会清空 ontology 库全部数据（含 AIP 会话、FDE 手工修改过的函数体/对象类型）。脚本执行前输出确认提示（`--yes` 跳过）。
2. 当前主目录的 generate-ext.mjs（DOMAINS 已清空）**不可运行**（§3.3，会清空 schema_ext.sql）；只能用备份目录版本。
3. 后端冷启动**不自动 bootstrap**（README L134，2026-11-23 起关闭）—— 数据必须显式 init。
4. bootstrap 依赖 automation 表 —— 变更 1 是前置条件。
5. 扩展域下推 4.62 万实例：bootstrap 全量 S3 步骤耗时上升（预计分钟级），`seedExtensionInstances` 每实例一次 writeObjectPatch + createLinkInstance。
6. 密码硬编码进脚本（本地开发便利性取舍）：如需规避可全部走 `PG*` 环境变量。

---

## 7. 验证清单（init 脚本自动核验）

| # | 检查项 | 期望值 |
|---|---|---|
| 1 | `ontology` / `enterprise_biz` 两库存在 | ✔ |
| 2 | ontology 库 public 表数 | 26 |
| 3 | enterprise_biz 库 public 表数 | 231 |
| 4 | `SELECT count(*) FROM object_type` | 227（+应急后约 244） |
| 5 | `SELECT count(*) FROM link_type` | 232（+应急后约 252） |
| 6 | `SELECT count(*) FROM object_write WHERE object_type='Employee'` | 28 |
| 7 | `SELECT count(*) FROM object_write WHERE object_type='LeaveRecord'` | 14 |
| 8 | `SELECT count(*) FROM object_write` | 约 4.63 万（含扩展域 4.62 万） |
| 9 | `SELECT count(*) FROM hr_salary`（扩展域抽样） | 210 |
| 10 | `SELECT enabled FROM automation WHERE api_name='dimissionRiskRule'` | true |
| 11 | `SELECT count(*) FROM workflow` | 0（表就绪即可） |
| 12 | 应急案件 ER-2026-001 存在（object_write） | ✔ |
| 13 | 启动后端后 `GET /api/s2/object-types` | 227+ |

---

## 8. 决策记录（已确认）

| # | 问题 | 结论 |
|---|---|---|
| A | 连接策略 | **方案 B**：全程 postgres 超管 + 环境变量（init 脚本内部用显式参数，子进程注入 URL） |
| B | 应急响应演示数据 | **包含**（案件 ER-2026-001） |
| C | 扩展域 220 表数据 | **C2 备份生成器恢复**（210 行/表） |
| D | 废弃的 alert_rule 表 | **D1 移除** |

**实施物**：
1. 修改 [schema.sql](../packages/ontology-core/sql/schema.sql)：变更 1（+4 表 DDL）、变更 2（drop 列表补全）、变更 3（移除 alert_rule）
2. 新增 `scripts/init-database.mjs`（§5 流程）
3. 更新 README：automation DDL 缺口说明已补齐（L126/L203）、修正 `npm run bootstrap` 为 workspace 形式
