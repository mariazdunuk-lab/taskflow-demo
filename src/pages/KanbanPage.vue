<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { discard, enqueue, readBoard } from '../services/boardDb.js';
import { syncBoard } from '../services/syncBoard.js';
import { session } from '../services/secureApi.js';
import { isStatusConflict } from '../services/statusConflict.js';
import { useAuthStore } from '../stores/auth.js';

const props = defineProps({ owner: { type: String, required: true } });
const auth = useAuthStore();
const columns = [
  { status: 'todo', title: 'Нові' },
  { status: 'in_progress', title: 'У роботі' },
  { status: 'done', title: 'Виконано' },
];
const titles = Object.fromEntries(columns.map(({ status, title }) => [status, title]));
const board = ref({ cards: [], pending: [] });
const busy = ref(false);
const saving = ref(false);
const loaded = ref(false);
const online = ref(navigator.onLine);
const error = ref('');
const edits = computed(() => new Map(board.value.pending.map(edit => [edit.taskId, edit])));
const cardsById = computed(() => new Map(board.value.cards.map(card => [card.id, card])));
const issues = computed(() => board.value.pending.filter(edit => edit.issue));
const conflictCount = computed(() => board.value.pending.filter(isStatusConflict).length);
const groups = computed(() => {
  const groups = { todo: [], in_progress: [], done: [] };
  for (const card of board.value.cards) {
    const edit = edits.value.get(card.id);
    const pending = Boolean(edit && !edit.issue);
    const status = pending ? edit.status : card.status;
    groups[status].push({ ...card, status, pending });
  }
  return groups;
});

async function readLocal() {
  board.value = await readBoard(props.owner);
  loaded.value = true;
}

async function synchronize() {
  if (busy.value || saving.value || auth.user?.id !== props.owner) return;
  busy.value = true;
  error.value = '';
  const token = session.get();
  try {
    await readLocal();
    if (navigator.onLine) {
      await syncBoard(props.owner, token);
      await readLocal();
    }
  } catch (cause) {
    error.value = cause.message;
  } finally {
    busy.value = false;
  }
}

async function move(card, event) {
  const target = event.target;
  const status = target.value;
  target.value = card.status;
  if (status === card.status || busy.value || saving.value) return;
  let saved = false;
  saving.value = true;
  error.value = '';
  try {
    saved = await enqueue(props.owner, card, status);
    await readLocal();
    if (!saved) error.value = 'Для цієї картки вже збережено зміну в іншій вкладці.';
  } catch (cause) {
    error.value = cause.message;
  } finally {
    saving.value = false;
  }
  if (saved && navigator.onLine) await synchronize();
}

async function resolve(edit) {
  saving.value = true;
  error.value = '';
  try {
    await discard(props.owner, edit);
    await readLocal();
  } catch (cause) {
    error.value = cause.message;
  } finally {
    saving.value = false;
  }
}

async function logout() {
  saving.value = true;
  error.value = '';
  try {
    await auth.logout();
  } catch (cause) {
    error.value = cause.message;
  } finally {
    saving.value = false;
  }
}

function networkChanged() {
  online.value = navigator.onLine;
  if (online.value) void synchronize();
}

onMounted(() => {
  window.addEventListener('online', networkChanged);
  window.addEventListener('offline', networkChanged);
  void synchronize();
});

onUnmounted(() => {
  window.removeEventListener('online', networkChanged);
  window.removeEventListener('offline', networkChanged);
});
</script>

<template>
  <section class="board" aria-labelledby="board-title">
    <header class="board-header">
      <div>
        <h1 id="board-title">Kanban-дошка</h1>
        <p class="board-account">{{ auth.user.email }}</p>
      </div>
      <div class="board-actions">
        <span class="board-network" :class="{ 'is-online': online }" role="status">
          {{ online ? 'Онлайн' : 'Офлайн' }}
        </span>
        <div class="board-counters" aria-live="polite" aria-atomic="true">
          <span class="board-queue">У черзі: {{ board.pending.length }}</span>
          <span class="board-conflicts" :class="{ 'has-conflicts': conflictCount > 0 }">
            Конфліктів: {{ conflictCount }}
          </span>
        </div>
        <button class="tf5-btn tf5-btn--primary" :disabled="busy || saving || !online" @click="synchronize">
          {{ busy ? 'Синхронізація…' : 'Синхронізувати' }}
        </button>
        <button class="tf5-btn" :disabled="busy || saving || !online" @click="logout">Вийти</button>
      </div>
    </header>

    <p v-if="error" class="board-error" role="alert">{{ error }}</p>
    <p v-if="!loaded && !error" class="board-empty" role="status">Завантажуємо дошку…</p>

    <section v-if="issues.length" class="board-issues" aria-label="Зміни, що потребують рішення">
      <h2>Зміни, що потребують рішення</h2>
      <article v-for="edit in issues" :key="edit.operationId" class="board-issue">
        <div>
          <h3>{{ edit.title }}</h3>
          <p v-if="isStatusConflict(edit)">
            Статус змінився на сервері (409). Ваш вибір: <strong>{{ titles[edit.status] }}</strong>.
            Стан сервера: <strong>{{ titles[cardsById.get(edit.taskId)?.status] || 'Недоступно' }}</strong>.
          </p>
          <p v-else>Картка недоступна (404). Ваш вибір: <strong>{{ titles[edit.status] }}</strong>.</p>
        </div>
        <button class="tf5-btn" :disabled="busy || saving" @click="resolve(edit)">
          {{ isStatusConflict(edit) ? 'Прийняти стан сервера' : 'Прибрати намір' }}
        </button>
      </article>
    </section>

    <div v-if="loaded" class="board-columns" aria-label="Колонки дошки">
      <section v-for="column in columns" :key="column.status" class="board-column" :data-status="column.status">
        <h2>{{ column.title }} <span>{{ groups[column.status].length }}</span></h2>
        <p v-if="!groups[column.status].length" class="board-empty">Карток немає</p>
        <article v-for="card in groups[column.status]" :key="card.id" class="board-card" :data-task-id="card.id">
          <h3>{{ card.title }}</h3>
          <div class="board-card-meta">
            <span>Версія D1 {{ card.status_version }}</span>
            <strong v-if="card.pending" class="board-pending">Очікує</strong>
          </div>
          <label>
            Статус
            <select :value="card.status" :aria-label="'Статус ' + card.title"
              :disabled="edits.has(card.id) || busy || saving" @change="move(card, $event)">
              <option v-for="option in columns" :key="option.status" :value="option.status">{{ option.title }}</option>
            </select>
          </label>
        </article>
      </section>
    </div>
  </section>
</template>

<style scoped>
.board-header, .board-actions, .board-issue, .board-card-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.board-header, .board-issue, .board-card-meta { justify-content: space-between; }
.board-header {
  padding: 18px 20px;
  background: #142237;
  border: 1px solid #2a405b;
  border-radius: 14px;
}
.board-header h1 { font-size: 26px; line-height: 1.2; margin: 0; color: #f4f8ff; }
.board-account, .board-card-meta { color: #b0c2d8; font-size: 13px; margin: 6px 0 0; overflow-wrap: anywhere; }
.board-counters { display: flex; flex-wrap: wrap; gap: 8px; }
.board-network, .board-queue, .board-conflicts, .board-pending {
  border-radius: 18px;
  padding: 5px 10px;
  font-size: 13px;
  background: #253853;
  color: #e5edf9;
}
.board-network.is-online { background: #163d38; color: #aff0d8; }
.board-pending, .board-conflicts.has-conflicts { background: #47321e; color: #ffdb9e; }
.board-columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-top: 16px; }
.board-column {
  min-width: 0;
  min-height: 172px;
  padding: 13px;
  border: 1px solid #293e58;
  background: #101d30;
  border-radius: 14px;
}
.board-column h2, .board-issues h2 { margin: 0 0 12px; font-size: 17px; }
.board-column h2 span { font-size: 13px; font-weight: 500; color: #aac0d9; margin-left: 5px; }
.board-column[data-status="in_progress"] { border-top: 3px solid #e4ad60; }
.board-column[data-status="done"] { border-top: 3px solid #65cfa6; }
.board-column[data-status="todo"] { border-top: 3px solid #6298ed; }
.board-card { padding: 13px; margin-bottom: 9px; background: #1a2b42; border: 1px solid #334a65; border-radius: 10px; }
.board-card h3, .board-issue h3 { font-size: 16px; margin: 0; overflow-wrap: anywhere; }
.board-card label { display: block; margin-top: 12px; font-size: 13px; }
.board-card select {
  appearance: auto;
  height: 40px;
  width: 100%;
  margin-top: 3px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid #446080;
  background: #101c2c;
  color: #eef4fb;
  color-scheme: dark;
}
.board-card select:disabled { opacity: .65; }
.board-empty { margin: 8px 0; color: #adbed3; font-size: 14px; }
.board-error, .board-issues { margin-top: 14px; padding: 14px; border: 1px solid #a47748; border-radius: 10px; background: #2a211e; }
.board-issue + .board-issue { margin-top: 12px; padding-top: 12px; border-top: 1px solid #785b43; }
.board-issue p { margin: 5px 0 0; color: #fae2c2; }
@media (max-width: 700px) {
  .board-header { padding: 14px; }
  .board-columns { grid-template-columns: minmax(0, 1fr); }
  .board-column { min-height: 72px; }
}
</style>
