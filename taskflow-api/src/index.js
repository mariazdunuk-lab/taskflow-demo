import { authRoute, currentUser } from './auth.js';
import { HttpError, methodNotAllowed, responses } from './http.js';
import { resourceRoute } from './resources.js';
import { changeStatus } from './status.js';

export default {
  async fetch(request, env) {
    const { originAllowed, json, noContent } = responses(request);
    if (!originAllowed) return json({ error: 'Origin not allowed' }, 403);
    if (request.method === 'OPTIONS') return noContent();

    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, '');
      if (path === '/api/health') {
        if (request.method !== 'GET') return methodNotAllowed(json, 'GET, OPTIONS');
        await env.DB.prepare('SELECT 1 AS ok').first();
        return json({ ok: true, status: 'ok', service: 'taskflow-api', database: 'connected' });
      }
      if (path.startsWith('/api/auth/')) return await authRoute(request, env.DB, path, json);
      if (/^\/api\/(?:projects|tasks)(?:\/|$)/.test(path) || ['/api/statistics', '/api/stats'].includes(path)) {
        const user = await currentUser(request, env.DB);
        const statusRoute = /^\/api\/tasks\/([^/]+)\/status$/.exec(path);
        if (statusRoute) return await changeStatus(request, env.DB, statusRoute[1], user.id, json);
        return await resourceRoute(request, env.DB, url, path, user.id, json);
      }
      return json({ error: 'Not found' }, 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status, error.headers);
      console.error('Request failed', error?.name ?? 'Error');
      return json({ error: 'Internal server error' }, 500);
    }
  },
};
