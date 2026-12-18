import { validateTaskWithoutSaving } from './validate-task.js';

const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const statuses = ['todo', 'in_progress', 'done'];
const priorities = ['low', 'medium', 'high'];
const fields = {
  projects: ['name', 'description'],
  tasks: ['title', 'description', 'status', 'priority', 'projectId'],
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request) {
  const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new ApiError(415, 'Expected application/json');
  let body;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, 'Invalid JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Expected JSON object');
  }
  return body;
}

function textField(value, field, maxLength, required = false) {
  if (typeof value !== 'string') throw new ApiError(400, `${field}: expected string`);
  const text = value.trim();
  if ((required && !text) || text.length > maxLength) {
    throw new ApiError(400, `${field}: invalid length`);
  }
  return text;
}

async function validate(db, resource, input) {
  const description = textField(input.description ?? '', 'description', 2000);
  if (resource === 'projects') {
    return { name: textField(input.name, 'name', 100, true), description };
  }

  const title = textField(input.title, 'title', 150, true);
  const status = input.status ?? 'todo';
  const priority = input.priority ?? 'medium';
  const projectId = input.projectId ?? null;
  if (!statuses.includes(status)) throw new ApiError(400, 'Invalid status');
  if (!priorities.includes(priority)) throw new ApiError(400, 'Invalid priority');
  if (projectId !== null) {
    if (typeof projectId !== 'string' || projectId.trim() === '') {
      throw new ApiError(400, 'Invalid projectId');
    }
    const project = await db.prepare('SELECT id FROM projects WHERE id = ?').bind(projectId).first();
    if (!project) throw new ApiError(400, 'Project not found');
  }
  return { title, description, status, priority, projectId };
}

function integerParam(params, name, minimum, maximum, fallback) {
  const value = params.get(name);
  if (value === null) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new ApiError(400, `${name}: expected integer in ${minimum}–${maximum}`);
  }
  return number;
}

async function listTasks(db, params) {
  const limit = integerParam(params, 'limit', 1, 100, 50);
  const offset = integerParam(params, 'offset', 0, 1_000_000, 0);
  const status = params.get('status');
  const priority = params.get('priority');
  const query = (params.get('q') ?? '').trim();
  if (status !== null && !statuses.includes(status)) throw new ApiError(400, 'Invalid status');
  if (priority !== null && !priorities.includes(priority)) throw new ApiError(400, 'Invalid priority');
  if (query.length > 150) throw new ApiError(400, 'q: invalid length');

  const predicates = [];
  const values = [];
  if (status !== null) {
    predicates.push('status = ?');
    values.push(status);
  }
  if (priority !== null) {
    predicates.push('priority = ?');
    values.push(priority);
  }
  if (query) {
    // Трактуємо % та _ з форми як звичайні символи пошуку.
    predicates.push("title LIKE ? ESCAPE '\\'");
    values.push(`%${query.replace(/[\\%_]/g, '\\$&')}%`);
  }

  const where = predicates.length ? ` WHERE ${predicates.join(' AND ')}` : '';
  const items = db.prepare(
    `SELECT * FROM tasks${where} ORDER BY createdAt DESC, id DESC LIMIT ? OFFSET ?`,
  ).bind(...values, limit, offset);
  const count = db.prepare(`SELECT COUNT(*) AS total FROM tasks${where}`).bind(...values);
  const [page, total] = await db.batch([items, count]);
  return { data: page.results, total: total.results[0].total, limit, offset };
}

async function statistics(db) {
  const { results } = await db.prepare('SELECT status, COUNT(*) AS count FROM tasks GROUP BY status').all();
  const byStatus = Object.fromEntries(statuses.map(status => [status, 0]));
  let total = 0;
  for (const row of results) {
    byStatus[row.status] = row.count;
    total += row.count;
  }
  return { total, byStatus };
}

async function writeResource(request, db, resource, id) {
  const data = await validate(db, resource, await readJson(request));
  // SQL identifiers come only from the route allowlist and the fixed columns.
  const columns = fields[resource];
  const values = columns.map(column => data[column]);
  const now = new Date().toISOString();

  try {
    if (id === undefined) {
      const insertColumns = ['id', ...columns, 'createdAt', 'updatedAt'];
      const placeholders = insertColumns.map(() => '?').join(', ');
      return await db.prepare(
        `INSERT INTO ${resource} (${insertColumns.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      ).bind(crypto.randomUUID(), ...values, now, now).first();
    }

    const assignments = columns.map(column => `${column} = ?`).join(', ');
    const row = await db.prepare(
      `UPDATE ${resource} SET ${assignments}, updatedAt = ? WHERE id = ? RETURNING *`,
    ).bind(...values, now, id).first();
    if (!row) throw new ApiError(404, 'Not found');
    return row;
  } catch (error) {
    // D1 still enforces the relationship if a project disappears during validation.
    if (resource === 'tasks' && error.message.includes('FOREIGN KEY constraint failed')) {
      throw new ApiError(400, 'Project not found');
    }
    throw error;
  }
}

function methodNotAllowed(json, allowed) {
  return json({ error: 'Method not allowed' }, 405, { Allow: allowed });
}

async function crud(request, db, url, resource, id, json, noContent) {
  const hasId = id !== undefined;
  const method = request.method;

  if (method === 'GET') {
    if (hasId) {
      const row = await db.prepare(`SELECT * FROM ${resource} WHERE id = ?`).bind(id).first();
      if (!row) throw new ApiError(404, 'Not found');
      return json({ data: row });
    }
    if (resource === 'tasks') return json(await listTasks(db, url.searchParams));
    const { results } = await db.prepare('SELECT * FROM projects ORDER BY createdAt DESC, id DESC').all();
    return json({ data: results });
  }

  if (method === 'POST' && !hasId) {
    const row = await writeResource(request, db, resource);
    return json({ data: row }, 201, { Location: `/api/${resource}/${row.id}` });
  }
  if (method === 'PUT' && hasId) {
    return json({ data: await writeResource(request, db, resource, id) });
  }
  if (method === 'DELETE' && hasId) {
    const result = await db.prepare(`DELETE FROM ${resource} WHERE id = ?`).bind(id).run();
    if (result.meta.changes === 0) throw new ApiError(404, 'Not found');
    return noContent();
  }
  return methodNotAllowed(json, hasId ? 'GET, PUT, DELETE, OPTIONS' : 'GET, POST, OPTIONS');
}

export async function handleApi(request, env) {
  const origin = request.headers.get('Origin');
  const headers = { Vary: 'Origin', 'Cache-Control': 'no-store' };
  const originAllowed = origins.has(origin);
  if (originAllowed) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Max-Age'] = '600';
  }
  const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
  const noContent = () => new Response(null, { status: 204, headers });

  try {
    if (origin && !originAllowed) return json({ error: 'Origin not allowed' }, 403);
    if (request.method === 'OPTIONS') return noContent();

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const method = request.method;
    if (path === '/api/tasks/validate') {
      if (method !== 'POST') return methodNotAllowed(json, 'POST, OPTIONS');
      return await validateTaskWithoutSaving(request, json);
    }
    if (path === '/api/health') {
      if (method !== 'GET') return methodNotAllowed(json, 'GET, OPTIONS');
      await env.DB.prepare('SELECT 1 AS ok').first();
      return json({ status: 'ok', service: 'taskflow-api', database: 'connected' });
    }
    if (path === '/api/statistics' || path === '/api/stats') {
      if (method !== 'GET') return methodNotAllowed(json, 'GET, OPTIONS');
      const result = await statistics(env.DB);
      if (path === '/api/stats') {
        const { todo, in_progress, done } = result.byStatus;
        return json({ total: result.total, byStatus: { todo, progress: in_progress, done } });
      }
      return json(result);
    }

    const route = /^\/api\/(projects|tasks)(?:\/([^/]+))?$/.exec(path);
    if (!route) return json({ error: 'Route not found' }, 404);
    return await crud(request, env.DB, url, route[1], route[2], json, noContent);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'Internal server error' }, 500);
  }
}
