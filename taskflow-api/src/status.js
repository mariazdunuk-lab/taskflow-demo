import { HttpError, methodNotAllowed, readJson } from './http.js';
import { statuses } from './resources.js';

export async function changeStatus(request, db, id, owner, json) {
  if (request.method !== 'PATCH') return methodNotAllowed(json, 'PATCH, OPTIONS');
  const { status, version } = await readJson(request);
  if (!statuses.includes(status) || !Number.isSafeInteger(version) || version < 0) {
    throw new HttpError(400, 'Invalid status or version');
  }

  const [, current] = await db.batch([
    db.prepare(`
      UPDATE tasks SET status = ?
      WHERE id = ? AND owner_id = ? AND status_version = ? AND status <> ?
    `).bind(status, id, owner, version, status),
    db.prepare('SELECT status FROM tasks WHERE id = ? AND owner_id = ?').bind(id, owner),
  ]);
  const [task] = current.results;
  if (!task) throw new HttpError(404, 'Task not found');
  if (task.status === status) return json({ ok: true });
  throw new HttpError(409, 'Status changed on the server');
}
