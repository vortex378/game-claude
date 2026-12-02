import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so the same build works on the web and inside the iOS/Android app.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200, sourcemap: true },
  server: { host: true },
});
