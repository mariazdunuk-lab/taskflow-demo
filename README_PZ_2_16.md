# ПЗ 2.16. Лічильник конфліктів TaskFlow

Роботу виконано у гілці `practical-13-conflicts` на основі `practical-12-sync` (коміт `631755c`).

## Локальний запуск

Відкрий корінь проєкту у VS Code. Для запуску потрібні Node.js 24, npm і термінал PowerShell.

```powershell
npm.cmd ci
node --test tests/conflict-count.test.mjs
npm.cmd run build
cd taskflow-api
npm.cmd ci
npx.cmd wrangler d1 migrations apply DB --local
npm.cmd run local
```

Дошка доступна за адресою [http://127.0.0.1:8787](http://127.0.0.1:8787). Для досліду відкрий два профілі браузера й увійди до одного тестового акаунта в обох профілях.

## Перевірка

1. Створи дві картки зі статусом «Нові» й відкрий дошку в обох профілях. Початковий стан у профілі A має бути «У черзі: 0», «Конфліктів: 0».
2. У Network профілю A увімкни Offline і переведи обидві картки у «Виконано». У профілі A має бути 2 записи в черзі й 0 конфліктів.
3. У профілі B, поки A офлайн, переведи обидві картки у «У роботі». Увімкни мережу у профілі A й дочекайся синхронізації. Два запити PATCH повертають 409. Зроби скриншот «У черзі: 2», «Конфліктів: 2».
4. Біля однієї картки натисни «Прийняти стан сервера». Зроби скриншот «У черзі: 1», «Конфліктів: 1». Після другого рішення обидва значення дорівнюють нулю.
5. Повтори з новою карткою, вибравши «Виконано» в обох профілях. Після підключення профілю A повторний PATCH повертає 200, а обидва показники дорівнюють нулю.

Відповідь 404 зберігає запис у черзі до натискання «Прибрати намір». Лічильник конфліктів враховує 409 та сумісні записи без коду, які залишилися від попередніх версій.

## Публікація гілки на GitHub

Розпакуй `TaskFlow_PZ_2_16.zip` у «Завантаження». У корені архіву є `TaskFlow_PZ_2_16.bundle` з готовим комітом. Відкрий свою папку `taskflow-demo full` у VS Code й імпортуй коміт через PowerShell.

```powershell
git fetch origin practical-12-sync
$taskflowBundle = (Read-Host "Встав повний шлях до TaskFlow_PZ_2_16.bundle").Trim('"')
git fetch "$taskflowBundle" practical-13-conflicts:practical-13-conflicts
git switch practical-13-conflicts
git log -1 --oneline
git push -u origin practical-13-conflicts
```

Після push відкрий [гілку practical-13-conflicts](https://github.com/mariazdunuk-lab/taskflow-demo/tree/practical-13-conflicts).
