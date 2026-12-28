const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);

export class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export async function readJson(request) {
  const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new HttpError(415, 'Expected application/json');
  let data;
  try {
    data = await request.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Expected JSON object');
  }
  return data;
}

export function textField(value, field, maxLength, required = false) {
  if (typeof value !== 'string') throw new HttpError(400, `${field}: expected string`);
  const text = value.trim();
  if ((required && !text) || text.length > maxLength) {
    throw new HttpError(400, `${field}: invalid length`);
  }
  return text;
}

export function responses(request) {
  const origin = request.headers.get('Origin');
  const url = new URL(request.url);
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  const originAllowed = origin === null || origin === url.origin || (local && origins.has(origin));
  const headers = { Vary: 'Origin', 'Cache-Control': 'no-store' };
  if (origin && originAllowed) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    headers['Access-Control-Max-Age'] = '600';
  }
  const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
  return { originAllowed, json, noContent: () => new Response(null, { status: 204, headers }) };
}

export function methodNotAllowed(json, allowed) {
  return json({ error: 'Method not allowed' }, 405, { Allow: allowed });
}
