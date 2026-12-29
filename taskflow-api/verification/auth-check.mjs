import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkBoardStatus } from './board-check.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = join(root, 'node_modules/wrangler/bin/wrangler.js');
const output = process.argv[2] ? resolve(process.argv[2]) : null;
const temporary = await mkdtemp(join(tmpdir(), 'taskflow-auth-test-'));
const state = join(temporary, 'state');
const configPath = join(temporary, 'legacy-config.json');
const base = 'http://127.0.0.1:8790';
const env = { ...process.env, CI: 'true', FORCE_COLOR: '0', WRANGLER_SEND_METRICS: 'false' };
const recorded = { base, tests: [], migration: {}, storage: {} };
const execute = promisify(execFile);
let worker;

function wrangler(...args) {
  return execute(process.execPath, [cli, ...args], { cwd: root, env, timeout: 35_000 });
}

async function sql(command, config = []) {
  const { stdout } = await wrangler('d1', 'execute', 'DB', '--local', '--persist-to', state,
    '--json', '--command', command, ...config);
  return JSON.parse(stdout).flatMap(statement => statement.results);
}

async function migrateFromPreviousSchema() {
  const configText = await readFile(join(root, 'wrangler.jsonc'), 'utf8');
  const { d1_databases } = JSON.parse(configText.replace(/^[ \t]*\/\/.*$/gm, ''));
  const migrations = join(temporary, 'migrations');
  await mkdir(migrations);
  await copyFile(join(root, 'migrations/0001_initial.sql'), join(migrations, '0001_initial.sql'));
  await writeFile(configPath, JSON.stringify({ name: 'taskflow-auth-legacy-test', d1_databases }));

  const legacy = ['--config', configPath];
  await wrangler('d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state, ...legacy);
  recorded.migration.before = {};
  for (const table of ['projects', 'tasks']) {
    recorded.migration.before[table] = (await sql(`PRAGMA table_info(${table});`, legacy)).map(row => row.name);
  }
  await sql(`INSERT INTO projects (id, name, createdAt, updatedAt)
    VALUES ('legacy-project', 'Проєкт ПЗ 2.13', '2026-12-15T09:00:00Z', '2026-12-15T09:00:00Z');`, legacy);
  await sql(`INSERT INTO tasks (id, title, projectId, createdAt, updatedAt)
    VALUES ('legacy-task', 'Завдання ПЗ 2.13', 'legacy-project', '2026-12-15T09:00:00Z', '2026-12-15T09:00:00Z');`, legacy);

  for (const migration of ['0002_auth.sql', '0003_login_limits.sql']) {
    await copyFile(join(root, 'migrations', migration), join(migrations, migration));
  }
  await wrangler('d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state, ...legacy);
  await sql("INSERT INTO users (id, email, password_hash, salt) VALUES ('migration-owner', 'migration@example.test', 'fixture', 'fixture');", legacy);
  await sql(`INSERT INTO tasks (id, title, status, owner_id, createdAt, updatedAt)
    VALUES ('auth-task', 'Запис ПЗ 2.14', 'in_progress', 'migration-owner', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`, legacy);

  await wrangler('d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state);
  recorded.migration.applied = (await sql('SELECT name FROM d1_migrations ORDER BY id;')).map(row => row.name);
  assert.deepEqual(recorded.migration.applied,
    ['0001_initial.sql', '0002_auth.sql', '0003_login_limits.sql', '0004_status_revision.sql']);
  recorded.migration.after = {};
  for (const table of ['users', 'sessions', 'projects', 'tasks', 'login_limits']) {
    recorded.migration.after[table] = (await sql(`PRAGMA table_info(${table});`)).map(row => row.name);
  }
  const [legacyProject] = await sql("SELECT name, owner_id FROM projects WHERE id = 'legacy-project';");
  const [legacyTask] = await sql("SELECT title, projectId, owner_id FROM tasks WHERE id = 'legacy-task';");
  assert.equal(legacyProject.owner_id, null);
  assert.equal(legacyTask.owner_id, null);
  assert.equal(legacyTask.projectId, 'legacy-project');
  const [authTask] = await sql("SELECT status, status_version, owner_id FROM tasks WHERE id = 'auth-task';");
  assert.deepEqual(authTask, { status: 'in_progress', status_version: 0, owner_id: 'migration-owner' });
  recorded.migration.legacy = { project: legacyProject, task: legacyTask, authTask };
}

async function startWorker() {
  worker = spawn(process.execPath, [
    cli, 'dev', '--local', '--port', '8790', '--inspector-port', '0', '--persist-to', state,
  ], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  worker.stdout.on('data', data => { log += data; });
  worker.stderr.on('data', data => { log += data; });
  for (let attempt = 0; attempt < 150; attempt++) {
    if (worker.exitCode !== null || worker.signalCode !== null) break;
    if (log.includes(`Ready on ${base}`)) {
      const response = await fetch(base + '/api/health', { signal: AbortSignal.timeout(1500) }).catch(() => null);
      if (response?.ok) return;
    }
    await delay(200);
  }
  throw new Error(`Локальний Worker не запустився:\n${log}`);
}

async function stopWorker() {
  if (!worker || worker.exitCode !== null || worker.signalCode !== null) return;
  const exited = once(worker, 'exit');
  worker.kill();
  await exited;
}

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [
    key, ['token', 'token_hash', 'password', 'password_hash', 'salt'].includes(key) ? '[приховано]' : redact(field),
  ]));
}

async function check(id, method, path, expected, { token, data, headers, verify } = {}) {
  const item = { id, method, path, expected };
  try {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(8000),
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) : null;
    item.status = response.status;
    item.cacheControl = response.headers.get('cache-control');
    item.body = redact(body);
    assert.equal(item.status, expected, `${id} ${method} ${path}`);
    assert.equal(item.cacheControl, 'no-store');
    verify?.(body, response.headers);
    item.passed = true;
    console.log(`PASS ${id} ${method} ${path} → ${item.status}`);
    return body;
  } catch (error) {
    item.passed = false;
    throw error;
  } finally {
    recorded.tests.push(item);
  }
}

const a = { email: 'test-a@example.test', password: `TF-A-${randomBytes(16).toString('hex')}` };
const b = { email: 'test-b@example.test', password: a.password };
const incorrect = { email: a.email, password: 'Incorrect-fixture-only' };
const checkSession = value => {
  assert.ok(/^[a-f0-9]{64}$/.test(value.token));
  assert.ok(!Object.hasOwn(value.user, 'password_hash'));
};

try {
  await migrateFromPreviousSchema();
  await startWorker();
  const aRegistration = await check('01', 'POST', '/auth/register', 201, { data: a, verify: checkSession });
  await check('02', 'POST', '/auth/register', 409, { data: { ...a, email: ' TEST-A@EXAMPLE.TEST ' } });
  await check('03', 'POST', '/auth/login', 401, { data: incorrect,
    verify: value => assert.equal(value.error, 'Invalid credentials') });
  const aLogin = await check('04', 'POST', '/auth/login', 200, { data: a, verify: checkSession });
  const tokenA = aLogin.token;
  const accountA = aLogin.user.id;
  await check('05', 'GET', '/tasks', 401);
  await check('06', 'GET', '/auth/me', 200, { token: tokenA, verify: value => assert.equal(value.email, a.email) });

  const bRegistration = await check('A01', 'POST', '/auth/register', 201, { data: b, verify: checkSession });
  const tokenB = bRegistration.token;
  const accountB = bRegistration.user.id;
  const projectA = (await check('07a', 'POST', '/projects', 201, {
    token: tokenA, data: { name: 'Проєкт акаунта А', description: 'Опис із ПЗ 2.13', owner_id: accountB },
    verify: value => assert.equal(value.data.owner_id, accountA),
  })).data;
  await checkBoardStatus(check, tokenA, tokenB, projectA.id);
  const taskData = { title: 'Завдання акаунта А', description: 'Перевірка приватного списку',
    status: 'todo', priority: 'medium', project_id: projectA.id };
  const taskA = (await check('07b', 'POST', '/tasks', 201, {
    token: tokenA, data: { ...taskData, owner_id: accountB },
    verify: value => {
      assert.equal(value.data.owner_id, accountA);
      assert.equal(value.data.projectId, projectA.id);
    },
  })).data;
  const taskPath = `/tasks/${taskA.id}`;
  const projectPath = `/projects/${projectA.id}`;

  await check('08', 'GET', '/tasks', 200, { token: tokenB,
    verify: value => assert.deepEqual(value.data, []) });
  await check('09', 'GET', taskPath, 404, { token: tokenB });
  await check('10', 'PUT', taskPath, 404, { token: tokenB, data: { ...taskData, project_id: null } });
  await check('11', 'DELETE', taskPath, 404, { token: tokenB });
  await check('12', 'POST', '/tasks', 404, { token: tokenB, data: taskData,
    verify: value => assert.equal(value.error, 'Project not found') });
  await check('13', 'PUT', taskPath, 200, {
    token: tokenA, data: { ...taskData, priority: 'high', status: 'done', owner_id: accountB },
    verify: value => {
      assert.equal(value.data.status, 'done');
      assert.equal(value.data.priority, 'high');
      assert.equal(value.data.owner_id, accountA);
    },
  });
  await check('14', 'DELETE', projectPath, 409, { token: tokenA,
    verify: value => assert.equal(value.error, 'Project is not empty') });

  await check('A02', 'GET', '/projects', 200, { token: tokenB, verify: value => assert.deepEqual(value.data, []) });
  await check('A03', 'GET', projectPath, 404, { token: tokenB });
  await check('A04', 'PUT', projectPath, 404, { token: tokenB, data: { name: 'Зміна' } });
  await check('A05', 'DELETE', projectPath, 404, { token: tokenB });
  await check('A06', 'GET', '/tasks?status=done&limit=1', 200, { token: tokenA,
    verify: value => assert.deepEqual([value.total, value.data[0].id], [1, taskA.id]) });
  await check('A07', 'GET', '/statistics', 200, { token: tokenB, verify: value => assert.equal(value.total, 0) });
  await check('A08', 'GET', '/stats', 401);
  await check('A09', 'POST', '/tasks/validate', 401, { data: { title: 'Форма ПЗ 2.12' } });
  await check('A10', 'GET', '/tasks/legacy-task', 404, { token: tokenA });

  const people = await sql("SELECT email, password_hash, salt FROM users WHERE id <> 'migration-owner' ORDER BY email;");
  assert.equal(people.length, 2);
  assert.notEqual(people[0].salt, people[1].salt);
  assert.notEqual(people[0].password_hash, people[1].password_hash);
  for (const row of people) {
    assert.ok(/^[a-f0-9]{32}$/.test(row.salt));
    const derived = scryptSync(a.password, Buffer.from(row.salt, 'hex'), 32,
      { N: 16_384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 }).toString('hex');
    assert.ok(derived === row.password_hash);
  }
  const sessions = await sql('SELECT token_hash, expires_at FROM sessions;');
  const tokens = [aRegistration.token, tokenA, tokenB];
  const hashes = new Set(tokens.map(value => createHash('sha256').update(value).digest('hex')));
  assert.equal(sessions.length, 3);
  for (const row of sessions) {
    assert.ok(hashes.has(row.token_hash));
    assert.ok(!tokens.includes(row.token_hash));
    assert.ok(row.expires_at > Math.floor(Date.now() / 1000));
  }
  recorded.storage = { scryptVerified: true, distinctSalts: true, hashOnly: true, liveSessions: sessions.length };

  await check('A11', 'DELETE', taskPath, 200, { token: tokenA, verify: value => assert.equal(value.ok, true) });
  await check('A12', 'DELETE', projectPath, 200, { token: tokenA, verify: value => assert.equal(value.ok, true) });
  await check('15', 'POST', '/auth/logout', 200, { token: tokenA, verify: value => assert.equal(value.ok, true) });
  await check('16', 'GET', '/auth/me', 401, { token: tokenA });
  await check('17', 'GET', '/tasks', 401, { token: randomBytes(32).toString('hex') });
  await check('A13', 'GET', '/auth/me', 200, { token: aRegistration.token,
    verify: value => assert.equal(value.email, a.email) });

  await sql("UPDATE sessions SET expires_at = 1 WHERE user_id IN (SELECT id FROM users WHERE email = 'test-b@example.test');");
  await check('A14', 'GET', '/auth/me', 401, { token: tokenB });

  const rate = { email: 'test-window@example.test', password: `TF-Rate-${randomBytes(16).toString('hex')}` };
  await check('A15', 'POST', '/auth/register', 201, { data: rate, verify: checkSession });
  for (let attempt = 1; attempt <= 5; attempt++) {
    await check(`L${attempt}`, 'POST', '/auth/login', 401,
      { data: { email: rate.email, password: incorrect.password } });
  }
  await check('L6', 'POST', '/auth/login', 429, { data: rate, verify: (body, headers) => {
    assert.equal(body.error, 'Too many login attempts');
    const seconds = Number(headers.get('Retry-After'));
    assert.ok(seconds > 0 && seconds <= 300);
    recorded.retryAfter = seconds;
  } });
  await sql('UPDATE login_limits SET reset_at = 0;');
  await check('L7', 'POST', '/auth/login', 200, { data: rate, verify: checkSession });
  console.log(`Успішно: ${recorded.tests.length} HTTP-перевірок. Схеми 2.13 і 2.14 мігровано, секрети приховано.`);
} finally {
  await stopWorker();
  if (output) await writeFile(output, JSON.stringify(recorded, null, 2) + '\n');
  await rm(temporary, { recursive: true, force: true });
}
