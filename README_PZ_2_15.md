# TaskFlow. Практична робота 2.15

Завершення та публікація PWA-застосунку TaskFlow. Робота № 12 за методичними вказівками, продовження ПЗ 2.14. Картки, проєкти й акаунти працюють через наявний API і D1. Дошка дозволяє перемістити наявну картку без мережі в уже відкритій вкладці.

## Локальний запуск у Windows

Потрібні Node.js 24 LTS, Git і Chrome або Edge. Розпакуй архів і відкрий його корінь у VS Code.

У терміналі PowerShell послідовно встанови залежності, збери клієнт і запусти Worker.

```powershell
$taskflowClient = if (Test-Path .\package.json) { "." } else { ".\taskflow" }
Push-Location $taskflowClient
npm.cmd ci
npm.cmd run build
Pop-Location
cd taskflow-api
npm.cmd ci
npx.cmd wrangler d1 migrations list DB --local
npx.cmd wrangler d1 migrations apply DB --local
npm.cmd run local
```

У своєму проєкті перед міграцією важливих локальних даних зупини поточний Wrangler і зроби копію `taskflow-api/.wrangler/state`. Після ПЗ 2.14 додається тільки `0004_status_revision.sql`. Для порожньої бази застосовуються всі чотири міграції.

Відкрий [TaskFlow](http://127.0.0.1:8787) і [перевірку API](http://127.0.0.1:8787/api/health). Використовуй адресу `127.0.0.1` протягом усього експерименту, оскільки сховища за `localhost` належать іншому origin.

## Демонстрація дошки

1. Зареєструй навчальний акаунт. У «Завдання і проєкти» створи проєкт «Реліз TaskFlow» і картку «Перевірити мобільну версію» зі статусом «До виконання». Повернися на «Дошку».
2. У Chrome DevTools відкрий Application → Service Workers і дочекайся активного `sw.js`. У Network вибери Offline. У списку «Статус» картки вибери «У роботі». Побачиш «Очікує» і «У черзі: 1». Запис зберігається в Application → IndexedDB → taskflow-board-v12 → outbox.
3. Поверни No throttling. У Network перевір `PATCH 200` і наступний `GET 200`. На дошці залишиться підтверджена картка з версією D1 1 і порожньою чергою.
4. Відкрий дві вкладки в окремих профілях браузера під тим самим навчальним акаунтом. У A офлайн вибери «Виконано». У B онлайн вибери «Нові». Поверни A онлайн. Отримаєш `PATCH 409` і побачиш свій вибір та стан D1. Натисни «Прийняти стан сервера», потім за потреби задай новий статус.
5. Для повторного відкриття сторінки офлайн перезавантаж уже прогріту вкладку. Оболонка відкриється, а «Повторити» відновить перевірку сесії, коли повернеться мережа.

Зістав картку з фактичною D1 у другому терміналі з каталогу `taskflow-api`.

```powershell
npx.cmd wrangler d1 execute DB --local --command "SELECT id, status, status_version FROM tasks ORDER BY createdAt DESC;"
```

Окрема база IndexedDB `taskflow-board-v12` містить `snapshots` за `owner` і `outbox` за `[owner, taskId]`. Поля `operationId`, `status` і `version` фіксують конкретну зміну, її ціль і початкову версію. Синхронізація завершує транзакцію IndexedDB після PATCH і успішного GET. Сесію підтверджує API. Токен зберігається в `sessionStorage` і не потрапляє до знімка дошки.

## Тести й підготовка Worker

Збери клієнт до запуску тестів Worker. У каталозі `taskflow-api` виконай такі команди.

```powershell
npm.cmd test
npm.cmd run build
```

Перша команда створює окрему тимчасову D1, перевіряє перехід з 2.14 і запускає HTTP-тести на 127.0.0.1:8790. Друга виконує `wrangler deploy --dry-run`. У каталозі клієнта `npm.cmd test` перевіряє Pinia й IndexedDB попередніх робіт. Журнали та знімки фактичних локальних перевірок є в `evidence/`.

## Перенесення до репозиторію на GitHub

У корені розпакованого архіву є `TaskFlow_PZ_2_15.bundle` з комітом для твого репозиторію. У VS Code відкрий `taskflow-demo full`. Коли PowerShell запитає шлях, встав повний шлях до розпакованого `.bundle`.

```powershell
git status --short --branch
git fetch origin practical-11-auth
$taskflowBundle = (Read-Host "Повний шлях до TaskFlow_PZ_2_15.bundle").Trim('"')
git fetch "$taskflowBundle" practical-12-sync:practical-12-sync
git switch practical-12-sync
git push -u origin practical-12-sync
```

Гілка з bundle вже містить код і міграцію. Якщо в репозиторії вже є власна гілка `practical-12-sync` з іншими комітами, використовуй перенесення файлів нижче з перевіркою змін.

### Перенесення файлів вручну

Почни з гілки `practical-11-auth`, на якій опубліковано ПЗ 2.14.

```powershell
git status --short --branch
git switch practical-11-auth
git switch -c practical-12-sync
```

У твоїй папці `taskflow-demo full` клієнтські `src/` і `vite.config.js` лежать у корені. Скопіюй перелічені файли з `taskflow/` архіву до відповідних шляхів у корені Git-репозиторію. Якщо клієнт у цьому репозиторії лежить у підпапці `taskflow/`, залиш цей префікс у шляхах.

- `src/pages/KanbanPage.vue` та `src/pages/ServerDataPage.vue`.
- `src/services/boardDb.js`, `src/services/syncBoard.js` та `src/services/secureApi.js`.
- `vite.config.js`.
- Вміст `taskflow-api/` з архіву в наявний `taskflow-api/`. Збережи свій `database_id` і назву D1, якщо вони вже налаштовані.

Коли клієнт у корені, у `taskflow-api/wrangler.jsonc` виправ `assets.directory` на `"../dist"`. У розпакованому архіві придатне `"../taskflow/dist"`, бо клієнт у підпапці. Збірку запускай із каталогу з клієнтським `package.json`.

У Git-репозиторії з клієнтом у корені зафіксуй зміни.

```powershell
git add -- src/pages/KanbanPage.vue src/pages/ServerDataPage.vue
git add -- src/services/boardDb.js src/services/syncBoard.js src/services/secureApi.js
git add -- vite.config.js taskflow-api/
git --no-pager diff --cached --stat
git commit -m "Synchronize TaskFlow Kanban offline"
git push -u origin practical-12-sync
```

Звіт Word і матеріали `evidence/` подаються окремо. Локальні бази й облікові дані зберігай поза комітом.

## Публікація у своєму Cloudflare

Виконуй команди в `taskflow-api`. Збірка клієнта має бути готова. Використовуй один Worker для файлів `dist` і `/api`.

```powershell
npx.cmd wrangler login
npx.cmd wrangler whoami
npx.cmd wrangler d1 list
```

Якщо є навчальна D1 для цього проєкту, звір її назву й UUID. Для нового середовища створи базу командою `npx.cmd wrangler d1 create taskflow-lab12`. Заповни `database_name` і `database_id` в єдиній прив’язці `DB` усередині `taskflow-api/wrangler.jsonc`. У полі `name` залиш окреме ім’я Worker `taskflow-s44-12` або вкажи свою назву для ПЗ 2.15.

```powershell
npx.cmd wrangler d1 migrations list DB --remote
npx.cmd wrangler d1 migrations apply DB --remote
npx.cmd wrangler deploy
```

Відкрий HTTPS-адресу з виводу Wrangler. Перевір `/api/health`, увійди в навчальний акаунт і повтори офлайн-перехід. Для підтвердження віддаленої D1 виконай той самий SELECT із `--remote`. Для постійного посилання використовуй реліз у своєму акаунті Cloudflare.
