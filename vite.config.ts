import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // base relativa: el bundle tambien se sirve desde rutas no-raiz
  base: './',
  build: { outDir: 'dist', sourcemap: false },
  // En desarrollo la Function local se sirve por el mismo origen que la web
  // (sin CORS): /api → localhost:7071.
  server: {
    proxy: { '/api': { target: 'http://localhost:7071', changeOrigin: true } },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
