import { Pool } from 'pg';
import { PostgresMetadataRepository } from '@ontology/ontology-core';
import { ensureEmergencyOntology, ensureEmergencyAutomations, seedEmergencyDemo } from '@ontology/emergency-response';

// 凭据缺省链与 init-database.mjs / start.ps1 一致（方案 B）：
// META_DATABASE_URL > DATABASE_URL > PG* 环境变量 > 本地 postgres 超管
const enc = encodeURIComponent;
const pgUrl = `postgresql://${enc(process.env.PGUSER || 'postgres')}:${enc(process.env.PGPASSWORD || 'Njzf1984!(*$!!!')}@${process.env.PGHOST || '127.0.0.1'}:${process.env.PGPORT || '5432'}/ontology`;
const url = process.env.META_DATABASE_URL || process.env.DATABASE_URL || pgUrl;
const pool = new Pool({ connectionString: url });
const repo = new PostgresMetadataRepository(pool);

try {
  await ensureEmergencyOntology(repo);
  await ensureEmergencyAutomations(repo);
  await seedEmergencyDemo(repo);
  console.log('[emergency] 初始化完成');
} finally {
  await pool.end();
}
