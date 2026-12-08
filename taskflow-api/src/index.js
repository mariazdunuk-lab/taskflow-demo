const STATUSES = ['todo', 'progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const ALLOWED_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);

// Демонстраційні дані не пов'язані з Pinia та IndexedDB клієнта.
const DEMO_TASKS = [
  { id: 1, title: 'Підготувати макет інтерфейсу', description: 'Перевірити компоненти Framework7', status: 'done', priority: 'medium' },
  { id: 2, title: 'Реалізувати Kanban-дошку', description: 'Налаштувати колонки за статусами', status: 'progress', priority: 'high' },
  { id: 3, title: 'Перевірити роботу офлайн', description: 'Протестувати дані в IndexedDB', status: 'todo', priority: 'low' },
];

function corsHeaders(origin) {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
  };
  if (ALLOWED_ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function jsonResponse(data, status, cors, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

function methodNotAllowed(cors, allowed) {
  return jsonResponse({ error: 'Method Not Allowed', message: 'Метод не підтримується цим маршрутом.' }, 405, cors, { Allow: allowed });
}

function validateTask(payload) {
  const errors = {};
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  const status = payload.status ?? 'todo';
  const priority = payload.priority ?? 'medium';
  if (!title || title.length > 120) errors.title = 'Назва має містити від 1 до 120 символів.';
  if (payload.description !== undefined && typeof payload.description !== 'string') {
    errors.description = 'Опис має бути рядком.';
  } else if (description.length > 500) errors.description = 'Опис має містити не більше 500 символів.';
  if (!STATUSES.includes(status)) errors.status = 'Допустимі статуси: todo, progress, done.';
  if (!PRIORITIES.includes(priority)) errors.priority = 'Допустимі пріоритети: low, medium, high.';
  return { errors, normalized: { title, description, status, priority } };
}

function pageNumber(params, key, fallback, errors) {
  if (!params.has(key)) return fallback;
  const raw = params.get(key);
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value)) {
    errors[key] = 'Очікується ціле невід’ємне число.';
    return fallback;
  }
  return value;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin);

    if (method === 'OPTIONS') {
      return new Response(null, { status: origin && !ALLOWED_ORIGINS.has(origin) ? 403 : 204, headers: cors });
    }
    if (path === '/api/health') {
      if (method !== 'GET') return methodNotAllowed(cors, 'GET, OPTIONS');
      return jsonResponse({ status: 'ok', service: 'taskflow-api' }, 200, cors);
    }
    if (path === '/api/tasks') {
      if (method !== 'GET') return methodNotAllowed(cors, 'GET, OPTIONS');
      const params = url.searchParams;
      const status = params.get('status');
      const priority = params.get('priority');
      const search = (params.get('q') ?? '').trim().toLowerCase();
      const errors = {};
      if (status && !STATUSES.includes(status)) errors.status = 'Невідомий статус фільтра.';
      if (priority !== null && !PRIORITIES.includes(priority)) errors.priority = 'Невідомий пріоритет фільтра.';
      const limit = pageNumber(params, 'limit', DEMO_TASKS.length, errors);
      const offset = pageNumber(params, 'offset', 0, errors);
      if (Object.keys(errors).length) return jsonResponse({ error: 'Validation Error', fields: errors }, 422, cors);
      const items = DEMO_TASKS.filter(task =>
        (!status || task.status === status) && (!priority || task.priority === priority) &&
        (!search || `${task.title} ${task.description}`.toLowerCase().includes(search)));
      // total — кількість після фільтрації, до застосування сторінки.
      return jsonResponse({ data: items.slice(offset, offset + limit), total: items.length }, 200, cors);
    }
    if (path === '/api/stats') {
      if (method !== 'GET') return methodNotAllowed(cors, 'GET, OPTIONS');
      const byStatus = Object.fromEntries(STATUSES.map(status => [status, DEMO_TASKS.filter(task => task.status === status).length]));
      return jsonResponse({ total: DEMO_TASKS.length, byStatus }, 200, cors);
    }
    const taskRoute = path.match(/^\/api\/tasks\/(\d+)$/);
    if (taskRoute) {
      if (method !== 'GET') return methodNotAllowed(cors, 'GET, OPTIONS');
      const task = DEMO_TASKS.find(item => item.id === Number(taskRoute[1]));
      if (!task) return jsonResponse({ error: 'Not Found', message: 'Завдання не знайдено.' }, 404, cors);
      return jsonResponse({ data: task }, 200, cors);
    }
    if (path === '/api/tasks/validate') {
      if (method !== 'POST') return methodNotAllowed(cors, 'POST, OPTIONS');
      let payload;
      try { payload = await request.json(); }
      catch { return jsonResponse({ error: 'Bad Request', message: 'Некоректний JSON.' }, 400, cors); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return jsonResponse({ error: 'Bad Request', message: 'Очікується JSON-об’єкт.' }, 400, cors);
      }
      const { errors, normalized } = validateTask(payload);
      if (Object.keys(errors).length) return jsonResponse({ error: 'Validation Error', fields: errors }, 422, cors);
      return jsonResponse({ valid: true, normalized, message: 'Дані перевірено без збереження. Інтеграцію D1 буде додано в наступній роботі.' }, 200, cors);
    }
    return jsonResponse({ error: 'Not Found', message: 'Маршрут не знайдено.' }, 404, cors);
  },
};
