import { randomUUID } from 'node:crypto';
import { evaluateRuleCondition } from '@ontology/ontology-core';
import { runLlm } from './llm';
import type { MetadataRepository, FunctionSandbox } from '@ontology/ontology-core';
import type {
  WorkflowDefinition, WorkflowGraph, WorkflowNode, WorkflowNodeRun, WorkflowRun,
  WorkflowTriggerContext,
} from './types';
import { WorkflowRepository } from './repository';

interface RunContext {
  trigger: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
  vars?: Record<string, unknown>;
  last?: unknown;
  outputs: Record<string, unknown>;
}

interface PathResult {
  ctx: RunContext;
  joinId?: string;
}

export class WorkflowEngine {
  constructor(
    private readonly repo: MetadataRepository,
    private readonly workflows: WorkflowRepository,
    private readonly sandbox: FunctionSandbox,
  ) {}

  validate(workflow: WorkflowDefinition): string[] {
    const errors: string[] = [];
    const g = workflow.graph;
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return ['graph 格式错误'];
    const map = new Map(g.nodes.map((n) => [n.id, n]));
    if (map.size !== g.nodes.length) errors.push('节点 id 重复');
    const triggers = g.nodes.filter((n) => n.type === 'trigger');
    if (triggers.length !== 1) errors.push('必须且只能有一个 trigger 节点');
    for (const n of g.nodes) {
      if (!map.has(n.id)) continue;
      if (n.type === 'action' && !n.config?.actionApiName) errors.push(`节点 ${n.id} 缺少 actionApiName`);
      if (n.type === 'function' && !n.config?.function) errors.push(`节点 ${n.id} 缺少 function`);
      if (n.type === 'fork' && !n.config?.condition && !n.config?.conditionFunction) {
        errors.push(`节点 ${n.id} 缺少条件`);
      }
      if (n.type === 'llm' && !n.config?.prompt) errors.push(`节点 ${n.id} 缺少 prompt`);
      if (n.type === 'subgraph') {
        if (!n.config?.workflowApiName) errors.push(`节点 ${n.id} 缺少 workflowApiName`);
        if (n.config?.workflowApiName === workflow.apiName) errors.push(`节点 ${n.id} 不能引用自身`);
      }
      if (n.type === 'loop') {
        if (!['items', 'query'].includes(String(n.config?.source ?? 'items'))) errors.push(`节点 ${n.id} loop.source 非法`);
        if (n.config?.operation === 'action' && !n.config?.actionApiName) errors.push(`节点 ${n.id} loop 缺少 actionApiName`);
        if (n.config?.operation === 'function' && !n.config?.function) errors.push(`节点 ${n.id} loop 缺少 function`);
        if (n.config?.operation === 'subgraph' && !n.config?.workflowApiName) errors.push(`节点 ${n.id} loop 缺少 workflowApiName`);
      }
    }
    for (const e of g.edges) {
      if (!map.has(e.source)) errors.push(`边 ${e.id} 源节点不存在`);
      if (!map.has(e.target)) errors.push(`边 ${e.id} 目标节点不存在`);
    }
    // 环检测
    const adj = new Map<string, string[]>();
    for (const n of g.nodes) adj.set(n.id, []);
    for (const e of g.edges) adj.get(e.source)?.push(e.target);
    const color = new Map<string, number>();
    const dfs = (id: string): boolean => {
      color.set(id, 1);
      for (const nx of adj.get(id) ?? []) {
        if (color.get(nx) === 1) return false;
        if (!color.get(nx) && !dfs(nx)) return false;
      }
      color.set(id, 2);
      return true;
    };
    for (const n of g.nodes) if (!color.get(n.id) && !dfs(n.id)) { errors.push('workflow 存在环'); break; }
    return errors;
  }

  async run(workflow: WorkflowDefinition, input: WorkflowTriggerContext = {}, stack: string[] = []): Promise<WorkflowRun> {
    if (stack.includes(workflow.apiName)) throw new Error(`子流程循环引用: ${[...stack, workflow.apiName].join(' -> ')}`);
    const errors = this.validate(workflow);
    if (errors.length) throw new Error(`workflow 校验失败: ${errors.join('; ')}`);
    const runId = `WR-${randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();
    const run: WorkflowRun = {
      id: runId, workflowApiName: workflow.apiName, workflowVersion: workflow.version,
      status: 'running', triggerContext: input as Record<string, unknown>, nodeRuns: [], startedAt,
    };
    await this.workflows.createRun(run);
    const started = Date.now();
    try {
      const items = await this.resolveItems(input);
      const ctx: RunContext = { trigger: { ...input, items }, items, vars: (input.vars as Record<string, unknown>) ?? {}, outputs: {} };
      const trigger = workflow.graph.nodes.find((n) => n.type === 'trigger')!;
      const result = await this.executePath(workflow.graph, trigger.id, ctx, run.nodeRuns, workflow, stack);
      run.nodeRuns = result.ctx ? run.nodeRuns : run.nodeRuns;
      run.status = 'succeeded';
      run.finishedAt = new Date().toISOString();
      run.durationMs = Date.now() - started;
      await this.workflows.finishRun(runId, run);
      return run;
    } catch (e: any) {
      run.status = 'failed';
      run.error = e?.message ?? String(e);
      run.finishedAt = new Date().toISOString();
      run.durationMs = Date.now() - started;
      await this.workflows.finishRun(runId, run);
      return run;
    }
  }

  private async resolveItems(input: WorkflowTriggerContext): Promise<Array<Record<string, unknown>>> {
    if (Array.isArray(input.items)) return input.items;
    if (!input.objectRid) return [];
    const type = input.objectType ?? String(input.objectRid).split(':')[0];
    const page = await this.repo.listInstances(type, { rids: [input.objectRid], pageSize: 1 });
    const d = page.data[0];
    return d ? [{ rid: d.objectRid, ...(d.properties ?? {}) }] : [];
  }

  private outgoing(graph: WorkflowGraph, id: string) {
    return graph.edges.filter((e) => e.source === id);
  }

  private nodeMap(graph: WorkflowGraph) {
    return new Map(graph.nodes.map((n) => [n.id, n]));
  }

  private async executePath(
    graph: WorkflowGraph, startId: string, ctx: RunContext, runs: WorkflowNodeRun[],
    workflow: WorkflowDefinition, stack: string[],
  ): Promise<PathResult> {
    const map = this.nodeMap(graph);
    let current: string | undefined = startId;
    while (current) {
      const node = map.get(current);
      if (!node) return { ctx };
      if (node.type === 'join') return { ctx, joinId: node.id };
      await this.executeNode(node, ctx, runs, workflow, stack);
      const outs = this.outgoing(graph, current);
      if (node.type === 'fork') {
        const chosen = await this.chooseBranch(node, ctx);
        const edge = outs.find((e) => e.branch === chosen) ?? outs[0];
        if (!edge) return { ctx };
        const branch = await this.executePath(graph, edge.target, ctx, runs, workflow, stack);
        if (branch.joinId) {
          const joinNode = map.get(branch.joinId);
          if (joinNode) await this.executeNode(joinNode, branch.ctx, runs, workflow, stack);
          const after = this.outgoing(graph, branch.joinId)[0];
          current = after?.target;
          continue;
        }
        return branch;
      }
      current = outs[0]?.target;
    }
    return { ctx };
  }

  private lookup(path: string, ctx: RunContext, item?: Record<string, unknown>): unknown {
    const parts = path.split('.').filter(Boolean);
    let cur: any;
    switch (parts.shift()) {
      case 'trigger': cur = ctx.trigger; break;
      case 'items': cur = ctx.items; break;
      case 'last': cur = ctx.last; break;
      case 'outputs': cur = ctx.outputs; break;
      case 'vars': cur = ctx.vars; break;
      case 'item': cur = item; break;
      default: return undefined;
    }
    for (const p of parts) cur = cur?.[p];
    return cur;
  }

  private resolveString(template: string, ctx: RunContext, item?: Record<string, unknown>): unknown {
    const full = template.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
    if (full) return this.lookup(full[1], ctx, item);
    return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, path) => {
      const v = this.lookup(path, ctx, item);
      return v === undefined || v === null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
    });
  }

  private resolveValue(value: unknown, ctx: RunContext, item?: Record<string, unknown>): unknown {
    if (typeof value === 'string') return this.resolveString(value, ctx, item);
    if (Array.isArray(value)) return value.map((v) => this.resolveValue(v, ctx, item));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = this.resolveValue(v, ctx, item);
      return out;
    }
    return value;
  }

  private async chooseBranch(node: WorkflowNode, ctx: RunContext): Promise<'true' | 'false'> {
    const config = node.config as any;
    if (config.condition) {
      const result = await evaluateRuleCondition(
        this.repo,
        config.condition,
        (name, args) => this.sandbox.execute(name, args),
        config.params ?? {},
      );
      return result.matched ? 'true' : 'false';
    }
    if (config.conditionFunction) {
      const out: any = await this.sandbox.execute(config.conditionFunction, {
        workflow: ctx.trigger, items: ctx.items, params: config.params ?? {},
      });
      return out?.matched ?? (Array.isArray(out?.flagged) ? out.flagged.length > 0 : Boolean(out));
    }
    return 'false';
  }

  private async runAction(
    api: string, items: Array<Record<string, unknown>>, params: Record<string, unknown>,
    targetObjectType: string | undefined, ctx: RunContext,
  ): Promise<unknown> {
    const action = await this.repo.getAction(api);
    if (!action) throw new Error(`Action 不存在: ${api}`);
    const ref = action.effect?.kind === 'function' ? (action.effect.ref ?? api) : api;
    return this.sandbox.execute(ref, {
      rule: ctx.trigger?.workflow ?? 'workflow',
      targetObjectType,
      alertObjectType: targetObjectType,
      flagged: items,
      params: params ?? {},
      workflow: ctx.trigger,
    });
  }

  private async executeNode(node: WorkflowNode, ctx: RunContext, runs: WorkflowNodeRun[], workflow: WorkflowDefinition, stack: string[]): Promise<void> {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const record: WorkflowNodeRun = { nodeId: node.id, type: node.type, status: 'succeeded', startedAt, durationMs: 0 };
    try {
      let output: unknown;
      if (node.type === 'trigger') {
        output = { items: ctx.items };
      } else if (node.type === 'action') {
        output = await this.runAction(
          String((node.config as any).actionApiName ?? ''), ctx.items,
          this.resolveValue((node.config as any).params ?? {}, ctx) as Record<string, unknown>,
          (node.config as any).targetObjectType, ctx,
        );
      } else if (node.type === 'function') {
        const fn = String((node.config as any).function ?? '');
        if (!fn) throw new Error('function 节点缺少 function');
        output = await this.sandbox.execute(fn, {
          ...(this.resolveValue((node.config as any).params ?? {}, ctx) as Record<string, unknown>),
          workflow: ctx.trigger, items: ctx.items,
        });
      } else if (node.type === 'subgraph') {
        const api = String((node.config as any).workflowApiName ?? '');
        const child = (await this.workflows.getPublished(api)) ?? (await this.workflows.get(api));
        if (!child) throw new Error(`子流程不存在: ${api}`);
        const childRun = await this.run(child, {
          ...ctx.trigger,
          items: ctx.items,
        } as WorkflowTriggerContext, [...stack, workflow.apiName]);
        if (childRun.status !== 'succeeded') throw new Error(`子流程失败: ${childRun.error ?? childRun.id}`);
        output = { runId: childRun.id, workflow: api, nodeRuns: childRun.nodeRuns };
      } else if (node.type === 'loop') {
        const cfg = node.config as any;
        let items = cfg.source === 'query'
          ? (await this.repo.listInstances(String(cfg.objectType ?? ''), { pageSize: Math.min(Number(cfg.limit) || 100, 1000) }))
            .data.map((d) => ({ rid: d.objectRid, ...(d.properties ?? {}) }))
          : ctx.items;
        if (Number(cfg.limit) > 0) items = items.slice(0, Number(cfg.limit));
        const results: any[] = [];
        for (const item of items) {
          try {
            let r: unknown;
            if (cfg.operation === 'action') {
              r = await this.runAction(
                String(cfg.actionApiName ?? ''), [item],
                this.resolveValue(cfg.params ?? {}, ctx, item) as Record<string, unknown>, cfg.targetObjectType, ctx,
              );
            } else if (cfg.operation === 'subgraph') {
              const child = (await this.workflows.getPublished(String(cfg.workflowApiName))) ?? (await this.workflows.get(String(cfg.workflowApiName)));
              if (!child) throw new Error(`子流程不存在: ${cfg.workflowApiName}`);
              const childRun = await this.run(child, { ...ctx.trigger, items: [item] } as WorkflowTriggerContext, [...stack, workflow.apiName]);
              if (childRun.status !== 'succeeded') throw new Error(`子流程失败: ${childRun.error ?? childRun.id}`);
              r = { runId: childRun.id, workflow: cfg.workflowApiName };
            } else {
              r = await this.sandbox.execute(String(cfg.function ?? ''), {
                ...(this.resolveValue(cfg.params ?? {}, ctx, item) as Record<string, unknown>),
                item, items: [item], workflow: ctx.trigger,
              });
            }
            results.push({ rid: item.rid, status: 'succeeded', output: r });
          } catch (e: any) {
            results.push({ rid: item.rid, status: 'failed', error: e?.message ?? String(e) });
          }
        }
        output = { iterations: items.length, results };
      } else if (node.type === 'llm') {
        const prompt = String(this.resolveValue(String((node.config as any).prompt ?? ''), ctx));
        const text = await runLlm(prompt, String(this.resolveValue((node.config as any).systemPrompt ?? '', ctx)), (node.config as any).model);
        output = { text };
      } else if (node.type === 'join') {
        output = { joined: true };
      } else if (node.type === 'fork') {
        output = { evaluated: true };
      }
      ctx.last = output;
      ctx.outputs[node.id] = output;
      record.output = output;
    } catch (e: any) {
      record.status = 'failed';
      record.error = e?.message ?? String(e);
      record.durationMs = Date.now() - t0;
      runs.push(record);
      throw e;
    }
    record.durationMs = Date.now() - t0;
    runs.push(record);
  }
}
