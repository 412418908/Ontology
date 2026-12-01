<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { workflow as wfApi } from '@/api';

const router = useRouter();
const rows = ref<any[]>([]);
const loading = ref(false);
const dialog = ref(false);
const form = ref({ apiName: '', displayName: '', description: '' });
const saving = ref(false);

async function load() {
  loading.value = true;
  try { rows.value = await wfApi.list(); }
  catch (e: any) { ElMessage.error(e.message || '加载失败'); }
  finally { loading.value = false; }
}
async function create() {
  if (!form.value.apiName || !form.value.displayName) return ElMessage.warning('apiName/显示名必填');
  saving.value = true;
  try {
    await wfApi.create({
      apiName: form.value.apiName, displayName: form.value.displayName,
      description: form.value.description, status: 'draft',
      graph: { nodes: [{ id: 'trigger', type: 'trigger', position: { x: 60, y: 160 }, config: { kind: 'manual' } }], edges: [] },
    });
    dialog.value = false;
    ElMessage.success('已创建');
    await load();
    router.push(`/s2/workflows/${encodeURIComponent(form.value.apiName)}`);
  } catch (e: any) { ElMessage.error(e.message || '创建失败'); }
  finally { saving.value = false; }
}
async function remove(row: any) {
  await ElMessageBox.confirm(`删除 workflow「${row.displayName}」？`, '确认', { type: 'warning' });
  await wfApi.remove(row.apiName);
  ElMessage.success('已删除');
  await load();
}
function fmt(v?: string) { return v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'; }
onMounted(load);
</script>

<template>
  <div class="wf-list">
    <div class="head">
      <div>
        <h2>Workflow Builder</h2>
        <p class="sub">用图编排 Action / Function / 分支，构建自动化流程</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" @click="dialog = true">新建 Workflow</el-button>
      </div>
    </div>
    <el-table :data="rows" v-loading="loading" border stripe>
      <el-table-column prop="displayName" label="Workflow" min-width="220">
        <template #default="{ row }"><div class="name">{{ row.displayName }}</div><div class="mono small">{{ row.apiName }}</div></template>
      </el-table-column>
      <el-table-column prop="description" label="说明" min-width="240" show-overflow-tooltip />
      <el-table-column label="状态" width="100">
        <template #default="{ row }"><el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small">{{ row.status }}</el-tag></template>
      </el-table-column>
      <el-table-column prop="version" label="版本" width="70" />
      <el-table-column label="更新时间" width="180"><template #default="{ row }">{{ fmt(row.updatedAt) }}</template></el-table-column>
      <el-table-column label="操作" width="220">
        <template #default="{ row }">
          <el-button size="small" type="primary" @click="router.push(`/s2/workflows/${encodeURIComponent(row.apiName)}`)">编辑</el-button>
          <el-button size="small" @click="router.push(`/s2/workflows/${encodeURIComponent(row.apiName)}?tab=runs`)">历史</el-button>
          <el-button size="small" type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialog" title="新建 Workflow" width="480px">
      <el-form label-width="90px">
        <el-form-item label="apiName"><el-input v-model="form.apiName" placeholder="如 emergencyIntake" /></el-form-item>
        <el-form-item label="显示名"><el-input v-model="form.displayName" /></el-form-item>
        <el-form-item label="说明"><el-input v-model="form.description" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="dialog = false">取消</el-button><el-button type="primary" :loading="saving" @click="create">创建</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.wf-list { padding: 24px; }
.head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; }
.head h2 { margin: 0 0 4px; }
.sub { margin: 0; color: #909399; font-size: 13px; }
.name { font-weight: 600; }
.mono { font-family: var(--font-mono, monospace); }
.small { font-size: 12px; color: #909399; }
.actions { display: flex; gap: 8px; }
</style>
