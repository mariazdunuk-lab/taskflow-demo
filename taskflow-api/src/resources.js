import { HttpError, methodNotAllowed, readJson, textField } from './http.js';
import { validateTaskWithoutSaving } from './validate-task.js';

export const statuses = ['todo', 'in_progress', 'done'];
const priorities = ['low', 'medium', 'high'];
const fields = {
  projects: ['name', 'description'],
  tasks: ['title', 'description', 'status', 'priority', 'projectId'],
};

async function validate(db, resource, input, owner) {
  const description = textField(input.description ?? '', 'description', 2000);
  if (resource === 'projects') {
    return { name: textField(input.name, 'name', 100, true), description };
  }

  const title = textField(input.title, 'title', 150, true);
  const status = input.status ?? 'todo';
  const priority = input.priority ?? 'medium';
  const projectId = input.projectId === undefined ? input.project_id ?? null : input.projectId;
  if (!statuses.includes(status)) throw new HttpError(400, 'Invalid status');
  if (!priorities.includes(priority)) throw new HttpError(400, 'Invalid priority');
  if (projectId !== null) {
    if (typeof projectId !== 'string' || projectId.trim() === '') {
      throw new HttpError(400, 'Invalid projectId');
    }
    const project = await db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?')
      .bind(projectId, owner).first();
    if (!project) throw new HttpError(404, 'Project not found');
  }
  return { title, description, status, priority, projectId };
}

function integerParam(params, name, minimum, maximum, fallback) {
  const value = params.get(name);
  if (value === null) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new HttpError(400, `${name}: expected integer in ${minimum}–${maximum}`);
  }
  return number;
}

async function listTasks(db, params, owner) {
  const limit = integerParam(params, 'limit', 1, 100, 50);
  const offset = integerParam(params, 'offset', 0, 1_000_000, 0);
  const status = params.get('status');
  const priority = params.get('priority');
  const query = (params.get('q') ?? '').trim();
  if (status !== null && !statuses.includes(status)) throw new HttpError(400, 'Invalid status');
  if (priority !== null && !priorities.includes(priority)) throw new HttpError(400, 'Invalid priority');
  if (query.length > 150) throw new HttpError(400, 'q: invalid length');

  const predicates = ['owner_id = ?'];
  const values = [owner];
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

  const where = ` WHERE ${predicates.join(' AND ')}`;
  const items = db.prepare(
    `SELECT * FROM tasks${where} ORDER BY createdAt DESC, id DESC LIMIT ? OFFSET ?`,
  ).bind(...values, limit, offset);
  const count = db.prepare(`SELECT COUNT(*) AS total FROM tasks${where}`).bind(...values);
  const [page, total] = await db.batch([items, count]);
  return { data: page.results, total: total.results[0].total, limit, offset };
}

async function statistics(db, owner) {
  const { results } = await db.prepare('SELECT status, COUNT(*) AS count FROM tasks WHERE owner_id = ? GROUP BY status')
    .bind(owner).all();
  const byStatus = Object.fromEntries(statuses.map(status => [status, 0]));
  let total = 0;
  for (const row of results) {
    byStatus[row.status] = row.count;
    total += row.count;
  }
  return { total, byStatus };
}

async function writeResource(request, db, resource, id, owner) {
  const data = await validate(db, resource, await readJson(request), owner);
  // SQL identifiers come only from the route allowlist and the fixed columns.
  const columns = fields[resource];
  const values = columns.map(column => data[column]);
  const now = new Date().toISOString();

  try {
    if (id === undefined) {
      const insertColumns = ['id', ...columns, 'createdAt', 'updatedAt', 'owner_id'];
      const placeholders = insertColumns.map(() => '?').join(', ');
      return await db.prepare(
        `INSERT INTO ${resource} (${insertColumns.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      ).bind(crypto.randomUUID(), ...values, now, now, owner).first();
    }

    const assignments = columns.map(column => `${column} = ?`).join(', ');
    const [, current] = await db.batch([
      db.prepare(`UPDATE ${resource} SET ${assignments}, updatedAt = ? WHERE id = ? AND owner_id = ?`)
        .bind(...values, now, id, owner),
      db.prepare(`SELECT * FROM ${resource} WHERE id = ? AND owner_id = ?`).bind(id, owner),
    ]);
    const [row] = current.results;
    if (!row) throw new HttpError(404, 'Not found');
    return row;
  } catch (error) {
    // D1 still enforces the relationship if a project disappears during validation.
    if (resource === 'tasks' && error.message.includes('FOREIGN KEY constraint failed')) {
      throw new HttpError(404, 'Project not found');
    }
    throw error;
  }
}

async function removeResource(db, resource, id, owner) {
  if (resource === 'tasks') {
    const result = await db.prepare('DELETE FROM tasks WHERE id = ? AND owner_id = ?').bind(id, owner).run();
    if (!result.meta.changes) throw new HttpError(404, 'Not found');
    return;
  }
  // The emptiness condition and the delete are evaluated in one D1 transaction.
  const [result, remaining] = await db.batch([
    db.prepare(`
      DELETE FROM projects WHERE id = ? AND owner_id = ?
      AND NOT EXISTS (SELECT 1 FROM tasks WHERE projectId = projects.id)
    `).bind(id, owner),
    db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').bind(id, owner),
  ]);
  if (result.meta.changes) return;
  if (remaining.results.length) throw new HttpError(409, 'Project is not empty');
  throw new HttpError(404, 'Not found');
}

async function crud(request, db, url, resource, id, owner, json) {
  const hasId = id !== undefined;
  const method = request.method;

  if (method === 'GET') {
    if (hasId) {
      const row = await db.prepare(`SELECT * FROM ${resource} WHERE id = ? AND owner_id = ?`)
        .bind(id, owner).first();
      if (!row) throw new HttpError(404, 'Not found');
      return json({ data: row });
    }
    if (resource === 'tasks') return json(await listTasks(db, url.searchParams, owner));
    const { results } = await db.prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY createdAt DESC, id DESC')
      .bind(owner).all();
    return json({ data: results });
  }

  if (method === 'POST' && !hasId) {
    const row = await writeResource(request, db, resource, undefined, owner);
    return json({ data: row }, 201, { Location: `/api/${resource}/${row.id}` });
  }
  if (method === 'PUT' && hasId) {
    return json({ data: await writeResource(request, db, resource, id, owner) });
  }
  if (method === 'DELETE' && hasId) {
    await removeResource(db, resource, id, owner);
    return json({ ok: true });
  }
  return methodNotAllowed(json, hasId ? 'GET, PUT, DELETE, OPTIONS' : 'GET, POST, OPTIONS');
}

export async function resourceRoute(request, db, url, path, owner, json) {
  if (path === '/api/tasks/validate') {
    if (request.method !== 'POST') return methodNotAllowed(json, 'POST, OPTIONS');
    return validateTaskWithoutSaving(request, json);
  }
  if (path === '/api/statistics' || path === '/api/stats') {
    if (request.method !== 'GET') return methodNotAllowed(json, 'GET, OPTIONS');
    const result = await statistics(db, owner);
    if (path === '/api/stats') {
      const { todo, in_progress, done } = result.byStatus;
      return json({ total: result.total, byStatus: { todo, progress: in_progress, done } });
    }
    return json(result);
  }
  const route = /^\/api\/(projects|tasks)(?:\/([^/]+))?$/.exec(path);
  if (!route) throw new HttpError(404, 'Not found');
  return crud(request, db, url, route[1], route[2], owner, json);
}
