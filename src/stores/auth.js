import { defineStore } from 'pinia';
import { api, session } from '../services/secureApi.js';

export const useAuthStore = defineStore('auth', {
  state: () => ({ user: null, ready: false, message: '' }),
  getters: { authenticated: state => Boolean(state.user) },
  actions: {
    reset(message = '') {
      session.clear();
      this.user = null;
      this.message = message;
      this.ready = true;
    },
    async restore() {
      this.ready = false;
      try {
        this.user = session.get() ? await api('/auth/me') : null;
      } catch (error) {
        if (error.status !== 401) throw error;
        this.reset('Сесію завершено. Увійдіть ще раз.');
      } finally {
        this.ready = true;
      }
    },
    async authenticate(mode, email, password) {
      const { token, user } = await api(`/auth/${mode}`, 'POST', { email, password });
      session.set(token);
      this.user = user;
      this.message = '';
    },
    async logout() {
      try {
        await api('/auth/logout', 'POST');
      } catch (error) {
        if (error.status !== 401) throw error;
        this.reset('Сесію завершено. Увійдіть ще раз.');
        return;
      }
      this.reset('Ви вийшли з акаунта.');
    },
  },
});
