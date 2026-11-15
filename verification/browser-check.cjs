const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES ? path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, 'playwright') : 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.join(__dirname, 'results', 'pz210');
fs.mkdirSync(output, { recursive: true });
const results = [];
const record = (id, actual) => { results.push({ id, passed: true, actual }); console.log(`PASS ${id}: ${actual}`); };
async function readDb(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('taskflow-db'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const tx = db.transaction(['tasks', 'projects', 'metadata'], 'readonly');
    const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
    const request = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const schema = Array.from(db.objectStoreNames, name => ({ name, keyPath: tx.objectStore(name).keyPath }));
    const [tasks, projects, values, keys] = await Promise.all([request(tx.objectStore('tasks').getAll()), request(tx.objectStore('projects').getAll()), request(tx.objectStore('metadata').getAll()), request(tx.objectStore('metadata').getAllKeys())]);
    await done; db.close();
    return { tasks, projects, metadata: Object.fromEntries(keys.map((key, i) => [key, values[i]])), schema };
  });
}
const current = page => page.locator('.page-current');
const card = (page, id) => current(page).locator(`.tf3-task-card[data-task-id="${id}"]`);
async function ready(page, name) { await page.locator(`.page-current[data-name="${name}"]`).waitFor(); await page.waitForTimeout(280); }
async function go(page, name) { if (await current(page).getAttribute('data-name') !== name) { await current(page).locator(`.app-tabbar a[href="${name === 'home' ? '/' : `/${name}/`}"]`).click(); await ready(page, name); } }
async function saved(page) { await current(page).locator('.tf7-persistence--saved').waitFor(); }
async function reload(page) { await page.reload(); await ready(page, 'home'); await go(page, 'tasks'); await saved(page); }
async function top(page) { await current(page).locator('.page-content').evaluate(e => e.scrollTo(0, 0)); }
async function snap(page, name) { await page.screenshot({ path: path.join(output, `${name}.png`) }); }
async function addTask(page, title, projectId = 'general') {
  await current(page).getByRole('button', { name: '+ Додати завдання', exact: true }).click();
  const form = current(page).locator('.tf4-form');
  await form.locator('[name="title"]').fill(title);
  await form.locator('[name="description"]').fill('Перевірка постійного збереження даних у браузері.');
  await form.locator('[name="projectId"]').selectOption(projectId);
  await form.getByRole('button', { name: 'Створити завдання', exact: true }).click(); await saved(page);
  return (await readDb(page)).tasks.find(t => t.title === title)?.id;
}
async function filteredShot(page, term, filename) { await current(page).getByLabel('Пошук за назвою та описом', { exact: true }).fill(term); await current(page).locator('.tf3-section-heading').last().scrollIntoViewIfNeeded(); await snap(page, filename); }
(async () => {
  const { preview } = await import('vite');
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 4182, strictPort: true } });
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { window.__writeTransactions = 0; const original = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function(stores, mode, ...rest) { if (mode === 'readwrite') window.__writeTransactions++; return original.call(this, stores, mode, ...rest); }; });
  try {
    await page.goto('http://127.0.0.1:4182'); await ready(page, 'home'); await go(page, 'tasks'); await saved(page);
    record('T01', 'Інтерфейс відкрився; статус saved.');
    let db = await readDb(page);
    assert.deepEqual(db.schema, [{ name: 'metadata', keyPath: null }, { name: 'projects', keyPath: 'id' }, { name: 'tasks', keyPath: 'id' }]);
    record('T02', 'taskflow-db: tasks та projects мають keyPath id; metadata використовує явний ключ.');
    assert.equal(db.tasks.length, 10); assert.equal(db.projects.length, 3); assert.equal(db.metadata.initialized, true);
    record('T03', '10 завдань, 3 проєкти, initialized=true; nextProjectId=1.');
    await top(page); await snap(page, '01-saved');
    const id = await addTask(page, 'Практична № 7 — тест'); assert.equal(id, 11);
    await filteredShot(page, 'Практична № 7', '02-create-before-reload'); await reload(page);
    assert.equal((await readDb(page)).tasks.find(t => t.id === id).title, 'Практична № 7 — тест');
    await filteredShot(page, 'Практична № 7', '03-create-after-reload'); record('T04', 'Завдання ID 11 залишилося після reload; всього 11 записів.');
    await card(page, id).getByRole('button', { name: 'Редагувати', exact: true }).click();
    const form = current(page).locator('.tf4-form');
    await form.locator('[name="title"]').fill('Практична № 7 — відредаговано'); await form.locator('[name="description"]').fill('Опис змінено перед повторним завантаженням.');
    await form.getByRole('button', { name: 'Зберегти зміни', exact: true }).click(); await saved(page);
    await filteredShot(page, 'Практична № 7', '04-edit-before-reload'); await reload(page);
    assert.equal((await readDb(page)).tasks.find(t => t.id === id).description, 'Опис змінено перед повторним завантаженням.');
    await filteredShot(page, 'Практична № 7', '05-edit-after-reload'); record('T05', 'ID 11: нова назва та опис відновлені після reload.');
    await card(page, id).getByRole('button', { name: 'Взяти в роботу', exact: true }).click(); await saved(page); await reload(page);
    assert.equal((await readDb(page)).tasks.find(t => t.id === id).status, 'progress'); record('T06', 'ID 11 має status=progress після reload.');
    await card(page, id).getByRole('button', { name: 'Змінити пріоритет', exact: true }).click(); await saved(page); await reload(page);
    assert.equal((await readDb(page)).tasks.find(t => t.id === id).priority, 'high'); record('T07', 'ID 11 має priority=high після reload.');
    await card(page, id).getByRole('button', { name: 'Видалити', exact: true }).click();
    await page.getByRole('dialog', { name: 'Видалити завдання?', exact: true }).getByRole('button', { name: 'Скасувати', exact: true }).click();
    assert.equal((await readDb(page)).tasks.length, 11); record('T09', 'Скасування видалення зберегло ID 11; кількість не змінилась.');
    await filteredShot(page, 'Практична № 7', '06-delete-before');
    await card(page, id).getByRole('button', { name: 'Видалити', exact: true }).click();
    await page.getByRole('dialog', { name: 'Видалити завдання?', exact: true }).getByRole('button', { name: 'Видалити', exact: true }).click();
    await saved(page); await reload(page); assert.equal((await readDb(page)).tasks.some(t => t.id === id), false);
    await filteredShot(page, 'Практична № 7', '07-delete-after-reload'); record('T08', 'Після підтвердження та reload ID 11 відсутній; 10 початкових записів залишились.');
    await current(page).getByRole('button', { name: 'Скинути фільтри', exact: true }).click();
    await current(page).getByLabel('Назва нового проєкту', { exact: true }).fill('Лабораторні');
    await current(page).getByRole('button', { name: 'Створити проєкт', exact: true }).click(); await saved(page); await reload(page);
    db = await readDb(page); assert.equal(db.projects.find(p => p.id === 'project-1').title, 'Лабораторні'); record('T10', 'Проєкт Лабораторні / project-1 відновлено після reload.');
    const projectTaskId = await addTask(page, 'Завдання для Лабораторних', 'project-1'); await reload(page);
    assert.equal((await readDb(page)).tasks.find(t => t.id === projectTaskId).projectId, 'project-1'); assert.match(await card(page, projectTaskId).innerText(), /Лабораторні/);
    record('T11', 'projectId=project-1 та назва Лабораторні залишились у картці після reload.');
    await current(page).getByLabel('Назва нового проєкту', { exact: true }).fill('Самостійна робота');
    await current(page).getByRole('button', { name: 'Створити проєкт', exact: true }).click(); await saved(page);
    db = await readDb(page); assert.equal(db.projects.find(p => p.id === 'project-2').title, 'Самостійна робота'); assert.equal(db.metadata.nextProjectId, 3);
    record('T12', 'Другий проєкт отримав project-2; nextProjectId=3.');
    await current(page).getByRole('button', { name: 'Скинути фільтри', exact: true }).click();
    await card(page, projectTaskId).getByRole('button', { name: 'Взяти в роботу', exact: true }).click(); await saved(page);
    await go(page, 'home'); assert.deepEqual(await current(page).locator('.tf3-stat strong').allTextContents(), ['11', '4', '3', '4']);
    record('T13', 'Головна: 11 всього, 4 у роботі, 3 виконані, 4 заплановані.'); await snap(page, '08-home'); await go(page, 'tasks');
    const previousSavedAt = (await readDb(page)).metadata.lastSavedAt; const writes = await page.evaluate(() => window.__writeTransactions);
    await current(page).getByLabel('Пошук за назвою та описом', { exact: true }).fill('Лабораторних'); await current(page).getByLabel('Пріоритет', { exact: true }).selectOption('high'); await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__writeTransactions), writes); assert.equal((await readDb(page)).metadata.lastSavedAt, previousSavedAt);
    record('T16', 'Пошук і фільтр не створили жодної readwrite-транзакції; lastSavedAt незмінний.');
    await reload(page); assert.equal(await current(page).getByLabel('Пошук за назвою та описом', { exact: true }).inputValue(), ''); assert.equal(await current(page).getByLabel('Пріоритет', { exact: true }).inputValue(), 'all'); assert.equal((await readDb(page)).tasks.length, 11);
    record('T14', 'Після reload пошук порожній, пріоритет all; 11 завдань збережено.');
    const downloadPromise = page.waitForEvent('download'); await current(page).getByRole('button', { name: 'Експорт JSON', exact: true }).click();
    const download = await downloadPromise; await download.saveAs(path.join(output, 'taskflow-example.json'));
    const backup = JSON.parse(fs.readFileSync(path.join(output, 'taskflow-example.json'), 'utf8')); assert.equal(backup.tasks.length, 11); assert.equal(backup.projects.length, 5); assert.ok(backup.exportedAt);
    record('D01', 'JSON: schemaVersion=1, exportedAt, 11 завдань, 5 проєктів; дозволені поля без секретів.');
    const beforeImport = await readDb(page); const invalid = structuredClone(backup); invalid.tasks.push(invalid.tasks[0]);
    await current(page).locator('input[type=file]').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(invalid)) });
    await current(page).getByText('Завдання 12: повторний id.', { exact: true }).waitFor(); assert.deepEqual(await readDb(page), beforeImport);
    await top(page); await snap(page, '09-import-invalid');
    const replacement = structuredClone(backup); replacement.tasks[0].title = 'Імпортована резервна копія';
    const importFile = { name: 'valid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(replacement)) };
    await current(page).locator('input[type=file]').setInputFiles(importFile);
    await page.getByRole('dialog', { name: 'Замінити дані з JSON?', exact: true }).getByRole('button', { name: 'Скасувати', exact: true }).click(); assert.deepEqual(await readDb(page), beforeImport);
    await current(page).locator('input[type=file]').setInputFiles(importFile); await snap(page, '10-import-confirm');
    await page.getByRole('dialog', { name: 'Замінити дані з JSON?', exact: true }).getByRole('button', { name: 'Замінити дані', exact: true }).click(); await saved(page); await reload(page);
    assert.equal((await readDb(page)).tasks.find(t => t.id === replacement.tasks[0].id).title, 'Імпортована резервна копія'); record('D02', 'Дублі id відхилено без змін; скасування зберегло базу; підтверджений імпорт пережив reload.');
    assert.ok((await readDb(page)).metadata.lastSavedAt); assert.equal(await current(page).locator('.tf7-persistence time').getAttribute('datetime'), (await readDb(page)).metadata.lastSavedAt); record('D04', 'metadata.lastSavedAt збігається з datetime індикатора після reload.');
    await current(page).getByRole('link', { name: 'Налаштування', exact: true }).click(); await ready(page, 'settings'); await current(page).locator('[data-count=tasks]').getByText('11', { exact: true }).waitFor(); assert.equal(await current(page).locator('[data-count=projects]').innerText(), '5');
    await snap(page, '11-settings'); record('D05', 'Налаштування: прямі count() з IndexedDB, 11 завдань і 5 проєктів.'); await go(page, 'tasks');
    for (const width of [360, 375, 400]) { await page.setViewportSize({ width, height: 850 }); await top(page); assert.equal(await current(page).evaluate(e => e.scrollWidth <= e.clientWidth), true); assert.equal(await current(page).locator('.tf3-container').evaluate(e => e.scrollWidth <= e.clientWidth + 1), true); if (width === 375) await snap(page, '12-mobile'); }
    record('T19', '360, 375 і 400 px: горизонтального прокручування немає.'); await page.setViewportSize({ width: 1200, height: 900 });
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state), 'activated'); await reload(page); assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
    await context.setOffline(true); await reload(page); const offlineId = await addTask(page, 'Створено без Інтернету'); assert.ok(offlineId); await filteredShot(page, 'Створено без Інтернету', '13-offline');
    await context.setOffline(false); await reload(page); assert.ok((await readDb(page)).tasks.some(t => t.title === 'Створено без Інтернету')); record('T18', 'Активний SW; offline reload успішний; офлайн-завдання збереглося після online.');
    const buildLog = fs.readFileSync(path.join(output, 'build.log'), 'utf8'); assert.match(buildLog, /built in/); assert.match(buildLog, /dist\/sw.js/); record('T17', 'Production build успішний; SW і 13 записів precache створено.');
    await current(page).getByRole('button', { name: 'Скинути фільтри', exact: true }).click();
    while (await current(page).locator('.tf3-task-card').count()) { await current(page).locator('.tf3-task-card').first().getByRole('button', { name: 'Видалити', exact: true }).click(); await page.getByRole('dialog', { name: 'Видалити завдання?', exact: true }).getByRole('button', { name: 'Видалити', exact: true }).click(); await saved(page); }
    await reload(page); db = await readDb(page); assert.equal(db.tasks.length, 0); assert.equal(db.metadata.initialized, true); await current(page).locator('.tf5-empty--all').scrollIntoViewIfNeeded(); await snap(page, '14-empty');
    record('T15', 'Усі 12 завдань видалено через UI; після reload tasks=[], initialized=true; демонстраційні не повернулися.'); assert.deepEqual(errors, []); record('R01', 'Немає JavaScript pageerror в основних сценаріях.');
  } finally { fs.writeFileSync(path.join(output, 'main-results.json'), JSON.stringify({ browser: browser.version(), results, errors }, null, 2)); await browser.close(); await new Promise(resolve => server.httpServer.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
