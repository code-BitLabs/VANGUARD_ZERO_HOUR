import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const FALLBACK_HEADLESS_SHELL =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const FALLBACK_CHROME = '/usr/bin/google-chrome';

const resolvedExecutablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(FALLBACK_CHROME) ? FALLBACK_CHROME : undefined) ||
  (fs.existsSync(FALLBACK_HEADLESS_SHELL) ? FALLBACK_HEADLESS_SHELL : undefined);

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    trace: 'retain-on-failure',
    launchOptions: {
      ...(resolvedExecutablePath ? { executablePath: resolvedExecutablePath } : {}),
      args: [
        '--no-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: 'bun run preview -- --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    // Never reuse a running preview server. After `bun run build` rewrites dist/, a reused server
    // keeps serving the previous chunk graph, and Playwright fails with mismatched/stale assets.
    // That produced 4/9, 9/9 and 6/9 on consecutive runs of an unchanged tree.
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
