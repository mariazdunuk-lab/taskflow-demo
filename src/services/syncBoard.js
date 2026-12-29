import { readBoard, settle } from './boardDb.js';
import { api } from './secureApi.js';

const pageSize = 100;
const issues = { 404: 'missing', 409: 'conflict' };

async function loadCards(token) {
  const cards = new Map();
  for (let offset = 0; ; offset += pageSize) {
    const page = await api(`/tasks?limit=${pageSize}&offset=${offset}`, 'GET', undefined, token);
    for (const { id, title, status, status_version } of page.data) {
      cards.set(id, { id, title, status, status_version });
    }
    if (offset + pageSize >= page.total || page.data.length < pageSize) return [...cards.values()];
  }
}

export async function syncBoard(owner, token) {
  if (!token) throw new Error('Увійдіть у TaskFlow, щоб синхронізувати дошку.');
  if (!navigator.locks) throw new Error('Відкрийте TaskFlow через HTTPS або локальну адресу в Chrome чи Edge.');

  return navigator.locks.request(`taskflow-board-${owner}`, async () => {
    const { pending } = await readBoard(owner);
    const decisions = [];
    for (const edit of pending) {
      if (edit.issue) continue;
      try {
        await api(`/tasks/${encodeURIComponent(edit.taskId)}/status`, 'PATCH', {
          status: edit.status, version: edit.version,
        }, token);
        decisions.push({ edit });
      } catch (error) {
        const issueStatus = error.status;
        const issue = issues[issueStatus];
        if (!issue) throw error;
        decisions.push({ edit, issue, issueStatus });
      }
    }
    // Keep the queue intact if any page of the updated snapshot fails to load.
    await settle(owner, await loadCards(token), decisions);
  });
}
