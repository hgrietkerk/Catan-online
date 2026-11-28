import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// De engine wordt rechtstreeks uit de broncode gebruikt (geen aparte build nodig).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@catan-online/engine': fileURLToPath(new URL('../../packages/engine/src/index.ts', import.meta.url)),
    },
  },
  server: { host: true },
});
