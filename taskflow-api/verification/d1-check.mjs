import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const logPath = process.argv[2] ? resolve(process.argv[2]) : undefined;
const state = await mkdtemp(join(tmpdir(), 'taskflow-d1-test-'));
const port = '8790';
const base = `http://127.0.0.1:${port}`;
const origin = 'http://127.0.0.1:5173';
const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', FORCE_COLOR: '0' };
const options = { cwd: root, env };
const execute = promisify(execFile);
const log = { base, tests: [], restarts: [], sqlBeforeRestart: null };
let worker;

async function wrangler(args) {
  const { stdout } = await execute(process.execPath, [cli, ...args], { ...options, timeout: 30_000 });
  return stdout;
}

async function startWorker() {
  const child = spawn(process.execPath, [
    cli, 'dev', '--local', '--ip', '127.0.0.1', '--port', port,
    '--inspector-port', '0', '--persist-to', state,
  ], { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  worker = child;
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });

  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Worker завершився до запуску:\n${output}`);
    }
    if (output.includes(`Ready on ${base}`)) {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) }).catch(() => null);
      if (response?.ok) {
        log.restarts.push({ pid: child.pid, ready: base });
        return;
      }
    }
    await delay(200);
  }
  throw new Error(`Worker не запустився вчасно:\n${output}`);
}

async function stopWorker() {
  if (!worker) return;
  if (worker.exitCode === null && worker.signalCode === null) {
    const exited = once(worker, 'exit');
    worker.kill();
    await exited;
  }
  worker = undefined;
}

async function check(id, label, method, path, expectedStatus, verify, { body, raw, headers } = {}) {
  const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const record = { id, label, method, path, expectedStatus, request: sent };
  try {
    const response = await fetch(base + path, {
      method,
      headers: {
        Origin: origin,
        ...(sent === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: sent,
      signal: AbortSignal.timeout(5000),
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    record.status = response.status;
    record.headers = Object.fromEntries(response.headers);
    record.body = data;
    assert.equal(record.status, expectedStatus);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('vary'), /(?:^|,\s*)Origin(?:$|,)/i);
    if (data) assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    verify(data, response.headers);
    record.passed = true;
    console.log(`PASS ${id} ${method} ${path} → ${record.status} | ${label}`);
    return data;
  } catch (error) {
    record.passed = false;
    record.failure = error.message;
    throw error;
  } finally {
    log.tests.push(record);
  }
}

const verifyError = message => data => assert.equal(data.error, message);
const verifyEmpty = data => assert.equal(data, null);
const verifyUuid = id => assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

try {
  log.migration = await wrangler(['d1', 'migrations', 'apply', 'taskflow-db', '--local', '--persist-to', state]);
  await startWorker();

  await check('01', 'Binding DB', 'GET', '/api/health', 200, data => {
    assert.equal(data.status, 'ok');
    assert.equal(data.database, 'connected');
  });
  const firstProject = await check('02', 'Створення проєкту', 'POST', '/api/projects', 201, (data, headers) => {
    verifyUuid(data.data.id);
    assert.equal(data.data.name, 'Навчальний проєкт');
    assert.equal(headers.get('location'), `/api/projects/${data.data.id}`);
    assert.equal(data.data.createdAt, data.data.updatedAt);
    assert.match(data.data.createdAt, /Z$/);
  }, { body: { name: '  Навчальний проєкт  ', description: 'Робота з Cloudflare D1' } });
  const project = firstProject.data;
  const projectPath = `/api/projects/${project.id}`;
  await check('03', 'Читання проєкту', 'GET', projectPath, 200, data => assert.deepEqual(data.data, project));

  const taskData = { title: 'Перевірити CRUD у D1', description: 'Завдання для перевірки', status: 'todo',
    priority: 'high', projectId: project.id };
  const firstTask = await check('04', 'Створення пов’язаного завдання', 'POST', '/api/tasks', 201, (data, headers) => {
    verifyUuid(data.data.id);
    assert.equal(data.data.projectId, project.id);
    assert.equal(headers.get('location'), `/api/tasks/${data.data.id}`);
  }, { body: taskData });
  const taskPath = `/api/tasks/${firstTask.data.id}`;
  const updated = await check('05', 'Повне оновлення завдання', 'PUT', taskPath, 200, data => {
    assert.equal(data.data.status, 'done');
    assert.equal(data.data.priority, 'medium');
    assert.equal(data.data.createdAt, firstTask.data.createdAt);
    assert.ok(data.data.updatedAt >= data.data.createdAt);
  }, { body: { ...taskData, status: 'done', priority: 'medium' } });

  await stopWorker();
  log.sqlBeforeRestart = JSON.parse(await wrangler([
    'd1', 'execute', 'taskflow-db', '--local', '--persist-to', state, '--json',
    '--command', 'SELECT id, title, status, priority, projectId FROM tasks ORDER BY id;',
  ]))[0].results;
  assert.equal(log.sqlBeforeRestart[0].id, updated.data.id);
  assert.equal(log.sqlBeforeRestart[0].status, 'done');
  await startWorker();
  assert.notEqual(log.restarts[0].pid, log.restarts[1].pid);
  await check('06', 'Запис залишився після перезапуску', 'GET', '/api/tasks', 200, data => {
    assert.equal(data.total, 1);
    assert.deepEqual(data.data, [updated.data]);
  });
  await check('07', 'Назва з пробілів', 'POST', '/api/tasks', 400, verifyError('title: invalid length'), {
    body: { title: '  ' },
  });
  await check('08', 'Некоректний статус', 'POST', '/api/tasks', 400, verifyError('Invalid status'), {
    body: { title: 'Перевірити статус', status: 'invalid' },
  });
  await check('09', 'Потрібен наявний проєкт', 'POST', '/api/tasks', 400, verifyError('Project not found'), {
    body: { title: 'Перевірити зв’язок', projectId: 'відсутній-проєкт' },
  });
  await check('10', 'Запису немає', 'GET', '/api/tasks/nonexistent', 404, verifyError('Not found'));

  await check('A01', 'Редагування проєкту', 'PUT', projectPath, 200, data => {
    assert.equal(data.data.name, 'Навчальний проєкт D1');
    assert.equal(data.data.createdAt, project.createdAt);
  }, { body: { name: 'Навчальний проєкт D1', description: project.description } });
  const extra = await check('A02', 'Створення без проєкту', 'POST', '/api/tasks', 201, data => {
    assert.equal(data.data.projectId, null);
    assert.equal(data.data.status, 'todo');
    assert.equal(data.data.priority, 'medium');
  }, { body: { title: 'Прочитати умову' } });
  await check('A03', 'Фільтр за статусом', 'GET', '/api/tasks?status=done', 200, data => {
    assert.equal(data.total, 1);
    assert.deepEqual(data.data.map(item => item.id), [updated.data.id]);
  });
  await check('A04', 'Пошук за фрагментом заголовка', 'GET', '/api/tasks?q=CRUD', 200, data => {
    assert.equal(data.total, 1);
    assert.deepEqual(data.data.map(item => item.id), [updated.data.id]);
  });
  const firstPage = await check('A05', 'Перша сторінка', 'GET', '/api/tasks?limit=1&offset=0', 200, data => {
    assert.equal(data.total, 2);
    assert.equal(data.data.length, 1);
  });
  await check('A06', 'Наступна сторінка', 'GET', '/api/tasks?limit=1&offset=1', 200, data => {
    assert.equal(data.total, 2);
    assert.notEqual(data.data[0].id, firstPage.data[0].id);
  });
  await check('A07', 'Межа пагінації', 'GET', '/api/tasks?limit=101', 400,
    verifyError('limit: expected integer in 1–100'));
  await check('A08', 'Статистика через GROUP BY', 'GET', '/api/statistics', 200, data => {
    assert.deepEqual(data, { total: 2, byStatus: { todo: 1, in_progress: 0, done: 1 } });
  });
  await check('A09', 'Некоректний JSON', 'POST', '/api/tasks', 400, verifyError('Invalid JSON'), {
    raw: '{"title":',
  });
  await check('A10', 'Видалення відсутнього запису', 'DELETE', '/api/tasks/nonexistent', 404, verifyError('Not found'));
  await check('A11', 'Метод маршруту', 'PATCH', taskPath, 405, (data, headers) => {
    verifyError('Method not allowed')(data);
    assert.equal(headers.get('allow'), 'GET, PUT, DELETE, OPTIONS');
  });
  await check('A12', 'Content-Type', 'POST', '/api/tasks', 415, verifyError('Expected application/json'), {
    raw: 'title=Test', headers: { 'Content-Type': 'text/plain' },
  });
  await check('A13', 'Попередня перевірка форми', 'POST', '/api/tasks/validate', 200, data => {
    assert.equal(data.valid, true);
    assert.equal(data.normalized.status, 'progress');
  }, { body: { title: 'Перевірка ПЗ 2.12', status: 'progress' } });
  await check('A14', 'Сумісний маршрут статистики', 'GET', '/api/stats', 200, data => {
    assert.deepEqual(data, { total: 2, byStatus: { todo: 1, progress: 0, done: 1 } });
  });

  await check('11', 'Видалення проєкту', 'DELETE', projectPath, 204, verifyEmpty);
  await check('12', 'Завдання збережено, зв’язок скинуто', 'GET', taskPath, 200, data => {
    assert.equal(data.data.id, updated.data.id);
    assert.equal(data.data.projectId, null);
  });
  await check('13a', 'Видалення завдання', 'DELETE', taskPath, 204, verifyEmpty);
  await check('13b', 'Завдання відсутнє після DELETE', 'GET', taskPath, 404, verifyError('Not found'));
  await check('14', 'CORS preflight', 'OPTIONS', '/api/tasks', 204, (data, headers) => {
    verifyEmpty(data);
    assert.equal(headers.get('access-control-allow-origin'), origin);
    assert.equal(headers.get('access-control-allow-methods'), 'GET, POST, PUT, DELETE, OPTIONS');
    assert.equal(headers.get('access-control-allow-headers'), 'Content-Type');
  }, { headers: { 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' } });
  await check('A15', 'Видалення другого тестового завдання', 'DELETE', `/api/tasks/${extra.data.id}`, 204, verifyEmpty);

  console.log(`Успішно: ${log.tests.length} HTTP-перевірок. Worker перезапущено з тим самим локальним D1.`);
} finally {
  await stopWorker();
  if (logPath) await writeFile(logPath, JSON.stringify(log, null, 2) + '\n');
  await rm(state, { recursive: true, force: true });
}
