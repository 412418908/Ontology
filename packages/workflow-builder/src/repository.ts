import { Pool } from 'pg';
import type { WorkflowDefinition, WorkflowRun, WorkflowGraph, WorkflowVersion } from './types';

function rowToWorkflow(r: any): WorkflowDefinition {
  return {
    apiName: r.api_name,
    displayName: r.display_name,
    description: r.description ?? undefined,
    status: r.status,
    graph: r.graph ?? { nodes: [], edges: [] },
    version: r.version,
    publishedVersion: r.published_version ?? 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function rowToRun(r: any): WorkflowRun {
  return {
    id: r.id,
    workflowApiName: r.workflow_api_name,
    workflowVersion: r.workflow_version,
    status: r.status,
    triggerContext: r.trigger_context ?? {},
    nodeRuns: r.node_runs ?? [],
    error: r.error ?? undefined,
    startedAt: r.started_at,
    finishedAt: r.finished_at ?? undefined,
    durationMs: r.duration_ms ?? undefined,
  };
}

export class WorkflowRepository {
  constructor(private pool: Pool) {}

  async list(): Promise<WorkflowDefinition[]> {
    const { rows } = await this.pool.query(`SELECT * FROM workflow ORDER BY updated_at DESC`);
    return rows.map(rowToWorkflow);
  }

  async get(apiName: string): Promise<WorkflowDefinition | null> {
    const { rows } = await this.pool.query(`SELECT * FROM workflow WHERE api_name=$1`, [apiName]);
    return rows[0] ? rowToWorkflow(rows[0]) : null;
  }

  async create(def: WorkflowDefinition): Promise<void> {
    await this.pool.query(
      `INSERT INTO workflow (api_name, display_name, description, status, graph, version)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [def.apiName, def.displayName, def.description ?? null, def.status ?? 'draft',
       JSON.stringify(def.graph ?? { nodes: [], edges: [] }), def.version ?? 1],
    );
  }

  async update(apiName: string, patch: Partial<WorkflowDefinition>): Promise<void> {
    const sets: string[] = [];
    const vals: any[] = [];
    let i = 1;
    const map: Record<string, string> = {
      displayName: 'display_name', description: 'description', status: 'status',
      graph: 'graph', version: 'version',
    };
    for (const [k, col] of Object.entries(map)) {
      if ((patch as any)[k] !== undefined) {
        sets.push(`${col}=$${i++}`);
        const v = (patch as any)[k];
        vals.push(k === 'graph' ? JSON.stringify(v as WorkflowGraph) : v);
      }
    }
    if (!sets.length) return;
    sets.push('updated_at=now()');
    vals.push(apiName);
    await this.pool.query(`UPDATE workflow SET ${sets.join(', ')} WHERE api_name=$${i}`, vals);
  }

  async delete(apiName: string): Promise<void> {
    await this.pool.query(`DELETE FROM workflow WHERE api_name=$1`, [apiName]);
  }

  // 已发布版本（运行时用）；未发布返回 null
  async getPublished(apiName: string): Promise<WorkflowDefinition | null> {
    const wf = await this.get(apiName);
    if (!wf || !wf.publishedVersion) return null;
    const { rows } = await this.pool.query(
      `SELECT * FROM workflow_version WHERE workflow_api_name=$1 AND version=$2`,
      [apiName, wf.publishedVersion],
    );
    const v = rows[0];
    if (!v) return null;
    return { ...wf, graph: v.graph, version: v.version };
  }

  async publish(apiName: string): Promise<WorkflowVersion> {
    const wf = await this.get(apiName);
    if (!wf) throw new Error('workflow 不存在');
    const next = (wf.version ?? 1) + 1;
    const id = `${apiName}:v${next}`;
    await this.pool.query(
      `INSERT INTO workflow_version (id, workflow_api_name, version, display_name, graph)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, apiName, next, wf.displayName, JSON.stringify(wf.graph)],
    );
    await this.pool.query(
      `UPDATE workflow SET version=$2, published_version=$2, status='active', updated_at=now() WHERE api_name=$1`,
      [apiName, next],
    );
    return { id, workflowApiName: apiName, version: next, displayName: wf.displayName, graph: wf.graph, createdAt: new Date().toISOString() };
  }

  async listVersions(apiName: string): Promise<WorkflowVersion[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM workflow_version WHERE workflow_api_name=$1 ORDER BY version DESC`, [apiName],
    );
    return rows.map((r: any) => ({
      id: r.id, workflowApiName: r.workflow_api_name, version: r.version,
      displayName: r.display_name ?? undefined, graph: r.graph, createdAt: r.created_at,
    }));
  }

  async rollback(apiName: string, version: number): Promise<void> {
    const { rows } = await this.pool.query(
      `SELECT * FROM workflow_version WHERE workflow_api_name=$1 AND version=$2`, [apiName, version],
    );
    const v = rows[0];
    if (!v) throw new Error('版本不存在');
    await this.pool.query(
      `UPDATE workflow SET graph=$2, version=$3, status='draft', updated_at=now() WHERE api_name=$1`,
      [apiName, JSON.stringify(v.graph), version],
    );
  }

  async createRun(run: WorkflowRun): Promise<void> {
    await this.pool.query(
      `INSERT INTO workflow_run (id, workflow_api_name, workflow_version, status, trigger_context, node_runs, error, started_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [run.id, run.workflowApiName, run.workflowVersion, run.status,
       JSON.stringify(run.triggerContext ?? {}), JSON.stringify(run.nodeRuns ?? []), run.error ?? null, run.startedAt],
    );
  }

  async finishRun(id: string, run: WorkflowRun): Promise<void> {
    await this.pool.query(
      `UPDATE workflow_run SET status=$2, node_runs=$3, error=$4, finished_at=$5, duration_ms=$6 WHERE id=$1`,
      [id, run.status, JSON.stringify(run.nodeRuns ?? []), run.error ?? null, run.finishedAt ?? null, run.durationMs ?? null],
    );
  }

  async getRun(id: string): Promise<WorkflowRun | null> {
    const { rows } = await this.pool.query(`SELECT * FROM workflow_run WHERE id=$1`, [id]);
    return rows[0] ? rowToRun(rows[0]) : null;
  }

  async listRuns(apiName: string, limit = 50): Promise<WorkflowRun[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM workflow_run WHERE workflow_api_name=$1 ORDER BY started_at DESC LIMIT $2`,
      [apiName, Math.min(Math.max(limit, 1), 200)],
    );
    return rows.map(rowToRun);
  }
}
