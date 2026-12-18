# TaskFlow API з Cloudflare D1

`src/index.js` передає запит в `handleApi()`. Worker працює локально на `127.0.0.1:8787`. Прив’язка `env.DB` веде до D1 `taskflow-db`. Міграція створює `projects` і `tasks` з індексами для `projectId` і `status`.

## Команди

```powershell
npm.cmd ci
npx.cmd wrangler d1 migrations apply taskflow-db --local
npx.cmd wrangler d1 migrations list taskflow-db --local
npm.cmd run dev
```

`npm.cmd test` запускає тестовий Worker на порту 8790 з окремим тимчасовим станом D1. Щоб записати фактичні тіла, статуси і заголовки у файл, виконай `npm.cmd test -- d1-results.json`. `npm.cmd run build` створює локальну збірку Worker через `--dry-run`. Каталог `.wrangler/state` містить стан D1 між перезапусками.

## Контракт

| Метод і шлях | Відповідь |
| --- | --- |
| `GET /api/health` | `200`, `{"status":"ok","service":"taskflow-api","database":"connected"}`. |
| `GET /api/projects`, `GET /api/tasks` | `200`, `{"data":[...]}`. Список завдань також повертає `total`, `limit` і `offset`. |
| `GET /api/projects/{id}`, `GET /api/tasks/{id}` | `200`, `{"data":{...}}`. |
| `POST /api/projects`, `POST /api/tasks` | `201`, запис з UUID і заголовок `Location`. |
| `PUT /api/projects/{id}`, `PUT /api/tasks/{id}` | `200`, заміна редагованих полів. `createdAt` зберігається, `updatedAt` оновлюється. |
| `DELETE /api/projects/{id}`, `DELETE /api/tasks/{id}` | `204`, порожнє тіло. Після видалення проєкту `projectId` його завдань стає `null`. |
| `GET /api/statistics` | `200`, лічильники `todo`, `in_progress` і `done` та загальна кількість. |
| `OPTIONS /api/tasks` | `204`, заголовки CORS для дозволеного локального origin. |

Під час `POST` або `PUT` API приймає `Content-Type: application/json`. Обов’язкові поля — `name` для проєкту або `title` для завдання. Межі довжини після очищення пробілів — 100 і 150 відповідно, для опису — 2000. Статуси — `todo`, `in_progress`, `done`. Пріоритети — `low`, `medium`, `high`. Якщо опис, статус, пріоритет і проєкт не задані, підставляються `""`, `todo`, `medium` і `null`. Для повного редагування надішли всі поля форми.

Фільтри завдань — `status`, `q` (фрагмент назви), `priority`. Пагінація приймає `limit` від 1 до 100 (стандартно 50), `offset` від 0 до 1 000 000 (стандартно 0). Символи `%` й `_` у пошуку порівнюються буквально. `total` є кількістю збігів до пагінації. Для SQL-значень використано `prepare().bind()`.

`400` означає некоректний JSON, поле або параметр, `404` — відсутній запис чи маршрут, `405` — непідтримуваний метод, `415` — помилковий тип вмісту, `500` — внутрішню помилку. Формат помилки CRUD — `{"error":"..."}`.

Додатковий маршрут ПЗ 2.12 `POST /api/tasks/validate` продовжує перевіряти форму без запису. `GET /api/stats` зберігає назву лічильника `progress` для старого клієнта, підрахунок іде з D1. Попередній `verification/api-check.mjs` перевіряє контракт демонстраційної версії ПЗ 2.12. Для нової версії використовуй `npm.cmd test`.

CORS дозволяє `http://localhost:5173` та `http://127.0.0.1:5173`. Публікація Worker потребує авторизації користувачів.
