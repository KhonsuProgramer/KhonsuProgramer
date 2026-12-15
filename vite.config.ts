import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' permite abrir el build desde file:// (Electron) y desde el WebView de Capacitor (Android).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
