-- S0 Ontology Platform — 统一 PostgreSQL 存储 DDL
-- 适用范围：S2 元数据（图拓扑）+ S1 映射配置。
-- 执行：psql "$DATABASE_URL" -f packages/ontology-core/sql/schema.sql
-- 说明：测试可重复执行（先 DROP）。生产应改为迁移脚本（如 drizzle/prisma）。

-- automation 四表须先删（automation 外键指向 action_type；CASCADE 下顺序不敏感，按依赖列出）
DROP TABLE IF EXISTS notification CASCADE;
DROP TABLE IF EXISTS automation_staged_effect CASCADE;
DROP TABLE IF EXISTS automation_run CASCADE;
DROP TABLE IF EXISTS automation CASCADE;
DROP TABLE IF EXISTS shared_property CASCADE;
DROP TABLE IF EXISTS validation_issue CASCADE;
DROP TABLE IF EXISTS value_type CASCADE;
DROP TABLE IF EXISTS aip_message CASCADE;
DROP TABLE IF EXISTS aip_conversation CASCADE;
DROP TABLE IF EXISTS aip_agent CASCADE;
DROP TABLE IF EXISTS aip_model CASCADE;
DROP TABLE IF EXISTS aip_provider CASCADE;
DROP TABLE IF EXISTS interface_method_impl CASCADE;
DROP TABLE IF EXISTS object_interface CASCADE;
DROP TABLE IF EXISTS object_write CASCADE;
DROP TABLE IF EXISTS link_instance CASCADE;
DROP TABLE IF EXISTS ontology_function CASCADE;
DROP TABLE IF EXISTS action_type CASCADE;
DROP TABLE IF EXISTS interface_def CASCADE;
DROP TABLE IF EXISTS link_type CASCADE;
DROP TABLE IF EXISTS object_mapping CASCADE;
DROP TABLE IF EXISTS source_connection CASCADE;
DROP TABLE IF EXISTS object_type CASCADE;

-- ---------- S1 数据源连接（须先于 object_type 建表：对象类型内嵌 source_connection 外键） ----------

CREATE TABLE source_connection (
  id              TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('database','warehouse','api','file')),
  read_only       BOOLEAN NOT NULL DEFAULT TRUE,   -- 强制只读
  connection_meta JSONB NOT NULL,
  secret_ref      TEXT NOT NULL,                   -- 指向密钥库，非明文
  status          TEXT NOT NULL CHECK (status IN ('connected','error','pending')),
  icon            TEXT,                            -- 数据源图标标识，可空
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- S2 元数据（图拓扑） ----------

CREATE TABLE object_type (
  api_name             TEXT PRIMARY KEY,
  display_name         TEXT NOT NULL,
  description          TEXT,
  properties           JSONB NOT NULL,          -- PropertyDef[]
  -- S1 映射内嵌：对象类型直接携带其来源（源连接 + 源表），不再依赖独立的映射管理层。
  -- 字段级映射记录在 properties[].sourceMapping 上，源实例由 S1 下推（instanceSource='source'）。
  source_connection_id TEXT REFERENCES source_connection(id),
  source_table         TEXT,
  -- 父子明细映射（主表 + 明细表纵向关联）：明细行按外键聚合为数组/计数属性挂到主对象。
  child_table_mappings JSONB,                               -- ChildTableMapping[]，无则 NULL
  title_property       TEXT,                                -- 标题属性 api_name（列表/详情主显示字段），无则 NULL
  explore_config       JSONB NOT NULL DEFAULT '{}'::jsonb,  -- 探索页配置: { charts: string[] } 每对象类型一套独立图表
  version              INT NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 共享属性：跨多个对象类型复用的属性元数据（元数据集中，数据由各自实例持有）
-- 注意：required（是否必填）由各对象类型在"引用"处自行配置，共享侧只定义通用元数据。
CREATE TABLE shared_property (
  api_name     TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  type         TEXT NOT NULL,   -- PropertyType
  description  TEXT,
  value_type   TEXT,
  allowed_values JSONB,
  unit         TEXT,
  format       TEXT,
  default_value JSONB,
  version      INT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 值类型：语义类型 + 约束（对齐 Palantir Value Types）
-- 写入/参数校验失败记录（健康观测）
CREATE TABLE validation_issue (
  id          BIGSERIAL PRIMARY KEY,
  source      TEXT NOT NULL,          -- write | action
  object_type TEXT,
  property    TEXT,
  value       TEXT,
  message     TEXT NOT NULL,
  mode        TEXT NOT NULL,          -- warn | reject
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE value_type (
  api_name        TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  base_type       TEXT NOT NULL,
  description     TEXT,
  allowed_values  JSONB,           -- [{value,label,description}]
  constraint_def  JSONB,           -- {kind:'range'|'regex', ...}（constraint 是保留字）
  failure_message TEXT,
  example         TEXT,
  version         INT NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE link_type (
  api_name        TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  source_type     TEXT NOT NULL REFERENCES object_type(api_name),
  target_type     TEXT NOT NULL REFERENCES object_type(api_name),
  cardinality     TEXT NOT NULL CHECK (cardinality IN ('one-to-one','one-to-many','many-to-one','many-to-many')),
  -- 以 sourceCardinality/targetCardinality 为准；cardinality 为兼容旧接口的派生列
  source_cardinality TEXT NOT NULL DEFAULT 'one',
  target_cardinality TEXT NOT NULL DEFAULT 'many',
  primary_key     TEXT,
  foreign_key     TEXT,
  plural_name     TEXT,
  visibility      TEXT DEFAULT 'Normal',
  instance_source TEXT NOT NULL CHECK (instance_source IN ('source','managed')),
  version         INT  NOT NULL,
  -- 多对多 join 表后备（对齐 Palantir join table dataset）：
  -- junction_table 非空时，关系实例从该关联表读取，source_column/target_column 映射两端主键。
  junction_table  TEXT,
  source_column   TEXT,
  target_column   TEXT
);

CREATE TABLE link_instance (
  id          BIGSERIAL PRIMARY KEY,
  link_type   TEXT NOT NULL REFERENCES link_type(api_name),
  source_rid  TEXT NOT NULL,
  target_rid  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON link_instance (link_type, source_rid);
CREATE INDEX ON link_instance (link_type, target_rid);

CREATE TABLE object_write (
  id          BIGSERIAL PRIMARY KEY,
  object_type TEXT NOT NULL,
  object_rid  TEXT NOT NULL,
  patch       JSONB NOT NULL,
  actor       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 每个对象实例在可写侧仅保留一行；修改属性时合并而非覆盖。
CREATE UNIQUE INDEX uq_object_write_inst ON object_write (object_type, object_rid);

CREATE TABLE interface_def (
  api_name     TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  properties   JSONB NOT NULL,
  methods      JSONB NOT NULL,          -- InterfaceMethod[]
  version      INT  NOT NULL
);

CREATE TABLE object_interface (
  object_api_name    TEXT NOT NULL REFERENCES object_type(api_name),
  interface_api_name TEXT NOT NULL REFERENCES interface_def(api_name),
  PRIMARY KEY (object_api_name, interface_api_name)
);

CREATE TABLE ontology_function (
  api_name TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('typescript','python')),
  entry    TEXT NOT NULL,
  inputs   JSONB NOT NULL,
  outputs  JSONB NOT NULL,
  -- 函数说明：描述函数作用与入参含义，便于使用者理解。
  description TEXT,
  -- 函数体源码（TS：运行时 new Function 编译注册；为空则沿用 seed 注入的注册式实现，此时只读不可编辑）。python 暂不支持运行时执行。
  body     TEXT,
  version  INT NOT NULL,
  -- 行为语义：query=只读计算；edit=可写对象/关系（应通过 Action 触发）
  kind     TEXT NOT NULL DEFAULT 'edit',
  pure     BOOLEAN NOT NULL DEFAULT false,
  output_spec JSONB
);

CREATE TABLE interface_method_impl (
  object_api_name    TEXT NOT NULL REFERENCES object_type(api_name),
  interface_api_name TEXT NOT NULL REFERENCES interface_def(api_name),
  method_api_name    TEXT NOT NULL,
  function_api_name  TEXT NOT NULL REFERENCES ontology_function(api_name),
  PRIMARY KEY (object_api_name, interface_api_name, method_api_name)
);

CREATE TABLE action_type (
  api_name         TEXT PRIMARY KEY,
  display_name     TEXT NOT NULL,
  parameters       JSONB NOT NULL,
  validation_rules JSONB NOT NULL,
  preconditions    JSONB NOT NULL DEFAULT '[]'::jsonb,
  effect           JSONB NOT NULL,
  version          INT NOT NULL
);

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

-- ---------- AIP 三层体系：Provider / Model / Agent ----------
-- Provider：模型供应商接入点（一个 provider 下可挂多个 model）
CREATE TABLE aip_provider (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  base_url     TEXT NOT NULL DEFAULT '',
  api_key      TEXT NOT NULL DEFAULT '',
  protocol     TEXT NOT NULL DEFAULT 'openai-compatible',
  is_default   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Model：归属某个 provider；参数可探测后手工修改
CREATE TABLE aip_model (
  id              TEXT PRIMARY KEY,
  provider_id     TEXT NOT NULL REFERENCES aip_provider(id) ON DELETE CASCADE,
  api_name        TEXT NOT NULL,              -- 调用 API 时用的模型名
  display_name    TEXT NOT NULL,
  is_reasoning    BOOLEAN NOT NULL DEFAULT FALSE,
  context_window  INT,
  max_tokens      INT,
  extra           JSONB,                       -- 探测返回的其他字段
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Agent：绑定 model 子集（模型范围），默认其中一个；对话时可在子集内切换
CREATE TABLE aip_agent (
  id              TEXT PRIMARY KEY,            -- 配置标识（如 'default'）
  display_name    TEXT NOT NULL,
  system_prompt   TEXT NOT NULL,
  model_scope     JSONB NOT NULL DEFAULT '[]'::jsonb,   -- 可用模型 id 列表
  default_model_id TEXT NOT NULL DEFAULT '',             -- 默认模型 id（∈ model_scope）
  temperature     DOUBLE PRECISION NOT NULL DEFAULT 0.2,
  -- 启用能力集合：functions / actions / rules / explore / alerts
  enabled_tools   JSONB NOT NULL DEFAULT '["functions","actions","rules","explore","alerts"]'::jsonb,
  max_steps       INT NOT NULL DEFAULT 6,
  -- 可访问的对象类型白名单（空数组 = 不限制，可访问全部）
  object_types    JSONB NOT NULL DEFAULT '[]'::jsonb,
  version         INT NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- AIP 会话管理（无 memory：仅持久化多轮对话历史） ----------
-- Conversation：归属某个 Agent；一个 Agent 可含多个会话
CREATE TABLE aip_conversation (
  id              TEXT PRIMARY KEY,                       -- 会话标识（uuid）
  agent_id        TEXT NOT NULL REFERENCES aip_agent(id) ON DELETE CASCADE,
  title           TEXT NOT NULL DEFAULT '新会话',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Message：归属某个会话；按 created_at 顺序即对话顺序
CREATE TABLE aip_message (
  id              TEXT PRIMARY KEY,                       -- 消息标识（uuid）
  conversation_id TEXT NOT NULL REFERENCES aip_conversation(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','ai')),
  content         TEXT NOT NULL DEFAULT '',               -- 文本（用户问题 / 最终回复）
  timeline        JSONB NOT NULL DEFAULT '[]'::jsonb,     -- 结构化过程：思考/工具调用（仅 ai 用）
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_aip_message_conv ON aip_message(conversation_id, created_at);

-- ---------- S1 映射配置（对象↔源映射；source_connection 已提前建表） ----------

CREATE TABLE object_mapping (
  id                   TEXT PRIMARY KEY,
  -- 注：object_type 不强制外键：映射是配置，质量门禁允许目标对象类型暂不存在（quality_status='failed'）。
  -- 质量校验由 MappingService 在创建时推导（见 S1）。
  object_type          TEXT NOT NULL,
  source_connection_id TEXT NOT NULL REFERENCES source_connection(id),
  source_table         TEXT NOT NULL,
  field_mappings       JSONB NOT NULL,             -- {property, sourceColumn}[]
  incremental_meta     JSONB NOT NULL,
  quality_status       TEXT NOT NULL CHECK (quality_status IN ('unknown','passed','warning','failed')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- updated_at 自动维护
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_object_type_updated BEFORE UPDATE ON object_type
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_source_connection_updated BEFORE UPDATE ON source_connection
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_object_mapping_updated BEFORE UPDATE ON object_mapping
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_automation_updated BEFORE UPDATE ON automation
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
