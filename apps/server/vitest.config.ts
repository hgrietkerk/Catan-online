import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@catan-online/engine': fileURLToPath(new URL('../../packages/engine/src/index.ts', import.meta.url)),
      '@catan-online/protocol': fileURLToPath(new URL('../../packages/protocol/src/index.ts', import.meta.url)),
    },
  },
});
