<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { VueFlow, useVueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';
import { workflow as wfApi, s2actions, s2functions, s2 } from '@/api';
import RuleExpressionBuilder from '@/components/RuleExpressionBuilder.vue';

const route = useRoute();
const router = useRouter();
const apiName = computed(() => decodeURIComponent(String(route.params.apiName || '')));
const wf = ref<any>(null);
const nodes = ref<any[]>([]);
const edges = ref<any[]>([]);
const selectedId = ref<string | null>(null);
const actions = ref<any[]>([]);
const functions = ref<any[]>([]);
const objectTypes = ref<any[]>([]);
const workflowList = ref<any[]>([]);
const saving = ref(false);
const running = ref(false);
const runsVisible = ref(false);
const runs = ref<any[]>([]);
const runResult = ref<any>(null);
const runDetailVisible = ref(false);
const runDetail = ref<any>(null);
const versionsVisible = ref(false);
const versions = ref<any[]>([]);
const diffVisible = ref(false);
const diffRows = ref<any[]>([]);
const diffTitle = ref('');

const { onConnect } = useVueFlow();

const selected = computed(() => nodes.value.find((n) => n.id === selectedId.value) ?? null);

function labelFor(data: any): string {
  const c = data.config ?? {};
  if (data.type === 'trigger') return `触发 ${c.objectType ?? ''}`.trim();
  if (data.type === 'action') return `动作 ${c.actionApiName ?? ''}`;
  if (data.type === 'function') return `函数 ${c.function ?? ''}`;
  if (data.type === 'fork') return '分支';
  if (data.type === 'llm') return 'LLM';
  if (data.type === 'loop') return `循环 ${c.operation ?? ''}`;
  if (data.type === 'subgraph') return `子流程 ${c.workflowApiName ?? ''}`;
  if (data.type === 'join') return '汇合';
  return data.type;
}

function syncLabel(n: any) { n.label = labelFor(n.data); }

function toFlow(graph: any) {
  nodes.value = (graph?.nodes ?? []).map((n: any) => ({
    id: n.id, position: n.position ?? { x: 80, y: 80 }, label: labelFor(n), data: { ...n },
  }));
  edges.value = (graph?.edges ?? []).map((e: any) => ({
    id: e.id, source: e.source, target: e.target, label: e.branch ?? '', data: { branch: e.branch },
  }));
}

function addNode(type: string) {
  const count = nodes.value.length;
  const id = `${type}-${Date.now().toString(36)}`;
  const config: any = type === 'trigger' ? { kind: 'manual', objectType: objectTypes.value[0]?.apiName ?? '' }
    : type === 'action' ? { actionApiName: actions.value[0]?.apiName ?? '' }
    : type === 'function' ? { function: functions.value[0]?.apiName ?? '' }
    : type === 'fork' ? { condition: { kind: 'property', objectType: objectTypes.value[0]?.apiName ?? '', property: '', operator: 'eq', value: '' } }
    : type === 'llm' ? { prompt: '请总结以下对象：{{items}}', systemPrompt: '你是业务分析助手，回答简洁。' }
    : type === 'loop' ? { source: 'items', limit: 100, operation: 'action', actionApiName: actions.value[0]?.apiName ?? '' }
    : type === 'subgraph' ? { workflowApiName: '' }
    : {};
  nodes.value.push({ id, position: { x: 80 + (count % 4) * 220, y: 80 + Math.floor(count / 4) * 140 }, label: '', data: { id, type, config } });
  syncLabel(nodes.value[nodes.value.length - 1]);
  selectedId.value = id;
}

function onNodeClick(e: any) { selectedId.value = e.node?.id ?? null; }

onConnect((p: any) => {
  const source = nodes.value.find((n) => n.id === p.source);
  const isFork = source?.data?.type === 'fork';
  const outCount = edges.value.filter((e) => e.source === p.source).length;
  const branch = isFork ? (outCount === 0 ? 'true' : 'false') : undefined;
  const id = `e-${Date.now().toString(36)}`;
  edges.value.push({ id, source: p.source, target: p.target, label: branch ?? '', data: { branch } });
});

async function load() {
  try {
    const [w, acts, fns, ots, wfs] = await Promise.all([wfApi.get(apiName.value), s2actions.list(), s2functions.list(), s2.listObjectTypes(), wfApi.list()]);
    wf.value = w;
    actions.value = acts?.map((x: any) => ({ apiName: x.apiName, displayName: x.displayName ?? x.apiName })) ?? [];
    functions.value = fns?.map((x: any) => ({ apiName: x.apiName, displayName: x.displayName ?? x.apiName })) ?? [];
    objectTypes.value = ots ?? [];
    workflowList.value = (wfs ?? []).filter((x: any) => x.apiName !== apiName.value);
    toFlow(w.graph);
    if (route.query.tab === 'runs') await openRuns();
  } catch (e: any) { ElMessage.error(e.message || '加载失败'); }
}

function graphPayload() {
  return {
    nodes: nodes.value.map((n) => ({ id: n.id, type: n.data.type, position: n.position, config: n.data.config })),
    edges: edges.value.map((e) => ({ id: e.id, source: e.source, target: e.target, ...(e.data?.branch ? { branch: e.data.branch } : {}) })),
  };
}

async function save() {
  saving.value = true;
  try {
    await wfApi.update(apiName.value, { graph: graphPayload(), displayName: wf.value.displayName, status: wf.value.status });
    ElMessage.success('已保存');
    await load();
  } catch (e: any) { ElMessage.error(e.message || '保存失败'); }
  finally { saving.value = false; }
}

async function validate() {
  try {
    const r = await wfApi.validate(apiName.value);
    if (!r.errors?.length) ElMessage.success('校验通过');
    else ElMessage.error(r.errors.join('；'));
  } catch (e: any) { ElMessage.error(e.message || '校验失败'); }
}

async function run() {
  const { value } = await ElMessageBox.prompt('输入触发对象 rid（如 Employee:1）', '手动运行', {
    inputPlaceholder: 'Employee:1', confirmButtonText: '运行',
  });
  running.value = true;
  try {
    const r = await wfApi.run(apiName.value, { objectType: String(value).split(':')[0], objectRid: value });
    runResult.value = r.run;
    applyRunHighlight(r.run);
    if (r.run?.status === 'succeeded') ElMessage.success('运行成功');
    else ElMessage.error(`运行失败：${r.run?.error ?? ''}`);
  } catch (e: any) { ElMessage.error(e.message || '运行失败'); }
  finally { running.value = false; }
}

async function publish() {
  try {
    const r = await wfApi.publish(apiName.value);
    wf.value.version = r.version?.version ?? wf.value.version;
    wf.value.publishedVersion = r.version?.version ?? wf.value.publishedVersion;
    wf.value.status = 'active';
    ElMessage.success(`已发布 v${r.version?.version}`);
  } catch (e: any) { ElMessage.error(e.message || '发布失败'); }
}
async function openVersions() {
  versionsVisible.value = true;
  try { versions.value = await wfApi.versions(apiName.value); }
  catch (e: any) { ElMessage.error(e.message || '加载版本失败'); }
}
function compareCurrent(v: any) {
  const current = graphPayload();
  const oldNodes = new Map((v.graph?.nodes ?? []).map((n: any) => [n.id, n]));
  const newNodes = new Map(current.nodes.map((n: any) => [n.id, n]));
  const rows: any[] = [];
  for (const [id, n] of oldNodes) {
    if (!newNodes.has(id)) rows.push({ kind: '节点', id, change: '删除' });
    else if (JSON.stringify((n as any).config) !== JSON.stringify((newNodes.get(id) as any).config)) rows.push({ kind: '节点', id, change: '修改配置' });
  }
  for (const [id] of newNodes) if (!oldNodes.has(id)) rows.push({ kind: '节点', id, change: '新增' });
  const oldEdges = new Map((v.graph?.edges ?? []).map((e: any) => [e.id, e]));
  const newEdges = new Map(current.edges.map((e: any) => [e.id, e]));
  for (const [id] of oldEdges) if (!newEdges.has(id)) rows.push({ kind: '连线', id, change: '删除' });
  for (const [id] of newEdges) if (!oldEdges.has(id)) rows.push({ kind: '连线', id, change: '新增' });
  diffRows.value = rows;
  diffTitle.value = `v${v.version} ↔ 当前草稿`;
  diffVisible.value = true;
}

async function rollback(v: any) {
  await wfApi.rollback(apiName.value, v.version);
  ElMessage.success(`已回滚到 v${v.version}`);
  versionsVisible.value = false;
  await load();
}
async function toggleActive() {
  const next = wf.value?.status === 'active' ? 'draft' : 'active';
  await wfApi.update(apiName.value, { status: next });
  wf.value.status = next;
  ElMessage.success(next === 'active' ? '已启用事件触发' : '已停用');
}
function pretty(v: any) {
  if (v === undefined) return '—';
  try { return JSON.stringify(v, null, 2); } catch { return String(v); }
}

function applyRunHighlight(run: any) {
  const byNode = new Map<string, string>();
  for (const nr of run?.nodeRuns ?? []) byNode.set(nr.nodeId, nr.status);
  nodes.value = nodes.value.map((n) => ({
    ...n,
    class: byNode.get(n.id) === 'succeeded' ? 'wf-run-ok'
      : byNode.get(n.id) === 'failed' ? 'wf-run-failed'
      : byNode.get(n.id) === 'skipped' ? 'wf-run-skipped' : '',
  }));
}

function openRunDetail(run: any) {
  runDetail.value = run;
  runDetailVisible.value = true;
  applyRunHighlight(run);
}

async function rerun(run: any) {
  try {
    const r = await wfApi.run(apiName.value, run?.triggerContext ?? {});
    ElMessage[r.run?.status === 'succeeded' ? 'success' : 'error'](r.run?.status === 'succeeded' ? '重跑成功' : `重跑失败：${r.run?.error ?? ''}`);
    await openRuns();
    openRunDetail(r.run);
  } catch (e: any) { ElMessage.error(e.message || '重跑失败'); }
}

async function openRuns() {
  runsVisible.value = true;
  try { runs.value = await wfApi.runs(apiName.value); }
  catch (e: any) { ElMessage.error(e.message || '加载历史失败'); }
}

function setNodeParams(node: any, text: string) {
  if (!node) return;
  try {
    const v = JSON.parse(text || '{}');
    node.data.config.params = v && typeof v === 'object' ? v : {};
  } catch { /* 保留旧值 */ }
}
function nodeParamsText(node: any): string {
  return JSON.stringify(node?.data?.config?.params ?? {}, null, 2);
}

function deleteSelected() {
  if (!selected.value) return;
  edges.value = edges.value.filter((e) => e.source !== selectedId.value && e.target !== selectedId.value);
  nodes.value = nodes.value.filter((n) => n.id !== selectedId.value);
  selectedId.value = null;
}

onMounted(load);
</script>

<template>
  <div class="wf-editor">
    <div class="head">
      <div>
        <h2>{{ wf?.displayName || 'Workflow' }}</h2>
        <div class="meta mono">{{ apiName }} · v{{ wf?.version }} · published {{ wf?.publishedVersion || 0 }} · {{ wf?.status }}</div>
      </div>
      <div class="actions">
        <el-button @click="router.push('/s2/workflows')">返回列表</el-button>
        <el-button @click="validate">校验</el-button>
        <el-button @click="openRuns">运行历史</el-button>
        <el-button :loading="running" @click="run">手动运行</el-button>
        <el-button @click="openVersions">版本</el-button>
        <el-button type="success" @click="publish">发布</el-button>
        <el-button :type="wf?.status === 'active' ? 'success' : 'info'" @click="toggleActive">
          {{ wf?.status === 'active' ? '已启用' : '草稿' }}
        </el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </div>
    </div>

    <div class="body">
      <aside class="palette">
        <div class="palette-title">节点</div>
        <el-button size="small" @click="addNode('trigger')">触发 Trigger</el-button>
        <el-button size="small" @click="addNode('action')">动作 Action</el-button>
        <el-button size="small" @click="addNode('function')">函数 Function</el-button>
        <el-button size="small" @click="addNode('fork')">分支 Fork</el-button>
        <el-button size="small" @click="addNode('join')">汇合 Join</el-button>
        <el-button size="small" @click="addNode('llm')">AI LLM</el-button>
        <el-button size="small" @click="addNode('loop')">循环 Loop</el-button>
        <el-button size="small" @click="addNode('subgraph')">子流程 Subgraph</el-button>
        <div class="hint">拖拽节点；从节点边缘拖到另一个节点连线。</div>
      </aside>

      <div class="canvas">
        <VueFlow v-model:nodes="nodes" v-model:edges="edges" fit-view-on-init :min-zoom="0.3" :max-zoom="1.8" @node-click="onNodeClick">
          <Background />
          <Controls />
        </VueFlow>
      </div>

      <aside class="config">
        <template v-if="!selected">
          <div class="config-title">节点配置</div>
          <div class="muted">选择一个节点</div>
        </template>
        <template v-else>
          <div class="config-title">
            {{ selected.data.type }} <span class="mono">{{ selected.id }}</span>
            <el-button link type="danger" @click="deleteSelected">删除</el-button>
          </div>

          <template v-if="selected.data.type === 'trigger'">
            <el-form label-width="80px" size="small">
              <el-form-item label="触发方式">
                <el-select v-model="selected.data.config.kind" style="width: 100%">
                  <el-option label="手动" value="manual" />
                  <el-option label="对象事件" value="event" />
                  <el-option label="定时" value="schedule" />
                </el-select>
              </el-form-item>
              <el-form-item v-if="selected.data.config.kind === 'event'" label="对象类型">
                <el-select v-model="selected.data.config.objectType" filterable style="width: 100%">
                  <el-option v-for="o in objectTypes" :key="o.apiName" :label="o.displayName + ' (' + o.apiName + ')'" :value="o.apiName" />
                </el-select>
              </el-form-item>
              <template v-if="selected.data.config.kind === 'schedule'">
                <el-form-item label="调度方式">
                  <el-select v-model="selected.data.config.mode" style="width: 100%">
                    <el-option label="固定间隔" value="interval" />
                    <el-option label="Cron" value="cron" />
                  </el-select>
                </el-form-item>
                <el-form-item v-if="selected.data.config.mode === 'cron'" label="Cron">
                  <el-input v-model="selected.data.config.cron" placeholder="0 9 * * 1-5" />
                </el-form-item>
                <el-form-item v-else label="间隔(秒)">
                  <el-input v-model.number="selected.data.config.intervalSeconds" type="number" :min="5" />
                </el-form-item>
              </template>
              <template v-if="selected.data.config.kind === 'event'">
                <el-form-item label="变更类型">
                  <el-select v-model="selected.data.config.changeTypes" multiple style="width: 100%">
                    <el-option label="created" value="created" />
                    <el-option label="updated" value="updated" />
                    <el-option label="deleted" value="deleted" />
                  </el-select>
                </el-form-item>
                <el-form-item label="去抖(ms)">
                  <el-input v-model.number="selected.data.config.debounceMs" type="number" :min="0" />
                </el-form-item>
              </template>
            </el-form>
          </template>

          <template v-else-if="selected.data.type === 'action'">
            <el-form label-width="80px" size="small">
              <el-form-item label="Action">
                <el-select v-model="selected.data.config.actionApiName" filterable style="width: 100%">
                  <el-option v-for="a in actions" :key="a.apiName" :label="a.displayName + ' (' + a.apiName + ')'" :value="a.apiName" />
                </el-select>
              </el-form-item>
              <el-form-item label="落点类型">
                <el-input v-model="selected.data.config.targetObjectType" placeholder="可选" />
              </el-form-item>
              <el-form-item label="参数 JSON">
                <el-input :model-value="nodeParamsText(selected)" type="textarea" :rows="5" placeholder='{"key":"{{trigger.objectRid}}"}' @update:model-value="(v:string)=>setNodeParams(selected,v)" />
              </el-form-item>
              <div class="hint" v-pre>可用变量：{{trigger.objectRid}}、{{items}}、{{last}}、{{outputs.nodeId.text}}</div>
            </el-form>
          </template>

          <template v-else-if="selected.data.type === 'function'">
            <el-form label-width="80px" size="small">
              <el-form-item label="Function">
                <el-select v-model="selected.data.config.function" filterable style="width: 100%">
                  <el-option v-for="f in functions" :key="f.apiName" :label="f.displayName + ' (' + f.apiName + ')'" :value="f.apiName" />
                </el-select>
              </el-form-item>
              <el-form-item label="参数 JSON">
                <el-input :model-value="nodeParamsText(selected)" type="textarea" :rows="5" placeholder='{"key":"{{trigger.objectRid}}"}' @update:model-value="(v:string)=>setNodeParams(selected,v)" />
              </el-form-item>
            </el-form>
          </template>

          <template v-else-if="selected.data.type === 'subgraph'">
            <el-form label-width="90px" size="small">
              <el-form-item label="子流程">
                <el-select v-model="selected.data.config.workflowApiName" filterable style="width: 100%">
                  <el-option v-for="w in workflowList" :key="w.apiName" :label="w.displayName + ' (' + w.apiName + ')'" :value="w.apiName" />
                </el-select>
              </el-form-item>
            </el-form>
          </template>

          <template v-else-if="selected.data.type === 'loop'">
            <el-form label-width="90px" size="small">
              <el-form-item label="数据来源">
                <el-select v-model="selected.data.config.source" style="width: 100%">
                  <el-option label="触发对象 items" value="items" />
                  <el-option label="查询对象类型" value="query" />
                </el-select>
              </el-form-item>
              <template v-if="selected.data.config.source === 'query'">
                <el-form-item label="对象类型">
                  <el-select v-model="selected.data.config.objectType" filterable style="width: 100%">
                    <el-option v-for="o in objectTypes" :key="o.apiName" :label="o.displayName + ' (' + o.apiName + ')'" :value="o.apiName" />
                  </el-select>
                </el-form-item>
                <el-form-item label="最多条数"><el-input v-model.number="selected.data.config.limit" type="number" :min="1" /></el-form-item>
              </template>
              <el-form-item label="操作类型">
                <el-select v-model="selected.data.config.operation" style="width: 100%">
                  <el-option label="Action" value="action" />
                  <el-option label="Function" value="function" />
                  <el-option label="Subgraph" value="subgraph" />
                </el-select>
              </el-form-item>
              <el-form-item v-if="selected.data.config.operation === 'action'" label="Action">
                <el-select v-model="selected.data.config.actionApiName" filterable style="width: 100%">
                  <el-option v-for="a in actions" :key="a.apiName" :label="a.apiName" :value="a.apiName" />
                </el-select>
              </el-form-item>
              <el-form-item v-else-if="selected.data.config.operation === 'function'" label="Function">
                <el-select v-model="selected.data.config.function" filterable style="width: 100%">
                  <el-option v-for="f in functions" :key="f.apiName" :label="f.apiName" :value="f.apiName" />
                </el-select>
              </el-form-item>
              <el-form-item v-else label="子流程">
                <el-select v-model="selected.data.config.workflowApiName" filterable style="width: 100%">
                  <el-option v-for="w in workflowList" :key="w.apiName" :label="w.displayName + ' (' + w.apiName + ')'" :value="w.apiName" />
                </el-select>
              </el-form-item>
              <el-form-item v-if="selected.data.config.operation !== 'subgraph'" label="参数 JSON">
                <el-input :model-value="nodeParamsText(selected)" type="textarea" :rows="4" placeholder='{"key":"{{item.id}}"}' @update:model-value="(v:string)=>setNodeParams(selected,v)" />
              </el-form-item>
            </el-form>
          </template>

          <template v-else-if="selected.data.type === 'llm'">
            <el-form label-width="80px" size="small">
              <el-form-item label="Prompt"><el-input v-model="selected.data.config.prompt" type="textarea" :rows="6" placeholder="可用 {{items}} / {{title}} / {{objectRid}}" /></el-form-item>
              <el-form-item label="System"><el-input v-model="selected.data.config.systemPrompt" type="textarea" :rows="3" /></el-form-item>
              <el-form-item label="模型"><el-input v-model="selected.data.config.model" placeholder="默认本地 provider" /></el-form-item>
            </el-form>
          </template>

          <template v-else-if="selected.data.type === 'fork'">
            <div class="muted" style="margin-bottom: 8px">条件成立走 true 分支，否则走 false 分支。</div>
            <RuleExpressionBuilder v-model="selected.data.config.condition" :object-types="objectTypes" />
          </template>

          <template v-else>
            <div class="muted">Join 节点：等待分支汇合。</div>
          </template>
        </template>
      </aside>
    </div>

    <el-dialog v-model="runsVisible" title="运行历史" width="860px">
      <el-table :data="runs" size="small" border max-height="420">
        <el-table-column prop="id" label="Run" width="150" />
        <el-table-column prop="status" label="状态" width="100" />
        <el-table-column label="时间" width="170"><template #default="{ row }">{{ row.startedAt ? new Date(row.startedAt).toLocaleString('zh-CN', { hour12: false }) : '—' }}</template></el-table-column>
        <el-table-column label="节点" min-width="230">
          <template #default="{ row }">{{ (row.nodeRuns ?? []).map((n: any) => `${n.nodeId}:${n.status}`).join(' → ') }}</template>
        </el-table-column>
        <el-table-column label="操作" width="150">
          <template #default="{ row }">
            <el-button size="small" @click="openRunDetail(row)">详情</el-button>
            <el-button size="small" type="primary" @click="rerun(row)">重跑</el-button>
          </template>
        </el-table-column>
      </el-table>
      <template #footer><el-button @click="runsVisible = false">关闭</el-button></template>
    </el-dialog>

    <el-dialog v-model="versionsVisible" title="版本历史" width="680px">
      <el-table :data="versions" size="small" border max-height="400">
        <el-table-column prop="version" label="版本" width="80" />
        <el-table-column prop="displayName" label="名称" min-width="180" />
        <el-table-column label="发布时间" width="180">
          <template #default="{ row }">{{ row.createdAt ? new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false }) : '—' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="180">
          <template #default="{ row }">
            <el-button size="small" @click="compareCurrent(row)">对比当前</el-button>
            <el-button size="small" @click="rollback(row)">回滚</el-button>
          </template>
        </el-table-column>
      </el-table>
      <template #footer><el-button @click="versionsVisible = false">关闭</el-button></template>
    </el-dialog>

    <el-dialog v-model="diffVisible" :title="`版本对比：${diffTitle}`" width="620px">
      <div v-if="!diffRows.length" class="muted">当前草稿与该版本没有差异。</div>
      <el-table v-else :data="diffRows" size="small" border max-height="360">
        <el-table-column prop="kind" label="类型" width="90" />
        <el-table-column prop="id" label="节点/连线" min-width="180" />
        <el-table-column prop="change" label="变化" width="120" />
      </el-table>
      <template #footer><el-button @click="diffVisible = false">关闭</el-button></template>
    </el-dialog>

    <el-dialog v-model="runDetailVisible" title="运行详情" width="760px">
      <template v-if="runDetail">
        <div class="run-meta">
          <span class="mono">{{ runDetail.id }}</span>
          <el-tag size="small" :type="runDetail.status === 'succeeded' ? 'success' : 'danger'">{{ runDetail.status }}</el-tag>
          <span class="muted">{{ runDetail.durationMs }}ms</span>
        </div>
        <el-table :data="runDetail.nodeRuns ?? []" size="small" border max-height="220">
          <el-table-column prop="nodeId" label="节点" width="110" />
          <el-table-column prop="type" label="类型" width="90" />
          <el-table-column label="状态" width="100">
            <template #default="{ row }"><el-tag size="small" :type="row.status === 'succeeded' ? 'success' : row.status === 'failed' ? 'danger' : 'info'">{{ row.status }}</el-tag></template>
          </el-table-column>
          <el-table-column prop="durationMs" label="耗时(ms)" width="90" />
          <el-table-column prop="error" label="错误" min-width="180" show-overflow-tooltip />
        </el-table>
        <div class="run-output">
          <div class="config-title">节点输出</div>
          <pre v-for="nr in runDetail.nodeRuns" :key="nr.nodeId" class="output-block">{{ nr.nodeId }}:
{{ pretty(nr.output) }}</pre>
        </div>
      </template>
      <template #footer><el-button @click="runDetailVisible = false">关闭</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.wf-editor { height: 100%; display: flex; flex-direction: column; padding: 16px 20px; box-sizing: border-box; }
.head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
.head h2 { margin: 0 0 4px; }
.meta { font-size: 12px; color: #909399; }
.actions { display: flex; gap: 8px; }
.body { flex: 1; display: flex; gap: 12px; min-height: 0; }
.palette { width: 150px; border: 1px solid #ebeef5; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; background: #fff; }
.palette-title { font-weight: 600; font-size: 13px; margin-bottom: 2px; }
.canvas { flex: 1; border: 1px solid #ebeef5; border-radius: 8px; overflow: hidden; background: #fff; min-width: 0; }
.canvas :deep(.vue-flow) { width: 100%; height: 100%; min-height: 600px; }
.config { width: 300px; border: 1px solid #ebeef5; border-radius: 8px; padding: 12px; background: #fff; overflow-y: auto; }
.config-title { font-weight: 600; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; }
.hint { color: #909399; font-size: 12px; line-height: 1.5; margin-top: 6px; }
.muted { color: #909399; font-size: 12px; }
.run-meta { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.run-output { margin-top: 12px; }
.output-block { background: #f6f8fa; border: 1px solid #e5e7eb; border-radius: 4px; padding: 8px; font-size: 11px; max-height: 160px; overflow: auto; white-space: pre-wrap; }
.canvas :deep(.vue-flow__node.wf-run-ok) { border: 2px solid #67c23a !important; }
.canvas :deep(.vue-flow__node.wf-run-failed) { border: 2px solid #f56c6c !important; }
.canvas :deep(.vue-flow__node.wf-run-skipped) { opacity: .55; }
.mono { font-family: var(--font-mono, monospace); font-size: 12px; }
</style>
