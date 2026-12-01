import type { MetadataRepository } from '@ontology/ontology-core';
import type { WorkflowRepository } from './repository';
import type { WorkflowEngine } from './engine';
import type { WorkflowDefinition } from './types';

export interface WorkflowObjectEvent {
  objectType: string;
  objectRid: string;
  patch: Record<string, unknown>;
  changeType?: 'created' | 'updated' | 'deleted';
}

// Workflow 的事件触发：与 Automation 类似，但独立配置、独立运行历史。
export class WorkflowRuntime {
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly repo: MetadataRepository,
    private readonly workflows: WorkflowRepository,
    private readonly engine: WorkflowEngine,
  ) {}

  async dispatchObjectWrite(event: WorkflowObjectEvent): Promise<void> {
    const list = await this.workflows.list();
    for (const wf of list) {
      if (wf.status !== 'active') continue;
      const trigger = wf.graph.nodes.find((n) => n.type === 'trigger');
      if (!trigger || String(trigger.config?.kind) !== 'event') continue;
      if (String(trigger.config?.objectType ?? '') !== event.objectType) continue;
      const allowed = Array.isArray(trigger.config?.changeTypes)
        ? (trigger.config.changeTypes as string[])
        : ['created', 'updated'];
      if (event.changeType && !allowed.includes(event.changeType)) continue;

      const debounceMs = Math.max(0, Number(trigger.config?.debounceMs ?? 1000));
      const mode = trigger.config?.batchMode === 'per_type' ? 'type' : 'rid';
      const key = `${wf.apiName}:${mode === 'type' ? event.objectType : event.objectRid}`;
      const prev = this.timers.get(key);
      if (prev) clearTimeout(prev);
      const timer = setTimeout(() => {
        this.timers.delete(key);
        void this.runWorkflow(wf, event);
      }, debounceMs);
      this.timers.set(key, timer);
    }
  }

  private async runWorkflow(wf: WorkflowDefinition, event: WorkflowObjectEvent): Promise<void> {
    try {
      const latest = await this.workflows.getPublished(wf.apiName);
      if (!latest || latest.status !== 'active') return;
      await this.engine.run(latest, {
        objectType: event.objectType,
        objectRid: event.objectRid,
        patch: event.patch,
        changeType: event.changeType,
      });
    } catch (e: any) {
      console.warn(`[workflow] ${wf.apiName} 触发失败: ${e?.message ?? e}`);
    }
  }

  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
