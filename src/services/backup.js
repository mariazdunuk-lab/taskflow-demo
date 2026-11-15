import { validDate } from '../store/tasks.js';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const requireValue = (condition, message) => { if (!condition) throw new Error(message); };

export function validateSnapshot(data) {
  requireValue(object(data) && Array.isArray(data.tasks) && Array.isArray(data.projects), 'JSON повинен містити масиви tasks і projects.');
  requireValue(data.tasks.length <= 10000 && data.projects.length <= 1000, 'Перевищено ліміт: 10000 завдань або 1000 проєктів.');
  const projectIds = new Set();
  const projectTitles = new Set();
  const projects = data.projects.map((project, index) => {
    const label = `Проєкт ${index + 1}`;
    requireValue(object(project) && typeof project.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(project.id), `${label}: некоректний id.`);
    requireValue(!projectIds.has(project.id), `${label}: повторний id.`);
    requireValue(typeof project.title === 'string' && project.title.trim().length >= 3 && project.title.trim().length <= 40, `${label}: назва повинна мати 3–40 символів.`);
    const title = project.title.trim();
    requireValue(!projectTitles.has(title.toLocaleLowerCase('uk-UA')), `${label}: повторна назва.`);
    projectIds.add(project.id);
    projectTitles.add(title.toLocaleLowerCase('uk-UA'));
    return { id: project.id, title };
  });
  requireValue(projectIds.has('general'), 'Потрібен базовий проєкт з id general.');
  const taskIds = new Set();
  const tasks = data.tasks.map((task, index) => {
    const label = `Завдання ${index + 1}`;
    requireValue(object(task) && Number.isSafeInteger(task.id) && task.id > 0 && task.id < Number.MAX_SAFE_INTEGER, `${label}: id має бути додатним цілим числом.`);
    requireValue(!taskIds.has(task.id), `${label}: повторний id.`);
    requireValue(typeof task.title === 'string' && task.title.trim().length >= 3 && task.title.trim().length <= 80, `${label}: назва повинна мати 3–80 символів.`);
    requireValue(typeof task.description === 'string' && task.description.length <= 500, `${label}: некоректний опис.`);
    requireValue(['todo', 'progress', 'done'].includes(task.status), `${label}: некоректний статус.`);
    requireValue(['low', 'medium', 'high'].includes(task.priority), `${label}: некоректний пріоритет.`);
    requireValue(['study', 'work', 'personal'].includes(task.category), `${label}: некоректна категорія.`);
    requireValue(typeof task.dueDate === 'string' && (task.dueDate === '' || validDate(task.dueDate)), `${label}: некоректна дата.`);
    requireValue(typeof task.projectId === 'string' && projectIds.has(task.projectId), `${label}: projectId не знайдено в projects.`);
    taskIds.add(task.id);
    return { id: task.id, title: task.title.trim(), description: task.description.trim(), status: task.status,
      priority: task.priority, category: task.category, dueDate: task.dueDate, projectId: task.projectId };
  });
  const calculatedNextId = Math.max(0, ...projects.map(project => {
    const match = /^project-(\d+)$/.exec(project.id);
    const value = match ? Number(match[1]) : 0;
    requireValue(Number.isSafeInteger(value) && value < Number.MAX_SAFE_INTEGER - 1, 'Занадто великий номер проєкту.');
    return value;
  })) + 1;
  const nextProjectId = Number.isSafeInteger(data.nextProjectId) && data.nextProjectId >= calculatedNextId
    && data.nextProjectId < Number.MAX_SAFE_INTEGER ? data.nextProjectId : calculatedNextId;
  return { tasks, projects, nextProjectId };
}

export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Файл не є коректним JSON.'); }
  requireValue(object(data) && data.schemaVersion === 1, 'Непідтримувана версія JSON. Очікується schemaVersion: 1.');
  requireValue(typeof data.exportedAt === 'string' && !Number.isNaN(Date.parse(data.exportedAt)), 'Некоректна дата експорту.');
  return validateSnapshot(data);
}

export function createBackup(snapshot) {
  return JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), ...validateSnapshot(snapshot) }, null, 2);
}
