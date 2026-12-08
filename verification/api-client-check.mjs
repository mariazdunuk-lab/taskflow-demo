import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import * as api from '../src/services/taskflowApi.js';

const worker = process.argv[2] || 'http://127.0.0.1:8787';
const fetchHttp = globalThis.fetch;
try {
  globalThis.fetch = (url, options) => fetchHttp(new URL(new URL(url).pathname + new URL(url).search, worker), options);
  assert.equal((await api.getHealth()).service, 'taskflow-api');
  assert.deepEqual((await api.getTasks({ search: 'Kanban', priority: 'high', offset: 0, limit: 1 })).data.map(task => task.id), [2]);
  assert.equal((await api.getTask(1)).data.id, 1);
  assert.deepEqual((await api.getStats()).byStatus, { todo: 1, progress: 1, done: 1 });
  assert.equal((await api.validateTask({ title: '  Тест клієнта  ' })).normalized.title, 'Тест клієнта');
  console.log('PASS Всі п’ять функцій API-клієнта звертаються до Worker через HTTP');

  await assert.rejects(api.getTask(999), error => error.status === 404 && error.details?.error === 'Not Found');
  await assert.rejects(api.validateTask({ title: '' }), error => error.status === 422 && !!error.details?.fields?.title);
  console.log('PASS HTTP-помилки 404 і 422 зберігають status та details');
} finally {
  globalThis.fetch = fetchHttp;
}

const delayServer = createServer((_request, response) => {
  // Заголовки приходять одразу, тіло відповіді — із затримкою.
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.flushHeaders();
  const delayedBody = setTimeout(() => response.end('{"slow":true}'), 2000);
  response.on('close', () => clearTimeout(delayedBody));
});
delayServer.listen(0, '127.0.0.1');
await once(delayServer, 'listening');
const delayUrl = `http://127.0.0.1:${delayServer.address().port}/slow`;
try {
  globalThis.fetch = (_url, options) => fetchHttp(delayUrl, options);
  await assert.rejects(api.getHealth({ timeoutMs: 300 }), error =>
    error.name === 'TimeoutError' && error.code === 'TIMEOUT' && error.message.includes('300 мс'));
  console.log('PASS Через 300 мс клієнт перериває очікування тіла та повертає TIMEOUT');

  delayServer.closeAllConnections();
  const closed = once(delayServer, 'close');
  delayServer.close();
  await closed;
  await assert.rejects(api.getHealth(), error => error.code === 'NETWORK_ERROR' && error.status === undefined);
  console.log('PASS Після зупинки сервера клієнт повертає NETWORK_ERROR без коду HTTP');
} finally {
  globalThis.fetch = fetchHttp;
  if (delayServer.listening) {
    delayServer.closeAllConnections();
    delayServer.close();
  }
}
