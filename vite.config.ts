import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  base: './', // works in any folder, so GitHub Pages can serve it from /<repository>/
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  json: { stringify: true },
  optimizeDeps: { exclude: ['lucide-react'] },
  build: { outDir: 'docs', emptyOutDir: true, chunkSizeWarningLimit: 2500 },
});
