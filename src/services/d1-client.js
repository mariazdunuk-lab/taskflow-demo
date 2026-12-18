import { api as request } from './secureApi.js';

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
