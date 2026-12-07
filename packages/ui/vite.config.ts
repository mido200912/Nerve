import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: path.resolve(rootDir, '../core/dist/ui'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/__nerve': {
        target: 'http://127.0.0.1:4319',
        ws: true,
      },
      '/api': {
        target: 'http://127.0.0.1:4319',
      },
      '/mcp': {
        target: 'http://127.0.0.1:4319',
      },
    },
  },
});
