<script setup>
import { onMounted, ref, watch } from 'vue';
import AuthPage from './AuthPage.vue';
import KanbanPage from './KanbanPage.vue';
import SecureWorkspace from './SecureWorkspace.vue';
import { useAuthStore } from '../stores/auth.js';

const auth = useAuthStore();
const error = ref('');
const view = ref('board');
watch(() => auth.user?.id, () => { view.value = 'board'; });

async function restore() {
  error.value = '';
  try {
    await auth.restore();
  } catch (cause) {
    error.value = navigator.onLine ? cause.message : 'Для перевірки сесії потрібне з’єднання.';
  }
}

onMounted(restore);
</script>

<template>
  <f7-page name="server-data" class="tf3-page">
    <f7-navbar title="TaskFlow">
      <f7-nav-right><f7-link href="/">Локальна панель</f7-link></f7-nav-right>
    </f7-navbar>
    <main v-if="!auth.ready" class="tf3-container">
      <p role="status">Перевіряємо сесію…</p>
    </main>
    <main v-else-if="error" class="tf3-container">
      <section class="tf5-panel">
        <p role="alert">{{ error }}</p>
        <button class="tf5-btn" type="button" @click="restore">Повторити</button>
      </section>
    </main>
    <template v-else-if="auth.authenticated">
      <nav class="tf3-container workspace-nav" aria-label="Робочий простір">
        <button class="tf5-btn" :class="{ 'tf5-btn--primary': view === 'board' }" type="button"
          :aria-pressed="view === 'board'" @click="view = 'board'">Дошка</button>
        <button class="tf5-btn" :class="{ 'tf5-btn--primary': view === 'records' }" type="button"
          :aria-pressed="view === 'records'" @click="view = 'records'">Завдання і проєкти</button>
      </nav>
      <main v-if="view === 'board'" class="tf3-container workspace-board">
        <KanbanPage :key="auth.user.id" :owner="auth.user.id" />
      </main>
      <SecureWorkspace v-else :key="auth.user.id" />
    </template>
    <AuthPage v-else />
  </f7-page>
</template>

<style scoped>
.workspace-nav { display: flex; gap: 8px; padding-bottom: 10px; }
.workspace-board { padding-top: 0; }
</style>
