<script setup>
import { computed, onMounted, ref } from 'vue';
import { projectsApi, tasksApi } from '../services/d1-client.js';
import { useAuthStore } from '../stores/auth.js';
import '../css/task-list.css';

const auth = useAuthStore();
const statusNames = { todo: 'До виконання', in_progress: 'У роботі', done: 'Виконано' };
const priorityNames = { low: 'Низький', medium: 'Середній', high: 'Високий' };
const newProject = () => ({ name: '', description: '' });
const newTask = () => ({
  title: '', description: '', status: 'todo', priority: 'medium', projectId: null,
});
const pageSize = 10;
const projects = ref([]);
const tasks = ref([]);
const total = ref(0);
const offset = ref(0);
const filter = ref({ q: '', status: '' });
const appliedFilter = ref({ ...filter.value });
const project = ref(newProject());
const task = ref(newTask());
const editingProject = ref(null);
const editingTask = ref(null);
const busy = ref(false);
const loaded = ref(false);
const error = ref('');
const message = ref('');
const projectNames = computed(() => new Map(projects.value.map(item => [item.id, item.name])));

async function execute(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    await action();
  } catch (cause) {
    error.value = cause.message;
  } finally {
    busy.value = false;
  }
}

async function refresh(start = offset.value, criteria = appliedFilter.value) {
  const [currentProjects, initialPage] = await Promise.all([
    projectsApi.list(),
    tasksApi.list({ ...criteria, limit: pageSize, offset: start }),
  ]);
  let page = initialPage;
  if (start > 0 && start >= page.total) {
    const lastPage = Math.max(0, Math.ceil(page.total / pageSize) - 1);
    page = await tasksApi.list({ ...criteria, limit: pageSize, offset: lastPage * pageSize });
  }
  projects.value = currentProjects;
  tasks.value = page.data;
  total.value = page.total;
  offset.value = page.offset;
  appliedFilter.value = { ...criteria };
  loaded.value = true;
  if (task.value.projectId && !projectNames.value.has(task.value.projectId)) {
    task.value.projectId = null;
  }
}

const load = () => execute(() => refresh());
onMounted(load);

function resetProject() {
  editingProject.value = null;
  project.value = newProject();
}

function resetTask() {
  editingTask.value = null;
  task.value = newTask();
}

const applyFilter = () => execute(() => refresh(0, filter.value));
const changePage = start => execute(() => refresh(start));

const editProject = id => execute(async () => {
  const { name, description } = await projectsApi.get(id);
  editingProject.value = id;
  project.value = { name, description };
});
const editTask = id => execute(async () => {
  const { title, description, status, priority, projectId } = await tasksApi.get(id);
  editingTask.value = id;
  task.value = { title, description, status, priority, projectId };
});

const saveProject = () => execute(async () => {
  if (editingProject.value) {
    await projectsApi.update(editingProject.value, project.value);
    message.value = 'Проєкт оновлено.';
  } else {
    await projectsApi.create(project.value);
    message.value = 'Проєкт створено.';
  }
  resetProject();
  await refresh();
});

const saveTask = () => execute(async () => {
  const id = editingTask.value;
  if (id) {
    await tasksApi.update(id, task.value);
    message.value = 'Завдання оновлено.';
  } else {
    await tasksApi.create(task.value);
    message.value = 'Завдання створено.';
  }
  resetTask();
  await refresh(id ? offset.value : 0);
});

function removeProject(item) {
  if (!window.confirm(`Видалити проєкт «${item.name}»?`)) return;
  return execute(async () => {
    await projectsApi.remove(item.id);
    if (editingProject.value === item.id) resetProject();
    message.value = 'Проєкт видалено.';
    await refresh();
  });
}

function removeTask(item) {
  if (!window.confirm(`Видалити завдання «${item.title}»?`)) return;
  return execute(async () => {
    await tasksApi.remove(item.id);
    if (editingTask.value === item.id) resetTask();
    message.value = 'Завдання видалено.';
    await refresh();
  });
}

const logout = () => execute(() => auth.logout());
</script>

<template>
    <main class="tf3-container server-data">
      <header class="tf3-hero server-header">
        <div>
          <h1>Мої проєкти та завдання</h1>
          <p class="account-email" aria-label="Акаунт">{{ auth.user.email }}</p>
        </div>
        <div class="server-actions">
          <button class="tf5-btn" type="button" :disabled="busy" @click="load">Оновити дані</button>
          <button class="tf5-btn" type="button" :disabled="busy" @click="logout">Вийти</button>
        </div>
      </header>
      <p v-if="busy" class="server-notice" role="status">Виконується запит до сервера…</p>
      <p v-if="message" class="server-notice server-success" role="status">{{ message }}</p>
      <p v-if="error" class="server-notice server-error" role="alert">{{ error }}</p>

      <div class="server-grid" :aria-busy="busy">
        <section class="tf5-panel" aria-labelledby="server-projects">
          <h2 id="server-projects">Проєкти</h2>
          <form aria-label="Форма проєкту" @submit.prevent="saveProject">
            <fieldset :disabled="busy">
              <legend>{{ editingProject ? 'Редагування проєкту' : 'Новий проєкт' }}</legend>
              <label class="tf5-control">Назва проєкту
                <input v-model="project.name" required maxlength="100" autocomplete="off">
              </label>
              <label class="tf5-control">Опис проєкту
                <textarea v-model="project.description" maxlength="2000" rows="2"></textarea>
              </label>
              <div class="server-actions">
                <button class="tf5-btn tf5-btn--primary" type="submit">
                  {{ editingProject ? 'Зберегти проєкт' : 'Додати проєкт' }}
                </button>
                <button v-if="editingProject" class="tf5-btn" type="button" @click="resetProject">Скасувати</button>
              </div>
            </fieldset>
          </form>
          <p v-if="loaded && !projects.length" class="server-empty">Проєктів ще немає.</p>
          <article v-for="item in projects" :key="item.id" class="server-record">
            <h3>{{ item.name }}</h3>
            <p v-if="item.description">{{ item.description }}</p>
            <div class="server-actions">
              <button class="tf5-btn" type="button" :disabled="busy" @click="editProject(item.id)">Редагувати</button>
              <button class="tf5-btn tf5-danger" type="button" :disabled="busy" @click="removeProject(item)">Видалити</button>
            </div>
          </article>
        </section>

        <section class="tf5-panel" aria-labelledby="server-tasks">
          <h2 id="server-tasks">Завдання</h2>
          <form aria-label="Форма завдання" @submit.prevent="saveTask">
            <fieldset :disabled="busy">
              <legend>{{ editingTask ? 'Редагування завдання' : 'Нове завдання' }}</legend>
              <label class="tf5-control">Назва завдання
                <input v-model="task.title" required maxlength="150" autocomplete="off">
              </label>
              <label class="tf5-control">Опис завдання
                <textarea v-model="task.description" maxlength="2000" rows="2"></textarea>
              </label>
              <div class="server-form-row">
                <div class="tf5-control">
                  <label for="server-task-status">Статус завдання</label>
                  <select id="server-task-status" v-model="task.status">
                    <option v-for="(name, value) in statusNames" :key="value" :value="value">{{ name }}</option>
                  </select>
                </div>
                <div class="tf5-control">
                  <label for="server-task-priority">Пріоритет</label>
                  <select id="server-task-priority" v-model="task.priority">
                    <option v-for="(name, value) in priorityNames" :key="value" :value="value">{{ name }}</option>
                  </select>
                </div>
                <div class="tf5-control">
                  <label for="server-task-project">Проєкт</label>
                  <select id="server-task-project" v-model="task.projectId">
                    <option :value="null">Без проєкту</option>
                    <option v-for="item in projects" :key="item.id" :value="item.id">{{ item.name }}</option>
                  </select>
                </div>
              </div>
              <div class="server-actions">
                <button class="tf5-btn tf5-btn--primary" type="submit">
                  {{ editingTask ? 'Зберегти завдання' : 'Додати завдання' }}
                </button>
                <button v-if="editingTask" class="tf5-btn" type="button" @click="resetTask">Скасувати</button>
              </div>
            </fieldset>
          </form>
          <form class="server-filter" aria-label="Фільтр серверних завдань" @submit.prevent="applyFilter">
            <label class="tf5-control">Пошук за назвою
              <input v-model="filter.q" :disabled="busy" maxlength="150" type="search">
            </label>
            <div class="tf5-control">
              <label for="server-filter-status">Фільтр за статусом</label>
              <select id="server-filter-status" v-model="filter.status" :disabled="busy">
                <option value="">Усі статуси</option>
                <option v-for="(name, value) in statusNames" :key="value" :value="value">{{ name }}</option>
              </select>
            </div>
            <button class="tf5-btn" :disabled="busy" type="submit">Застосувати</button>
          </form>
          <p v-if="loaded && !tasks.length" class="server-empty">За поточним фільтром завдань немає.</p>
          <article v-for="item in tasks" :key="item.id" class="server-record">
            <h3>{{ item.title }}</h3>
            <p v-if="item.description">{{ item.description }}</p>
            <p class="server-task-meta">
              <span class="tf3-badge" :class="`tf3-status--${item.status === 'in_progress' ? 'progress' : item.status}`">
                {{ statusNames[item.status] }}
              </span>
              <span>Пріоритет {{ priorityNames[item.priority].toLowerCase() }}</span>
              <span>Проєкт: {{ projectNames.get(item.projectId) ?? 'Без проєкту' }}</span>
            </p>
            <div class="server-actions">
              <button class="tf5-btn" type="button" :disabled="busy" @click="editTask(item.id)">Редагувати</button>
              <button class="tf5-btn tf5-danger" type="button" :disabled="busy" @click="removeTask(item)">Видалити</button>
            </div>
          </article>
          <nav v-if="total > pageSize" class="server-actions server-pagination" aria-label="Сторінки завдань">
            <button class="tf5-btn" :disabled="busy || offset === 0" type="button"
              @click="changePage(Math.max(0, offset - pageSize))">Попередня</button>
            <span>{{ offset + 1 }}–{{ offset + tasks.length }} із {{ total }}</span>
            <button class="tf5-btn" :disabled="busy || offset + tasks.length >= total" type="button"
              @click="changePage(offset + pageSize)">Наступна</button>
          </nav>
        </section>
      </div>
    </main>
</template>

<style scoped>
.server-header, .server-actions, .server-task-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.server-header { justify-content: space-between; }
.server-header h1 { margin-top: 0; }
.account-email { overflow-wrap: anywhere; }
.server-grid { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: 16px; align-items: start; }
.server-grid .tf5-panel { margin: 16px 0 0; min-width: 0; }
.server-data fieldset { display: grid; gap: 10px; margin: 0; padding: 0; border: 0; min-width: 0; }
.server-data legend { margin-bottom: 8px; padding: 0; color: #bcd0e9; font-weight: 600; }
.server-data textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 54px;
  padding: 8px 10px;
  border: 1px solid #39526f;
  border-radius: 9px;
  background: #0c1728;
  color: #f0f7ff;
  font: inherit;
  resize: vertical;
}
.server-data textarea:focus-visible { outline: 2px solid #7fe0ff; outline-offset: 3px; }
.server-form-row, .server-filter {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.server-filter { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) auto; align-items: end; margin-top: 20px; }
.server-record { margin-top: 14px; padding: 14px; border: 1px solid #385a7a; border-radius: 12px; background: #1a344f; overflow-wrap: anywhere; }
.server-record h3 { margin: 0 0 6px; color: #fff; font-size: 16px; }
.server-record p { margin: 0 0 10px; color: #d3e4f7; }
.server-task-meta { font-size: 13px; }
.server-pagination { justify-content: space-between; margin-top: 14px; }
.server-empty { margin: 16px 0 0; color: #bcd0e9; }
.server-notice { margin: 12px 0 0; padding: 9px 12px; border-radius: 8px; background: #263a52; }
.server-success { background: #1b4435; color: #c5f9de; }
.server-error { background: #522734; color: #ffe0e7; }
@media (max-width: 840px) {
  .server-grid { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
@media (max-width: 530px) {
  .server-form-row, .server-filter { grid-template-columns: minmax(0, 1fr); }
}
</style>
