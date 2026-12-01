import type { MetadataRepository } from '@ontology/ontology-core';
import { cronMatches, cronMinuteKey } from '@ontology/ontology-core';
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
  private tickTimer: NodeJS.Timeout | null = null;
  private lastScheduleRun = new Map<string, number>();
  private lastCronMinute = new Map<string, string>();

  constructor(
    private readonly repo: MetadataRepository,
    private readonly workflows: WorkflowRepository,
    private readonly engine: WorkflowEngine,
  ) {}

  start(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => void this.tickSchedule(), 10_000);
    void this.tickSchedule();
  }

  private async tickSchedule(): Promise<void> {
    try {
      const list = await this.workflows.list();
      const now = Date.now();
      for (const wf of list) {
        if (wf.status !== 'active') continue;
        const trigger = wf.graph.nodes.find((n) => n.type === 'trigger');
        const cfg = trigger?.config ?? {};
        if (String(cfg.kind) !== 'schedule') continue;
        const published = await this.workflows.getPublished(wf.apiName);
        if (!published) continue;

        if (cfg.mode === 'cron') {
          const expr = String(cfg.cron ?? '');
          const d = new Date(now);
          if (!expr || !cronMatches(expr, d)) continue;
          const key = `${wf.apiName}:${cronMinuteKey(d)}`;
          if (this.lastCronMinute.get(wf.apiName) === key) continue;
          this.lastCronMinute.set(wf.apiName, key);
        } else {
          const interval = Math.max(5, Number(cfg.intervalSeconds ?? 60));
          const last = this.lastScheduleRun.get(wf.apiName) ?? 0;
          if (now - last < interval * 1000) continue;
          this.lastScheduleRun.set(wf.apiName, now);
        }

        void this.engine.run(published, {
          triggerKind: 'schedule', scheduledAt: new Date(now).toISOString(),
        }).catch((e: any) => console.warn(`[workflow] ${wf.apiName} 定时运行失败: ${e?.message ?? e}`));
      }
    } catch (e: any) {
      console.warn('[workflow] 定时调度失败:', e?.message ?? e);
    }
  }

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
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
  }
}
