// Окремий HTTP-клієнт. Модуль не читає і не змінює Pinia та IndexedDB.
const API_BASE_URL = (import.meta.env?.VITE_TASKFLOW_API_URL || 'http://localhost:8787').replace(/\/+$/, '');
const DEFAULT_TIMEOUT_MS = 10000;

export async function apiRequest(path, { timeoutMs = DEFAULT_TIMEOUT_MS, ...options } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('timeoutMs має бути додатним числом.');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
      signal: controller.signal,
    });
    let data;
    try { data = await response.json(); }
    catch (cause) {
      if (timedOut) throw cause;
      data = null;
    }
    if (!response.ok) {
      const error = new Error(data?.message || data?.error || 'Помилка API');
      error.status = response.status;
      error.details = data;
      throw error;
    }
    if (data === null) {
      const error = new Error('API повернув некоректну JSON-відповідь.');
      error.code = 'INVALID_RESPONSE';
      throw error;
    }
    return data;
  } catch (cause) {
    if (timedOut) {
      const error = new Error(`Час очікування API перевищено (${timeoutMs} мс).`, { cause });
      error.name = 'TimeoutError';
      error.code = 'TIMEOUT';
      throw error;
    }
    if (cause instanceof TypeError) {
      const error = new Error('Не вдалося підключитися до API. Перевірте сервер, адресу та CORS.', { cause });
      error.code = 'NETWORK_ERROR';
      throw error;
    }
    throw cause;
  } finally { clearTimeout(timer); }
}

export function getHealth(options) { return apiRequest('/api/health', options); }
export function getTasks({ status = '', search = '', priority = '', limit, offset } = {}, options) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (search) params.set('q', search);
  if (priority) params.set('priority', priority);
  if (limit !== undefined) params.set('limit', limit);
  if (offset !== undefined) params.set('offset', offset);
  const query = params.toString();
  return apiRequest(`/api/tasks${query ? `?${query}` : ''}`, options);
}
export function getTask(id, options) { return apiRequest(`/api/tasks/${encodeURIComponent(id)}`, options); }
export function validateTask(task, options) {
  return apiRequest('/api/tasks/validate', { ...options, method: 'POST', body: JSON.stringify(task) });
}
export function getStats(options) { return apiRequest('/api/stats', options); }
