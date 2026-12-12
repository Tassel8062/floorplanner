import { defineConfig } from 'vite';

// Tauri expects a fixed dev port and a relative base so the built files load from disk.
export default defineConfig({
  base: './',
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'es2021', outDir: 'dist', emptyOutDir: true },
});
