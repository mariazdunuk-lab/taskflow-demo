import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const baseUrl = (process.argv[2] || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const resultsFile = process.argv[3];
const origin = 'http://localhost:5173';
const preflight = {
  'Access-Control-Request-Method': 'POST',
  'Access-Control-Request-Headers': 'content-type',
};
const results = [];

async function check(id, title, method, path, expectedStatus, inspect, { body, headers = {} } = {}) {
  let record = { id, title, method, path, expectedStatus };
  try {
    const response = await fetch(baseUrl + path, {
      method,
      body,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      signal: AbortSignal.timeout(5000),
    });
    record.status = response.status;
    record.headers = Object.fromEntries(response.headers);
    const text = await response.text();
    record.body = text ? JSON.parse(text) : null;
    assert.equal(response.status, expectedStatus);
    if (record.body !== null) {
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.match(response.headers.get('vary'), /(?:^|[, ]+)Origin(?:$|[, ]+)/i);
    inspect(record.body, response.headers);
    record.passed = true;
    console.log(`PASS ${id} ${method} ${path} → ${response.status} | ${title}`);
  } catch (error) {
    record.passed = false;
    record.failure = error.message;
    console.error(`FAIL ${id} ${method} ${path} | ${error.message}`);
  }
  results.push(record);
  return record.body;
}

function post(id, title, payload, code, inspect) {
  return check(id, title, 'POST', '/api/tasks/validate', code, inspect, {
    body: JSON.stringify(payload), headers: { Origin: origin },
  });
}
function field(name) {
  return result => {
    assert.equal(result.error, 'Validation Error');
    assert.equal(typeof result.fields?.[name], 'string');
  };
}
function allowed(headers, expectedOrigin) {
  assert.equal(headers.get('access-control-allow-origin'), expectedOrigin);
  assert.equal(headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  assert.equal(headers.get('access-control-allow-headers'), 'Content-Type');
  assert.equal(headers.get('access-control-max-age'), '600');
}

await check('01', 'status = ok', 'GET', '/api/health', 200, data => {
  assert.deepEqual(data, { status: 'ok', service: 'taskflow-api' });
});
const original = await check('02', 'total = 3, ID 1, 2, 3', 'GET', '/api/tasks', 200, data => {
  assert.equal(data.total, 3);
  assert.deepEqual(data.data.map(task => task.id), [1, 2, 3]);
});
await check('03', 'одне завдання зі статусом done', 'GET', '/api/tasks?status=done', 200, data => {
  assert.equal(data.total, 1);
  assert.deepEqual(data.data.map(task => task.status), ['done']);
});
await check('04', 'один збіг Kanban', 'GET', '/api/tasks?q=kanban', 200, data => {
  assert.equal(data.total, 1);
  assert.equal(data.data[0].id, 2);
});
await check('05', 'завдання з ID 1', 'GET', '/api/tasks/1', 200, data => assert.equal(data.data.id, 1));
await check('06', 'запис відсутній', 'GET', '/api/tasks/999', 404, data => assert.equal(data.error, 'Not Found'));
await check('07', 'помилка fields.status', 'GET', '/api/tasks?status=invalid', 422, field('status'));
await post('08', 'valid = true, текст нормалізовано', {
  title: '  Підготувати практичну роботу  ',
  description: '  Перевірити маршрути API  ',
  status: 'todo',
  priority: 'high',
}, 200, (data, headers) => {
  assert.equal(data.valid, true);
  assert.deepEqual(data.normalized, {
    title: 'Підготувати практичну роботу', description: 'Перевірити маршрути API', status: 'todo', priority: 'high',
  });
  allowed(headers, origin);
});
await post('09', 'помилка fields.title', { title: '  ' }, 422, (data, headers) => {
  field('title')(data);
  allowed(headers, origin);
});
await check('10', 'некоректний JSON', 'POST', '/api/tasks/validate', 400, data => {
  assert.equal(data.error, 'Bad Request');
  assert.equal(data.message, 'Некоректний JSON.');
}, { body: '{"title":' });
await check('11', 'доступні лише GET та OPTIONS', 'DELETE', '/api/tasks', 405, (data, headers) => {
  assert.equal(data.error, 'Method Not Allowed');
  assert.equal(headers.get('allow'), 'GET, OPTIONS');
});
await check('12', 'preflight дозволено, відповідь порожня', 'OPTIONS', '/api/tasks/validate', 204, (data, headers) => {
  assert.equal(data, null);
  allowed(headers, origin);
}, { headers: { ...preflight, Origin: origin } });

await post('13', '121 символ у назві', { title: 'а'.repeat(121) }, 422, field('title'));
await post('14', '501 символ в описі', { title: 'Тест', description: 'а'.repeat(501) }, 422, field('description'));
await post('15', 'невідомий статус', { title: 'Тест', status: 'paused' }, 422, field('status'));
await post('16', 'невідомий пріоритет', { title: 'Тест', priority: 'urgent' }, 422, field('priority'));
await check('17', 'маршрут відсутній', 'GET', '/api/unknown', 404, data => assert.equal(data.error, 'Not Found'));
await post('18', 'JSON має бути об’єктом', null, 400, data => assert.equal(data.error, 'Bad Request'));
await post('19', '120 і 500 символів прийнято, застосовано стандартні значення', {
  title: 'а'.repeat(120), description: 'б'.repeat(500),
}, 200, data => {
  assert.equal(data.valid, true);
  assert.equal(data.normalized.title.length, 120);
  assert.equal(data.normalized.description.length, 500);
  assert.equal(data.normalized.status, 'todo');
  assert.equal(data.normalized.priority, 'medium');
});
await post('20', 'опис має бути рядком', { title: 'Тест', description: 23 }, 422, field('description'));
await check('21', 'другий дозволений локальний Origin', 'OPTIONS', '/api/tasks/validate', 204, (data, headers) => {
  assert.equal(data, null);
  allowed(headers, 'http://127.0.0.1:5173');
}, { headers: { ...preflight, Origin: 'http://127.0.0.1:5173' } });
await check('22', 'інший порт не дозволено', 'OPTIONS', '/api/tasks/validate', 403, (data, headers) => {
  assert.equal(data, null);
  assert.equal(headers.get('access-control-allow-origin'), null);
}, { headers: { ...preflight, Origin: 'http://localhost:5174' } });
await check('23', 'GET має точний заголовок доступу', 'GET', '/api/tasks/1', 200, (data, headers) => {
  assert.equal(data.data.id, 1);
  allowed(headers, origin);
}, { headers: { Origin: origin } });
await check('24', 'GET з іншим Origin без заголовка доступу', 'GET', '/api/tasks/1', 200, (data, headers) => {
  assert.equal(data.data.id, 1);
  assert.equal(headers.get('access-control-allow-origin'), null);
}, { headers: { Origin: 'http://localhost:5174' } });
await check('25', 'priority = high, ID 2', 'GET', '/api/tasks?priority=high', 200, data => {
  assert.equal(data.total, 1);
  assert.equal(data.data[0].id, 2);
  assert.equal(data.data[0].priority, 'high');
});
await check('26', 'невідомий пріоритет фільтра', 'GET', '/api/tasks?priority=urgent', 422, field('priority'));
await check('27', 'один запис зі зміщенням, total = 3', 'GET', '/api/tasks?limit=1&offset=1', 200, data => {
  assert.equal(data.total, 3);
  assert.deepEqual(data.data.map(task => task.id), [2]);
});
await check('28', 'від’ємний limit і дробовий offset відхилено', 'GET', '/api/tasks?limit=-1&offset=0.5', 422, data => {
  field('limit')(data);
  field('offset')(data);
});
await check('29', 'limit = 0 дає порожню сторінку', 'GET', '/api/tasks?limit=0', 200, data => {
  assert.deepEqual(data, { data: [], total: 3 });
});
await check('30', 'фільтри працюють разом, регістр q не впливає', 'GET', '/api/tasks?status=progress&priority=high&q=KANBAN&limit=1', 200, data => {
  assert.equal(data.total, 1);
  assert.equal(data.data[0].id, 2);
});
await check('31', 'по одному завданню в кожному статусі', 'GET', '/api/stats', 200, data => {
  assert.deepEqual(data, { total: 3, byStatus: { todo: 1, progress: 1, done: 1 } });
});
await check('32', 'масив після POST збігається з початковим', 'GET', '/api/tasks', 200, data => {
  assert.deepEqual(data, original);
});

const passed = results.filter(result => result.passed).length;
console.log(`${passed}/${results.length} HTTP-перевірок пройдено на ${baseUrl}`);
if (resultsFile) {
  await writeFile(resultsFile, JSON.stringify({ testedAt: new Date().toISOString(), baseUrl, passed, results }, null, 2) + '\n');
}
process.exitCode = passed === results.length ? 0 : 1;
