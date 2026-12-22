import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // cli.ts: entrypoint (mock env chạy thủ công); self_check.ts: CI chạy
      // trực tiếp trên dist; index.ts: barrel re-export, không có logic.
      exclude: [
        'src/cli.ts',
        'src/**/self_check.ts',
        'src/**/index.ts',
      ],
      reporter: ['text', 'lcov'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
