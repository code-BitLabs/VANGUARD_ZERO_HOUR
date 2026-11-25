import { defineConfig } from 'vitest/config';
import path from 'path';

const alias = {
  '@': path.resolve(import.meta.dirname, '.'),
};

const JSDOM_TS_FILES = [
  'src/tests/rendering/adaptiveGraphicsAndLifecycle.test.ts',
  'src/tests/stages/auditStabilization.test.ts',
  'src/tests/rendering/performanceBudgets.test.ts',
  'src/tests/simulation/playerFeedbackRepairs.test.ts',
  'src/tests/lifecycle/stores.test.ts',
  'src/tests/physics/vaultTraversal.test.ts',
];

export default defineConfig({
  resolve: { alias },
  test: {
    globals: true,
    maxWorkers: 2,
    testTimeout: 12000,
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'node',
          environment: 'node',
          globals: true,
          setupFiles: ['src/tests/setup.ts'],
          include: ['src/tests/**/*.test.ts'],
          exclude: JSDOM_TS_FILES,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          globals: true,
          setupFiles: ['src/tests/setup.ts'],
          include: ['src/tests/**/*.test.tsx', ...JSDOM_TS_FILES],
        },
      },
    ],
  },
});
