# TaskFlow API. ПЗ 2.14

Worker слухає `127.0.0.1:8787`. `src/index.js` виконує маршрутизацію, `auth.js` обслуговує користувачів і сесії, `resources.js` відповідає за авторизований CRUD. `http.js` формує відповіді й перевіряє тіло запиту. Для запуску виконай `npm.cmd ci`, `npx.cmd wrangler d1 migrations apply DB --local` та `npm.cmd run dev`.

## Контракт

| Метод і шлях | Результат |
| --- | --- |
| `GET /api/health` | 200, стан Worker та D1. |
| `POST /api/auth/register` | 201, `{token,user}`. Повторний email дає 409. |
| `POST /api/auth/login` | 200, `{token,user}`. Неправильні дані дають 401, перевищення ліміту дає 429 і `Retry-After`. |
| `GET /api/auth/me` | 200, `{id,email}` чинної сесії. |
| `POST /api/auth/logout` | 200, `{ok:true}`, поточну сесію відкликано. |
| `GET /api/projects` і `GET /api/tasks` | 200, масив власних записів у `data`. Список завдань повертає також пагінацію. |
| `POST /api/projects` і `POST /api/tasks` | 201, `{data}` та заголовок `Location`. |
| `GET / PUT /api/projects/{id}` або `/api/tasks/{id}` | 200, `{data}` для власного запису. |
| `DELETE /api/projects/{id}` або `/api/tasks/{id}` | 200, `{ok:true}`. Проєкт із завданнями дає 409. |
| `GET /api/statistics` і `GET /api/stats` | 200, агрегати лише за завданнями власника. |
| `POST /api/tasks/validate` | 200 для правильно заповненої форми з чинною сесією. |

Для приватного маршруту потрібен `Authorization: Bearer <token>`. Прострочений чи відкликаний токен дає 401. Власник береться з D1-сесії. Чужий і відсутній запис дають 404. Екран отримує дані в форматі ПЗ 2.13. `projectId` — UUID проєкту чи `null`. У вхідному JSON також приймається `project_id` з методички. Сервер заповнює `owner_id` самостійно.

## Міграція і сесії

`0002_auth.sql` створює `users`, `sessions` та поля `owner_id` у двох наявних таблицях. Початкова схема 2.13 зберігає UUID, опис і часові поля. `0003_login_limits.sql` зберігає до п’яти спроб входу за п’ять хвилин для хешу нормалізованої адреси. Ліміт виконується в транзакції D1. У D1 зберігаються похідний ключ scrypt із сіллю і SHA-256 випадкового 256-бітного токена. Строк дії сесії становить 8 годин.

`npm.cmd test` проганяє міграцію з даних 2.13 і сценарії двох тестових акаунтів на локальному Worker. Вивід сценарію реєстрації показує лише замасковане поле токена. `npm.cmd run build` збирає Worker через dry-run. `verification/d1-check.mjs` та `verification/api-check.mjs` містять перевірки попередніх практичних. Поточний контракт перевіряє `verification/auth-check.mjs`.
