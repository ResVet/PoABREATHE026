import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    assetsInlineLimit: 2048,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        panitia: resolve(import.meta.dirname, 'panitia/index.html'),
        notFound: resolve(import.meta.dirname, '404.html'),
      },
    },
  },
});
