const sessionKey = 'taskflow.session';

export const session = {
  get: () => sessionStorage.getItem(sessionKey),
  set: token => sessionStorage.setItem(sessionKey, token),
  clear: () => sessionStorage.removeItem(sessionKey),
};

const messages = {
  'Invalid credentials': 'Перевірте електронну пошту й пароль.',
  'Invalid email or password': 'Вкажіть коректну пошту й пароль довжиною 12–128 символів.',
  'Email already registered': 'Ця електронна пошта вже зареєстрована.',
  'Project is not empty': 'Спочатку перенесіть або видаліть завдання проєкту.',
  'Project not found': 'Проєкт недоступний. Оновіть список.',
  'Not found': 'Запис недоступний. Оновіть список.',
  Unauthorized: 'Сесію завершено. Увійдіть ще раз.',
};

export async function api(path, method = 'GET', data, tokenForSync) {
  const publicAuth = path === '/auth/login' || path === '/auth/register';
  const token = publicAuth ? null : session.get();
  if (tokenForSync !== undefined && tokenForSync !== token) {
    throw new Error('Сесію змінено. Відкрийте дошку повторно.');
  }
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (cause) {
    const message = cause.name === 'TimeoutError'
      ? 'Сервер не відповів за 10 секунд.'
      : 'Не вдалося підключитися до TaskFlow API. Перевірте, чи працює Worker.';
    throw new Error(message, { cause });
  }
  if (response.status === 204) return null;

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token && session.get() === token) {
      session.clear();
      window.dispatchEvent(new Event('taskflow:unauthorized'));
    }
    const retryAfter = response.headers.get('Retry-After');
    const message = response.status === 429 && retryAfter
      ? `Забагато спроб входу. Спробуйте через ${retryAfter} с.`
      : messages[result?.error] ?? result?.error ?? `HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  if (!result || typeof result !== 'object') throw new Error('API повернув некоректну відповідь.');
  return result;
}
