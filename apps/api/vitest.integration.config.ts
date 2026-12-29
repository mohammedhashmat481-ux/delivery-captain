import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.integration.spec.ts'],
    exclude: ['src/**/*.pg.integration.spec.ts', 'node_modules', 'dist'],
    environment: 'node',
    testTimeout: 15000,
  },
});
