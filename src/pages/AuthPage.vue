<script setup>
import { ref } from 'vue';
import { useAuthStore } from '../stores/auth.js';
import '../css/task-list.css';

const auth = useAuthStore();
const mode = ref('login');
const email = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');

function changeMode() {
  mode.value = mode.value === 'login' ? 'register' : 'login';
  error.value = '';
  password.value = '';
}

async function submit() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await auth.authenticate(mode.value, email.value, password.value);
  } catch (cause) {
    error.value = cause.message;
  } finally {
    password.value = '';
    busy.value = false;
  }
}
</script>

<template>
  <main class="tf3-container auth-container">
    <section class="tf5-panel auth-card" aria-labelledby="auth-title">
      <h1 id="auth-title">{{ mode === 'login' ? 'Вхід до TaskFlow' : 'Реєстрація в TaskFlow' }}</h1>
      <p class="auth-intro">Приватні проєкти та завдання</p>
      <p v-if="auth.message" class="auth-notice" role="status">{{ auth.message }}</p>
      <form @submit.prevent="submit" aria-label="Форма акаунта">
        <div class="tf5-control">
          <label for="auth-email">Електронна пошта</label>
          <input id="auth-email" v-model="email" type="email" autocomplete="username"
            maxlength="254" :disabled="busy" required>
        </div>
        <div class="tf5-control">
          <label for="auth-password">Пароль</label>
          <input id="auth-password" v-model="password" type="password" minlength="12" maxlength="128"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            :aria-describedby="mode === 'register' ? 'auth-password-tip' : undefined"
            :disabled="busy" required>
          <small v-if="mode === 'register'" id="auth-password-tip">Від 12 до 128 символів.</small>
        </div>
        <p v-if="error" class="auth-error" role="alert">{{ error }}</p>
        <div class="auth-buttons">
          <button class="tf5-btn tf5-btn--primary" :disabled="busy" type="submit">
            {{ busy ? 'Зачекайте…' : mode === 'login' ? 'Увійти' : 'Створити акаунт' }}
          </button>
          <button class="tf5-btn" :disabled="busy" type="button" @click="changeMode">
            {{ mode === 'login' ? 'Реєстрація' : 'Вже маю акаунт' }}
          </button>
        </div>
      </form>
    </section>
  </main>
</template>

<style scoped>
.auth-container { max-width: 530px; }
.auth-card { padding: 26px; }
.auth-card h1 { font-size: clamp(24px, 4vw, 30px); }
.auth-card form { display: grid; gap: 14px; }
.auth-intro, .tf5-control small { color: #bcd0e9; }
.auth-intro { margin-bottom: 20px; }
.auth-buttons { display: flex; flex-wrap: wrap; gap: 10px; }
.auth-notice, .auth-error { padding: 10px 12px; border-radius: 8px; margin: 0; }
.auth-notice { background: #203550; margin-bottom: 14px; }
.auth-error { background: #522734; color: #ffe0e7; }
</style>
