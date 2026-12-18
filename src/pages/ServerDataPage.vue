<script setup>
import { onMounted, ref } from 'vue';
import AuthPage from './AuthPage.vue';
import SecureWorkspace from './SecureWorkspace.vue';
import { useAuthStore } from '../stores/auth.js';

const auth = useAuthStore();
const error = ref('');

async function restore() {
  error.value = '';
  try {
    await auth.restore();
  } catch (cause) {
    error.value = cause.message;
  }
}

onMounted(restore);
</script>

<template>
  <f7-page name="server-data" class="tf3-page">
    <f7-navbar title="Серверні дані">
      <f7-nav-right><f7-link href="/">Локальна панель</f7-link></f7-nav-right>
    </f7-navbar>
    <main v-if="!auth.ready" class="tf3-container">
      <p role="status">Перевіряємо сесію…</p>
    </main>
    <main v-else-if="error" class="tf3-container">
      <section class="tf5-panel">
        <p role="alert">{{ error }}</p>
        <button class="tf5-btn" type="button" @click="restore">Повторити перевірку сесії</button>
      </section>
    </main>
    <SecureWorkspace v-else-if="auth.authenticated" :key="auth.user.id" />
    <AuthPage v-else />
  </f7-page>
</template>
