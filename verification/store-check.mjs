import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPinia, setActivePinia, storeToRefs } from 'pinia';
import { useTasksStore, getTaskErrors, validDate } from '../src/store/tasks.js';
import { useProjectsStore } from '../src/store/projects.js';

const results = [];
const run = (id, check) => {
  setActivePinia(createPinia());
  check(useTasksStore(), useProjectsStore());
  results.push({ id, passed: true });
  console.log('PASS ' + id);
};
const data = (extra = {}) => ({ title: 'Перевірити Pinia', description: 'Спільний стан', status: 'todo', priority: 'high', category: 'study', dueDate: '', projectId: 'general', ...extra });
run('S01 initial state and fallback', (t, p) => {
  assert.deepEqual([t.totalTasks, t.progressTasks, t.completedTasks, t.plannedTasks], [10, 3, 3, 4]);
  assert.ok(t.tasks.every(x => x.projectId === 'general'));
  assert.deepEqual(p.projects.map(x => x.id), ['general', 'study', 'personal']);
  assert.equal(p.projectTitle('missing'), 'Загальні');
});
run('S02 project validation and unique IDs', (t, p) => {
  for (const title of ['', '  ', 'аб', 'а'.repeat(41), '  ЗАГАЛЬНІ  ']) assert.equal(p.addProject(title), null);
  assert.deepEqual(p.addProject('  Лабораторні  '), { id: 'project-1', title: 'Лабораторні' });
  assert.equal(p.addProject('лабораторні'), null);
  assert.equal(p.addProject('а'.repeat(40)).id, 'project-2');
  assert.equal(p.projectCount, 5);
});
run('S03 validation and project normalization', (t, p) => {
  assert.equal(t.addTask(data({ title: 'аб' })), false);
  assert.equal(t.addTask(data({ description: 'а'.repeat(501) })), false);
  assert.equal(t.addTask(data({ dueDate: '2026-02-30' })), false);
  assert.ok(getTaskErrors(data({ projectId: 'bad' }), { projects: p.projects }).projectId);
  assert.equal(t.addTask(data({ projectId: 'bad' })), true);
  assert.equal(t.tasks[0].projectId, 'general');
  assert.equal(t.addTask(data({ title: ' ПЕРЕВІРИТИ PINIA ' })), false);
  assert.equal(validDate('2028-02-29'), true);
  assert.equal(validDate('2026-02-29'), false);
});
run('S04 CRUD and reactive references', (t, p) => {
  const refs = storeToRefs(t);
  const project = p.addProject('Лабораторні');
  assert.equal(t.addTask(data({ projectId: project.id })), true);
  assert.equal(refs.totalTasks.value, 11);
  const task = t.tasks[0];
  assert.equal(t.updateTask({ ...task, title: 'Оновлена робота', projectId: 'study' }), true);
  assert.equal(task.title, 'Оновлена робота');
  assert.equal(task.projectId, 'study');
  assert.equal(t.deleteTask(task.id), true);
  assert.equal(refs.totalTasks.value, 10);
  assert.equal(t.deleteTask(task.id), false);
  assert.equal(t.updateTask({ id: 999 }), false);
});
run('S05 cross-store project statistics', (t, p) => {
  const refs = storeToRefs(p);
  const general = () => refs.projectStats.value.find(x => x.id === 'general');
  assert.deepEqual([general().taskCount, general().completedCount, general().incompleteCount, general().completionPercent], [10, 3, 7, 30]);
  assert.equal(refs.projectStats.value.find(x => x.id === 'study').completionPercent, 0);
  t.setTaskStatus({ id: 1, status: 'done' });
  assert.equal(general().completionPercent, 40);
  t.updateTask({ ...t.tasks.find(x => x.id === 1), projectId: 'study' });
  assert.equal(refs.projectStats.value.find(x => x.id === 'study').completionPercent, 100);
  t.deleteTask(1);
  assert.equal(refs.projectStats.value.find(x => x.id === 'study').completionPercent, 0);
});
run('S06 combined filters and search', t => {
  t.addTask(data({ title: 'Перевірити пошук', description: 'Особливий текст', projectId: 'study' }));
  t.selectedProject = 'study'; t.selectedStatus = 'todo'; t.selectedPriority = 'high'; t.searchText = '  ОСОБЛИВИЙ  ';
  assert.deepEqual(t.visibleTasks.map(x => x.id), [11]);
  t.onlyWithoutDueDate = true;
  assert.deepEqual(t.visibleTasks.map(x => x.id), [11]);
  t.selectedStatus = 'done';
  assert.equal(t.visibleTasks.length, 0);
  t.resetFilters(); t.onlyIncomplete = true;
  assert.equal(t.visibleTasks.length, 8);
});
run('S07 all sorts preserve source order', t => {
  const original = t.tasks.map(x => x.id);
  const expected = {
    newest: [10,9,8,7,6,5,4,3,2,1],
    priority: [9,3,1,10,8,4,2,7,6,5],
    priorityAsc: [7,6,5,10,8,4,2,9,3,1],
    dueDate: [9,1,2,3,4,5,6,7,8,10],
    dueDateDesc: [10,8,7,6,5,4,3,2,1,9],
    status: [8,5,3,10,7,4,1,9,6,2],
    title: [...t.tasks].sort((a,b) => a.title.localeCompare(b.title, 'uk-UA') || a.id-b.id).map(x => x.id),
  };
  for (const [order, ids] of Object.entries(expected)) {
    t.sortOrder = order;
    assert.deepEqual(t.visibleTasks.map(x => x.id), ids);
    assert.deepEqual(t.tasks.map(x => x.id), original);
  }
  assert.deepEqual(t.activeTasks.map(x => x.id), [3,1,10]);
  assert.deepEqual(t.tasks.map(x => x.id), original);
});
run('S08 optional dates sort last', t => {
  t.addTask(data());
  for (const order of ['dueDate', 'dueDateDesc']) {
    t.sortOrder = order;
    assert.equal(t.visibleTasks.at(-1).id, 11);
  }
});
run('S09 bulk action includes hidden and done tasks', t => {
  t.addTask(data({ projectId: 'study' }));
  assert.equal(t.moveCurrentProjectToProgress(), 0);
  t.selectedProject = 'general'; t.selectedStatus = 'todo'; t.selectedPriority = 'high'; t.searchText = 'макет';
  assert.equal(t.visibleTasks.length, 1);
  assert.equal(t.moveCurrentProjectToProgress(), 7);
  assert.ok(t.tasks.filter(x => x.projectId === 'general').every(x => x.status === 'progress'));
  assert.equal(t.tasks.find(x => x.projectId === 'study').status, 'todo');
  assert.equal(t.visibleTasks.length, 0);
});
run('S10 action subscriptions and invalid input', t => {
  const calls = [];
  const stop = t.$onAction(({ name }) => calls.push(name));
  assert.equal(t.setTaskStatus({ id: 1, status: 'progress' }), true);
  assert.equal(t.setTaskPriority({ id: 1, priority: 'low' }), true);
  assert.equal(t.setTaskStatus({ id: 1, status: 'unknown' }), false);
  assert.equal(t.setTaskPriority({ id: 999, priority: 'high' }), false);
  assert.deepEqual(calls, ['setTaskStatus', 'setTaskPriority', 'setTaskStatus', 'setTaskPriority']);
  stop();
});
run('S11 reset all filters', t => {
  Object.assign(t, { searchText: 'abc', selectedStatus: 'done', selectedPriority: 'high', selectedProject: 'study', sortOrder: 'title', onlyIncomplete: true, onlyWithoutDueDate: true });
  t.resetFilters();
  assert.deepEqual([t.searchText, t.selectedStatus, t.selectedPriority, t.selectedProject, t.sortOrder, t.onlyIncomplete, t.onlyWithoutDueDate], ['', 'all', 'all', 'all', 'newest', false, false]);
});
run('S12 new app restores demonstration state', (t, p) => {
  p.addProject('Тимчасовий'); t.deleteTask(1);
  setActivePinia(createPinia());
  assert.equal(useTasksStore().totalTasks, 10);
  assert.equal(useProjectsStore().projectCount, 3);
});
fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('./results/store-tests.json', import.meta.url), JSON.stringify({ passed: results.length, results }, null, 2));
