import { defineConfig, mergeConfig } from 'vite';
import vueDevTools from 'vite-plugin-vue-devtools';
import base from '../vite.config.js';

export default mergeConfig(base, defineConfig({ plugins: [vueDevTools()] }));
