import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { discard, enqueue, readBoard, settle } from '../src/services/boardDb.js';
import { isStatusConflict } from '../src/services/statusConflict.js';

test('числовий код 409 визначає конфлікт нового запису', () => {
  assert.equal(isStatusConflict({ issueStatus: 409 }), true);
  assert.equal(isStatusConflict({ issueStatus: 409, issue: 'missing' }), true);
  assert.equal(isStatusConflict({ issueStatus: 200, issue: 'conflict' }), false);
  assert.equal(isStatusConflict({ issueStatus: '409', issue: 'conflict' }), false);
});

test('старі записи підтримують і позначку 2.15, і повідомлення з методички', () => {
  assert.equal(isStatusConflict({ issue: 'conflict' }), true);
  assert.equal(isStatusConflict({ issue: 'Статус змінився в іншій вкладці.' }), true);
  assert.equal(isStatusConflict({ issue: 'missing' }), false);
  assert.equal(isStatusConflict({ issue: 'Картку видалено.' }), false);
});

test('404 і непередана зміна залишаються в черзі поза лічильником конфліктів', () => {
  const pending = [
    { status: 'done' },
    { issue: 'missing', issueStatus: 404 },
    { issue: 'conflict', issueStatus: 404 },
  ];
  assert.equal(pending.length, 3);
  assert.equal(pending.filter(isStatusConflict).length, 0);
});

test('після кожного рішення outbox повертає актуальну кількість конфліктів', async () => {
  const owner = 'owner-test';
  const cards = ['first', 'second', 'deleted', 'waiting'].map(id => ({
    id, title: id, status: 'todo', status_version: 0,
  }));
  for (const card of cards) {
    assert.equal(await enqueue(owner, card, 'done'), true);
  }

  const waiting = (await readBoard(owner)).pending;
  const editFor = taskId => waiting.find(edit => edit.taskId === taskId);
  await settle(owner, cards, [
    { edit: editFor('first'), issue: 'conflict', issueStatus: 409 },
    { edit: editFor('second'), issue: 'conflict', issueStatus: 409 },
    { edit: editFor('deleted'), issue: 'missing', issueStatus: 404 },
  ]);

  const stored = (await readBoard(owner)).pending;
  assert.deepEqual(stored.filter(isStatusConflict).map(edit => edit.taskId), ['first', 'second']);
  assert.equal(stored.find(edit => edit.taskId === 'deleted')?.issueStatus, 404);
  for (const [index, taskId] of ['first', 'second'].entries()) {
    await discard(owner, editFor(taskId));
    const { pending } = await readBoard(owner);
    assert.equal(pending.length, 3 - index);
    assert.equal(pending.filter(isStatusConflict).length, 1 - index);
  }
});
