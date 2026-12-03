import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const pkg = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// De engine en het protocol worden rechtstreeks uit de broncode gebruikt (geen aparte build nodig).
// In ontwikkeling stuurt Vite /ws (WebSocket) en /api door naar de spelserver (poort 8080).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@catan-online/engine': pkg('../../packages/engine/src/index.ts'),
      '@catan-online/protocol': pkg('../../packages/protocol/src/index.ts'),
    },
  },
  server: {
    host: true,
    proxy: {
      '/ws': { target: `ws://localhost:${process.env.SERVER_PORT ?? 8080}`, ws: true },
      // Samenvatting van een kamer voor het welkomstscherm van een uitnodiging.
      '/api': `http://localhost:${process.env.SERVER_PORT ?? 8080}`,
    },
  },
});
