import { openDB } from 'idb';

let opening;

function getDatabase() {
  if (!opening) {
    opening = openDB('taskflow-board-v12', 1, {
      upgrade(db) {
        db.createObjectStore('snapshots', { keyPath: 'owner' });
        const outbox = db.createObjectStore('outbox', { keyPath: ['owner', 'taskId'] });
        outbox.createIndex('owner', 'owner');
      },
    }).catch(error => {
      opening = undefined;
      throw error;
    });
  }
  return opening;
}

export async function readBoard(owner) {
  const tx = (await getDatabase()).transaction(['snapshots', 'outbox']);
  const [snapshot, pending] = await Promise.all([
    tx.objectStore('snapshots').get(owner),
    tx.objectStore('outbox').index('owner').getAll(owner),
    tx.done,
  ]);
  return { cards: snapshot?.cards ?? [], pending };
}

export async function enqueue(owner, card, status) {
  const db = await getDatabase();
  try {
    await db.add('outbox', {
      owner,
      taskId: card.id,
      title: card.title,
      version: card.status_version,
      status,
      operationId: crypto.randomUUID(),
    });
    return true;
  } catch (error) {
    if (error.name === 'ConstraintError') return false;
    throw error;
  }
}

export async function settle(owner, cards, decisions) {
  const tx = (await getDatabase()).transaction(['snapshots', 'outbox'], 'readwrite');
  const outbox = tx.objectStore('outbox');
  const writes = decisions.map(async ({ edit, issue, issueStatus }) => {
    const key = [owner, edit.taskId];
    const current = await outbox.get(key);
    if (current?.operationId !== edit.operationId) return;
    if (issue) {
      await outbox.put({ ...current, issue, issueStatus });
    } else {
      await outbox.delete(key);
    }
  });
  await Promise.all([tx.objectStore('snapshots').put({ owner, cards }), ...writes, tx.done]);
}

export async function discard(owner, edit) {
  const tx = (await getDatabase()).transaction('outbox', 'readwrite');
  const key = [owner, edit.taskId];
  const current = await tx.store.get(key);
  if (current?.operationId === edit.operationId && current.issue) await tx.store.delete(key);
  await tx.done;
}
