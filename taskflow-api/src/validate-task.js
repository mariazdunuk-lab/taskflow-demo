// Контракт перевірки форми з ПЗ 2.12.
const statuses = ['todo', 'progress', 'done'];
const priorities = ['low', 'medium', 'high'];

export async function validateTaskWithoutSaving(request, json) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Bad Request', message: 'Некоректний JSON.' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return json({ error: 'Bad Request', message: 'Очікується JSON-об’єкт.' }, 400);
  }

  const errors = {};
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  const status = payload.status ?? 'todo';
  const priority = payload.priority ?? 'medium';
  if (!title || title.length > 120) errors.title = 'Назва має містити від 1 до 120 символів.';
  if (payload.description !== undefined && typeof payload.description !== 'string') {
    errors.description = 'Опис має бути рядком.';
  } else if (description.length > 500) errors.description = 'Опис має містити не більше 500 символів.';
  if (!statuses.includes(status)) errors.status = 'Допустимі статуси: todo, progress, done.';
  if (!priorities.includes(priority)) errors.priority = 'Допустимі пріоритети: low, medium, high.';
  if (Object.keys(errors).length) return json({ error: 'Validation Error', fields: errors }, 422);
  return json({
    valid: true,
    normalized: { title, description, status, priority },
    message: 'Дані перевірено без збереження.',
  });
}
