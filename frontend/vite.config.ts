import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
/// <reference types="vitest/config" />
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    test: {environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], include: ['src/test/**/*.test.tsx']},
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client'],
    },
    server: {
      // The API (python -m uvicorn api.main:app --port 8000) under /api, so local dev needs no CORS.
      proxy: {'/api': {target: 'http://localhost:8000', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/api/, '')}},
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
