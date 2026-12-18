const apiUrl = (import.meta.env?.VITE_API_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');

async function request(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch(`${apiUrl}/api${path}`, {
      method,
      headers: body === undefined
        ? { Accept: 'application/json' }
        : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (cause) {
    const message = cause.name === 'TimeoutError'
      ? 'Сервер не відповів за 10 секунд.'
      : 'Не вдалося підключитися до TaskFlow API. Перевірте, чи працює Worker.';
    throw new Error(message, { cause });
  }

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error ?? `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  if (!payload || typeof payload !== 'object') throw new Error('API повернув некоректну JSON-відповідь.');
  return payload;
}

function resource(name) {
  const path = `/${name}`;
  const item = id => `${path}/${encodeURIComponent(id)}`;
  return {
    get: async id => (await request(item(id))).data,
    create: async data => (await request(path, 'POST', data)).data,
    update: async (id, data) => (await request(item(id), 'PUT', data)).data,
    remove: id => request(item(id), 'DELETE'),
  };
}

export const projectsApi = {
  ...resource('projects'),
  list: async () => (await request('/projects')).data,
};

export const tasksApi = {
  ...resource('tasks'),
  list({ status, q, limit = 10, offset = 0 } = {}) {
    const params = new URLSearchParams({ limit, offset });
    if (status) params.set('status', status);
    if (q?.trim()) params.set('q', q.trim());
    return request(`/tasks?${params}`);
  },
};
