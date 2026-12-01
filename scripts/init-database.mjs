// 一键数据库初始化：建库 → 建表 → 灌初始数据（幂等，可重复执行）
// 设计文档：docs/DB-INIT-DESIGN.md §5
//
// 用法：
//   node scripts/init-database.mjs [--skip-data] [--skip-emergency] [--yes]
//     --skip-data      只建库建表，不灌 bootstrap / 应急数据
//     --skip-emergency 跳过应急响应演示数据
//     --yes            跳过破坏性确认提示（非交互环境必须）
//
// 凭据：默认 127.0.0.1:5432 postgres，可用 PGHOST/PGPORT/PGUSER/PGPASSWORD 覆盖。
// 全程使用 postgres 超管（方案 B）：本脚本用显式参数连接（绕开 URL 编码），
// 子进程注入 META_DATABASE_URL / ENTERPRISE_BIZ_URL 环境变量。
import { readFileSync, existsSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { createInterface } from 'readline';
import { Client } from 'pg';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---------- 参数 ----------
const args = new Set(process.argv.slice(2));
const SKIP_DATA = args.has('--skip-data');
const SKIP_EMERGENCY = args.has('--skip-emergency') || SKIP_DATA;
const ASSUME_YES = args.has('--yes');

// ---------- 连接配置 ----------
const HOST = process.env.PGHOST || '127.0.0.1';
const PORT = Number(process.env.PGPORT || 5432);
const USER = process.env.PGUSER || 'postgres';
const PASSWORD = process.env.PGPASSWORD || 'Njzf1984!(*$!!!';

// 子进程用连接串（密码需百分号编码）
function urlFor(db) {
  return `postgresql://${encodeURIComponent(USER)}:${encodeURIComponent(PASSWORD)}@${HOST}:${PORT}/${db}`;
}

const SQL = (p) => readFileSync(join(ROOT, p), 'utf8');
const p = (s) => console.log(s);
const step = (n, s) => p(`\n=== [${n}] ${s} ===`);

function fail(msg) {
  console.error(`\n[init-database] 失败：${msg}`);
  process.exit(1);
}

// ---------- 交互确认 ----------
async function confirmDestructive() {
  if (ASSUME_YES) return;
  if (!process.stdin.isTTY) {
    fail('非交互环境执行破坏性重建需显式确认：加 --yes');
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((res) =>
    rl.question('将 DROP/重建 ontology 与 enterprise_biz 两库全部数据，继续？(y/N) ', res)
  );
  rl.close();
  if (!/^y(es)?$/i.test(answer.trim())) fail('已取消');
}

// ---------- 子进程 ----------
function runChild(label, cmd, cmdArgs, extraEnv = {}) {
  step('*', label);
  const r = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...extraEnv },
  });
  if (r.status !== 0) fail(`${label} 退出码 ${r.status}`);
}

async function runSql(db, label, sqlPath) {
  const client = new Client({ host: HOST, port: PORT, user: USER, password: PASSWORD, database: db });
  await client.connect();
  try {
    await client.query(sqlPath ? SQL(sqlPath) : label);
    p(`  [ok] ${db} ← ${sqlPath || label}`);
  } finally {
    await client.end();
  }
}

// ---------- 主流程 ----------
async function main() {
  const t0 = Date.now();
  p(`Ontology 数据库初始化
  服务器: ${HOST}:${PORT}  用户: ${USER}
  模式: ${SKIP_DATA ? '仅结构（--skip-data）' : '结构 + 数据'}${SKIP_EMERGENCY && !SKIP_DATA ? '（跳过应急演示数据）' : ''}`);
  await confirmDestructive();

  // 0.5 依赖检查
  step('0.5', '检查依赖（pg / tsx）');
  const missing = ['pg', 'tsx'].filter((m) => !existsSync(join(ROOT, 'node_modules', m)));
  if (missing.length) {
    p(`  缺失 ${missing.join(', ')}，执行 npm install ...`);
    runChild('npm install', 'npm', ['install']);
  } else {
    p('  [ok] 依赖就绪');
  }

  // 0. 建库
  step('0', '创建数据库（不存在才建）');
  const admin = new Client({ host: HOST, port: PORT, user: USER, password: PASSWORD, database: 'postgres' });
  await admin.connect();
  try {
    for (const db of ['ontology', 'enterprise_biz']) {
      const { rows } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [db]);
      if (rows.length === 0) {
        await admin.query(`CREATE DATABASE "${db}"`);
        p(`  [created] ${db}`);
      } else {
        p(`  [exists] ${db}`);
      }
    }
  } finally {
    await admin.end();
  }

  // 1-2. ontology 库建表
  step('1', 'ontology ← ontology-core schema.sql（drop-first 全重建）');
  await runSql('ontology', null, 'packages/ontology-core/sql/schema.sql');

  step('2', 'ontology ← workflow-builder schema.sql（IF NOT EXISTS）');
  await runSql('ontology', null, 'packages/workflow-builder/sql/schema.sql');

  if (!SKIP_DATA) {
    // 3. enterprise_biz 核心 schema + 种子
    step('3', 'enterprise_biz ← schema.sql + seed.sql');
    await runSql('enterprise_biz', null, 'packages/enterprise-biz/sql/schema.sql');
    await runSql('enterprise_biz', null, 'packages/enterprise-biz/sql/seed.sql');

    // 3.5 扩展域 220 表（只能用备份目录版本！主目录 generate-ext.mjs 的 DOMAINS 已清空）
    step('3.5', '扩展域 220 表 ← sql-backup-20261123/generate-ext.mjs（220 × 210 行）');
    runChild('generate-ext（备份版）', 'node', ['packages/enterprise-biz/sql-backup-20261123/generate-ext.mjs'], {
      ENTERPRISE_BIZ_URL: urlFor('enterprise_biz'),
    });

    // 4. bootstrap：S1 数据源 + S2 元数据 + S3 实例下推
    step('4', 'bootstrap：S1/S2 元数据 + S3 实例下推（约 4.63 万对象，需数分钟）');
    runChild('bootstrap', 'npm', ['run', 'bootstrap', '-w', '@ontology/enterprise-biz'], {
      META_DATABASE_URL: urlFor('ontology'),
      ENTERPRISE_BIZ_URL: urlFor('enterprise_biz'),
    });

    // 5. 应急响应演示数据
    if (!SKIP_EMERGENCY) {
      step('5', '应急响应本体 + 演示案件 ER-2026-001');
      runChild('seed:emergency', 'npm', ['run', 'seed:emergency'], {
        META_DATABASE_URL: urlFor('ontology'),
      });
    }
  }

  // 6. 验证清单（docs/DB-INIT-DESIGN.md §7）
  await verify(SKIP_DATA);
  p(`\n全部完成，耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s。启动后端请用 start_server.ps1（需携带 META_DATABASE_URL / ENTERPRISE_BIZ_URL）。`);
}

// ---------- 验证 ----------
async function verify(skipData) {
  step('6', '验证清单');
  const onto = new Client({ host: HOST, port: PORT, user: USER, password: PASSWORD, database: 'ontology' });
  const biz = new Client({ host: HOST, port: PORT, user: USER, password: PASSWORD, database: 'enterprise_biz' });
  await onto.connect();
  await biz.connect();
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok: !!ok, detail });
    p(`  ${ok ? '[PASS]' : '[FAIL]'} ${name} — ${detail}`);
  };
  const count = async (db, sql) => (await db.query(sql)).rows[0].count;

  try {
    // 结构
    const ontoTables = Number(await count(onto, "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"));
    check('ontology 库 public 表数', ontoTables === 26, `${ontoTables}（期望 26）`);
    const bizTables = Number(await count(biz, "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"));
    check('enterprise_biz 库 public 表数', bizTables === 231, `${bizTables}（期望 231）`);
    check('automation 表就绪', (await onto.query("SELECT to_regclass('public.automation')")).rows[0].to_regclass !== null, 'to_regclass 非 NULL');

    if (skipData) {
      p('  [SKIP] 数据检查（--skip-data）');
      return;
    }

    const ot = Number(await count(onto, 'SELECT count(*) FROM object_type'));
    check('object_type 数量', ot >= 227, `${ot}（bootstrap 227，含应急约 244）`);
    const lt = Number(await count(onto, 'SELECT count(*) FROM link_type'));
    check('link_type 数量', lt >= 232, `${lt}（bootstrap 232，含应急约 252）`);
    const emp = Number(await count(onto, "SELECT count(*) FROM object_write WHERE object_type='Employee'"));
    check('Employee 实例', emp === 28, `${emp}（期望 28）`);
    const lv = Number(await count(onto, "SELECT count(*) FROM object_write WHERE object_type='LeaveRecord'"));
    check('LeaveRecord 实例', lv === 14, `${lv}（期望 14）`);
    const ow = Number(await count(onto, 'SELECT count(*) FROM object_write'));
    check('object_write 总数', ow >= 46000, `${ow}（含扩展域 ≈4.62 万）`);
    const hs = Number(await count(biz, 'SELECT count(*) FROM hr_salary'));
    check('扩展域抽样 hr_salary', hs === 210, `${hs}（期望 210）`);
    const rule = await onto.query("SELECT enabled FROM automation WHERE api_name='dimissionRiskRule'");
    check('自动化规则 dimissionRiskRule', rule.rows.length === 1 && rule.rows[0].enabled === true,
      rule.rows.length ? `enabled=${rule.rows[0].enabled}` : '不存在');
    const wf = Number(await count(onto, 'SELECT count(*) FROM workflow'));
    check('workflow 表就绪', true, `workflow 行数 ${wf}（表就绪即可）`);
    const er = Number(await count(onto, "SELECT count(*) FROM object_write WHERE object_type='EmergencyResponse' AND object_rid LIKE '%ER-2026-001%'"));
    check('应急案件 ER-2026-001', er >= 1, `${er} 行`);

    const failed = results.filter((r) => !r.ok);
    p(`\n验证汇总：${results.length - failed.length}/${results.length} 通过${failed.length ? `；失败项：${failed.map((f) => f.name).join('、')}` : ''}`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await onto.end();
    await biz.end();
  }
}

main().catch((e) => fail(e.message));
