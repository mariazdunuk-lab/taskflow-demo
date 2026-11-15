import { reactive } from 'vue';
import { useTasksStore } from '../store/tasks.js';
import { useProjectsStore } from '../store/projects.js';
import { readSnapshot, writeSnapshot } from './database.js';
import { validateSnapshot } from './backup.js';

export const persistenceState = reactive({ status: 'loading', error: '', canRetry: false, lastSavedAt: null });
let taskStore;
let projectStore;
let enabled = false;
let writing = false;
let revision = 0;
let savedRevision = 0;
let lastRequestedSnapshot = '';
let scheduled = false;
let initialization;

export function makeSnapshot() {
  return JSON.parse(JSON.stringify({ tasks: taskStore.tasks, projects: projectStore.projects, nextProjectId: projectStore.nextProjectId }));
}

async function flushChanges() {
  if (!enabled || writing) return;
  writing = true;
  try {
    while (savedRevision < revision) {
      const targetRevision = revision;
      try {
        persistenceState.lastSavedAt = await writeSnapshot(makeSnapshot());
        savedRevision = targetRevision;
      } catch (error) {
        console.error('TaskFlow: збереження не вдалося:', error);
        persistenceState.status = 'error';
        persistenceState.error = 'Зміни залишилися лише в пам’яті. Повторіть збереження або експортуйте JSON.';
        persistenceState.canRetry = true;
        return;
      }
    }
    persistenceState.status = 'saved';
    persistenceState.error = '';
    persistenceState.canRetry = false;
  } finally { writing = false; }
}

function requestSave(force = false) {
  if (!enabled) return;
  const fingerprint = JSON.stringify(makeSnapshot());
  if (!force && fingerprint === lastRequestedSnapshot) return;
  lastRequestedSnapshot = fingerprint;
  revision += 1;
  persistenceState.status = 'saving';
  persistenceState.error = '';
  persistenceState.canRetry = false;
  void flushChanges();
}

function onStoreChanged() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; requestSave(); });
}

export function retrySave() {
  if (enabled && persistenceState.status === 'error') requestSave(true);
}

export function replaceSnapshot(data) {
  if (!enabled) throw new Error('Імпорт недоступний, доки локальні дані не відновлено.');
  const snapshot = validateSnapshot(data);
  projectStore.$patch({ projects: snapshot.projects, nextProjectId: snapshot.nextProjectId });
  taskStore.$patch({ tasks: snapshot.tasks });
  taskStore.resetFilters();
}

export function initializePersistence(pinia) {
  if (initialization) return initialization;
  initialization = (async () => {
    taskStore = useTasksStore(pinia);
    projectStore = useProjectsStore(pinia);
    try {
      const snapshot = await readSnapshot();
      if (snapshot.initialized) {
        const restored = validateSnapshot(snapshot);
        projectStore.$patch({ projects: restored.projects, nextProjectId: restored.nextProjectId });
        taskStore.$patch({ tasks: restored.tasks });
        persistenceState.lastSavedAt = typeof snapshot.lastSavedAt === 'string' && !Number.isNaN(Date.parse(snapshot.lastSavedAt)) ? snapshot.lastSavedAt : null;
      } else {
        persistenceState.lastSavedAt = await writeSnapshot(makeSnapshot());
      }
      lastRequestedSnapshot = JSON.stringify(makeSnapshot());
      enabled = true;
      persistenceState.status = 'saved';
      taskStore.$subscribe(onStoreChanged, { detached: true, flush: 'sync' });
      projectStore.$subscribe(onStoreChanged, { detached: true, flush: 'sync' });
    } catch (error) {
      console.error('TaskFlow: IndexedDB недоступна:', error);
      persistenceState.status = 'error';
      persistenceState.error = 'Не вдалося прочитати локальні дані. Зміни тимчасові; наявну базу не перезаписано. Збережіть JSON і перезавантажте сторінку.';
      persistenceState.canRetry = false;
    }
  })();
  return initialization;
}
