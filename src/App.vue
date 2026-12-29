<template>
  <f7-app v-bind="appParams">
    <f7-view main url="/server-data/" class="safe-areas" />
  </f7-app>
</template>

<script setup>
import { onMounted, onUnmounted } from 'vue';
import routes from './routes.js';
import { useAuthStore } from './stores/auth.js';

const auth = useAuthStore();
const unauthorized = () => auth.reset('Сесію завершено. Увійдіть ще раз.');
onMounted(() => window.addEventListener('taskflow:unauthorized', unauthorized));
onUnmounted(() => window.removeEventListener('taskflow:unauthorized', unauthorized));

const appParams = {
  name: 'TaskFlow',
  id: 'com.taskflow.app',
  theme: 'auto',
  routes,
};
</script>
