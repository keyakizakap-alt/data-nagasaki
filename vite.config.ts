import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    // 2 ページ構成：写真の地形で読む版（index）と点群の版（point）
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        point: resolve(import.meta.dirname, 'point.html'), ink: resolve(import.meta.dirname, 'ink.html'),
      },
    },
  },
  worker: { format: 'es' },
  server: { host: true },
});
