import { openDB } from 'idb';

export const DB_NAME = 'taskflow-db';
export const DB_VERSION = 1;
let databasePromise = null;

export function getDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Браузер не підтримує IndexedDB.'));
  if (!databasePromise) {
    databasePromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('tasks')) db.createObjectStore('tasks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata');
      },
      blocking() {
        const current = databasePromise;
        databasePromise = null;
        current?.then(db => db.close()).catch(() => {});
      },
      terminated() { databasePromise = null; },
    }).catch(error => { databasePromise = null; throw error; });
  }
  return databasePromise;
}

export async function readSnapshot() {
  const db = await getDatabase();
  const tx = db.transaction(['tasks', 'projects', 'metadata'], 'readonly');
  const [tasks, projects, initialized, nextProjectId, lastSavedAt] = await Promise.all([
    tx.objectStore('tasks').getAll(),
    tx.objectStore('projects').getAll(),
    tx.objectStore('metadata').get('initialized'),
    tx.objectStore('metadata').get('nextProjectId'),
    tx.objectStore('metadata').get('lastSavedAt'),
    tx.done,
  ]);
  return { tasks, projects, initialized: initialized === true, nextProjectId, lastSavedAt };
}

export async function writeSnapshot(snapshot) {
  const db = await getDatabase();
  const tx = db.transaction(['tasks', 'projects', 'metadata'], 'readwrite');
  const lastSavedAt = new Date().toISOString();
  const metadata = tx.objectStore('metadata');
  try {
    await Promise.all([tx.objectStore('tasks').clear(), tx.objectStore('projects').clear()]);
    await Promise.all([
      ...snapshot.tasks.map(task => tx.objectStore('tasks').put(task)),
      ...snapshot.projects.map(project => tx.objectStore('projects').put(project)),
      metadata.put(true, 'initialized'),
      metadata.put(snapshot.nextProjectId, 'nextProjectId'),
      metadata.put(lastSavedAt, 'lastSavedAt'),
      tx.done,
    ]);
    return lastSavedAt;
  } catch (error) {
    try { tx.abort(); } catch {}
    await tx.done.catch(() => {});
    throw error;
  }
}

export async function readDatabaseInfo() {
  const db = await getDatabase();
  const tx = db.transaction(['tasks', 'projects', 'metadata'], 'readonly');
  const [tasks, projects, initialized, lastSavedAt] = await Promise.all([
    tx.objectStore('tasks').count(), tx.objectStore('projects').count(),
    tx.objectStore('metadata').get('initialized'), tx.objectStore('metadata').get('lastSavedAt'), tx.done,
  ]);
  return { name: db.name, version: db.version, tasks, projects, initialized: initialized === true, lastSavedAt };
}

export async function deleteTaskRecord(id) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Некоректний ID завдання.');
  const db = await getDatabase();
  const tx = db.transaction(['tasks', 'metadata'], 'readwrite');
  const lastSavedAt = new Date().toISOString();
  await Promise.all([
    tx.objectStore('tasks').delete(id), tx.objectStore('metadata').put(lastSavedAt, 'lastSavedAt'), tx.done,
  ]);
  return lastSavedAt;
}
