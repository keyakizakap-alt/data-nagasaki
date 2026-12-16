import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    // 写真の地形で読む版（index）、点群の版（point）、墨の版（ink）、ちゃんぽんの作品（noodle）
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        point: resolve(import.meta.dirname, 'point.html'),
        ink: resolve(import.meta.dirname, 'ink.html'),
        noodle: resolve(import.meta.dirname, 'noodle.html'),
      },
    },
  },
  worker: { format: 'es' },
  server: { host: true },
});
