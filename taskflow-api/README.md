# REST API TaskFlow

Локальний сервер ПЗ 2.12 використовує три демонстраційні завдання. Перелік читається з масиву в `src/index.js`. Запит POST перевіряє та нормалізує дані без створення запису.

## Запуск

У папці `taskflow-api` виконай у PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

За замовчуванням API доступний на `http://localhost:8787`. Використовуй URL, який виведе Wrangler. Якщо локальний запуск зупиняється на `uv_interface_addresses`, можна явно задати адресу та порт інспектора:

```powershell
npm.cmd run dev -- --ip 127.0.0.1 --inspector-port 9229
```

У другому терміналі можна виконати `npm.cmd test`, поки Worker працює. Тест надсилає 32 реальні HTTP-запити до `http://127.0.0.1:8787`. Адресу й шлях для збереження результатів можна задати аргументами. Наприклад, `npm.cmd test -- http://127.0.0.1:8787 api-results.json` записує протокол у JSON.

Для перевірки збірки Worker запусти `npm.cmd run build`. Скрипт викликає `wrangler deploy --dry-run` і створює локальний пакет у `dist/`.

## Контракт

| Метод та шлях | Параметри | Успішна відповідь |
| --- | --- | --- |
| `GET /api/health` | — | `200`, `{"status":"ok","service":"taskflow-api"}` |
| `GET /api/tasks` | `status`, `q`, `priority`, `limit`, `offset` | `200`, `{"data":[...],"total":3}` для повного списку |
| `GET /api/tasks/{id}` | Числовий ID у шляху, наприклад `1` | `200`, `{"data":{...}}` |
| `POST /api/tasks/validate` | JSON-об’єкт завдання | `200`, `valid: true`, об’єкт `normalized` і повідомлення |
| `GET /api/stats` | — | `200`, `{"total":3,"byStatus":{"todo":1,"progress":1,"done":1}}` |
| `OPTIONS /api/...` | `Origin`, `Access-Control-Request-Method`, за потреби `Access-Control-Request-Headers` | `204`, заголовки CORS, порожнє тіло |

`status` приймає `todo`, `progress`, `done`. `priority` приймає `low`, `medium`, `high`. Пошук `q` порівнює введення з назвою та описом без урахування регістру. Сервер спочатку застосовує фільтри разом, тоді відкидає `offset` записів і повертає до `limit` записів. Обидва параметри пагінації приймають цілі невід’ємні числа. `offset` за замовчуванням дорівнює 0, а без `limit` повертаються всі записи після зміщення. `limit=0` повертає порожній масив. `total` показує кількість збігів до пагінації.

### Приклад POST

Передай `Content-Type: application/json` і тіло запиту:

```json
{
  "title": "  Підготувати практичну роботу  ",
  "description": "Перевірити маршрути API",
  "status": "todo",
  "priority": "high"
}
```

Після видалення пробілів на краях назва має містити 1–120 символів, опис — не більше 500. Якщо опис відсутній, Worker повертає порожній рядок. Для пропущеного статусу та пріоритету Worker підставляє `todo` і `medium`. Приклад відповіді:

```json
{
  "valid": true,
  "normalized": {
    "title": "Підготувати практичну роботу",
    "description": "Перевірити маршрути API",
    "status": "todo",
    "priority": "high"
  },
  "message": "Дані перевірено без збереження. Інтеграцію D1 буде додано в наступній роботі."
}
```

### Помилки

| Код | Коли повертається | Приклад |
| --- | --- | --- |
| `400` | Некоректний JSON або значення, яке не є JSON-об’єктом | `{"error":"Bad Request","message":"Некоректний JSON."}` |
| `403` | Preflight з іншим Origin | Порожнє тіло без `Access-Control-Allow-Origin` |
| `404` | Відсутній запис або маршрут | `{"error":"Not Found","message":"Завдання не знайдено."}` |
| `405` | Метод не підтримується відомим маршрутом | `DELETE /api/tasks`, заголовок `Allow: GET, OPTIONS` |
| `422` | Значення поля чи параметра порушує правило | `{"error":"Validation Error","fields":{"title":"Назва має містити від 1 до 120 символів."}}` |

Для JSON використано `Content-Type: application/json; charset=utf-8` і `Cache-Control: no-store`. Дозволені origins — `http://localhost:5173` і `http://127.0.0.1:5173`. Worker повертає `Vary: Origin`, а для дозволеного походження додає його адресу в `Access-Control-Allow-Origin`. Preflight дозволяє методи `GET, POST, OPTIONS` і заголовок `Content-Type` на 600 секунд.

### Перевірка в PowerShell

```powershell
$api = 'http://127.0.0.1:8787'
Invoke-RestMethod "$api/api/health"
Invoke-RestMethod "$api/api/tasks?priority=high&limit=1"
Invoke-RestMethod "$api/api/stats"
$body = @{title='Підготувати практичну роботу'; status='todo'; priority='high'} | ConvertTo-Json
Invoke-RestMethod "$api/api/tasks/validate" -Method Post -ContentType 'application/json; charset=utf-8' -Body $body
curl.exe -i -X OPTIONS "$api/api/tasks/validate" -H "Origin: http://localhost:5173" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"
```

Контракт перевірено на локальному Wrangler. У файлі `../evidence/api-results.json` архіву збережено фактичні коди, заголовки й тіла відповідей.
