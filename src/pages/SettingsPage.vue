<script setup>
import { ref } from 'vue';
import AppTabbar from '../components/AppTabbar.vue';
import { readDatabaseInfo } from '../services/database.js';
import '../css/persistence.css';

const info = ref(null);
const loading = ref(false);
const error = ref('');
const origin = window.location.origin;
const formatDate = value => value ? new Date(value).toLocaleString('uk-UA') : 'Ще немає';

async function refresh() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try { info.value = await readDatabaseInfo(); }
  catch { error.value = 'Не вдалося прочитати локальну базу. Спробуйте ще раз.'; }
  finally { loading.value = false; }
}
</script>

<template>
  <f7-page name="settings" class="tf3-page" @page:afterin="refresh">
    <f7-navbar title="Налаштування" back-link="Назад" back-link-url="/tasks/" />
    <template #fixed><AppTabbar active="tasks" /></template>
    <main class="tf3-container">
      <header class="tf3-hero">
        <p class="tf3-eyebrow">TASKFLOW · ДАНІ</p>
        <h1>Локальне сховище</h1>
        <p>Кількість записів прочитано безпосередньо з бази цього браузера.</p>
      </header>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="loading" role="status">Завантаження…</p>
      <template v-if="info">
        <section class="tf7-settings" aria-label="Збережені записи">
          <div class="tf7-stat">Завдання<strong data-count="tasks">{{ info.tasks }}</strong></div>
          <div class="tf7-stat">Проєкти<strong data-count="projects">{{ info.projects }}</strong></div>
        </section>
        <section class="tf5-panel tf7-info">
          <h2>Відомості про збереження</h2>
          <p>База: <strong>{{ info.name }}</strong>, версія {{ info.version }}.</p>
          <p>Адреса: {{ origin }}</p>
          <p>Початкові дані записано: {{ info.initialized ? 'так' : 'ні' }}.</p>
          <p>Останнє збереження: <time :datetime="info.lastSavedAt">{{ formatDate(info.lastSavedAt) }}</time></p>
          <p>Дані належать цьому браузеру та адресі сайту. Для резервної копії скористайтеся експортом JSON на сторінці завдань.</p>
          <p>Працюйте із завданнями в одній вкладці: автоматичної синхронізації між вкладками немає.</p>
        </section>
      </template>
      <div class="tf7-backup">
        <button class="tf5-btn" type="button" :disabled="loading" @click="refresh">Оновити дані</button>
        <f7-link href="/tasks/" class="tf5-btn">До завдань</f7-link>
      </div>
    </main>
  </f7-page>
</template>
