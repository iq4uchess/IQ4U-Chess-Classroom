import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/lastmove-repro.spec.js',
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120000,
  },
  timeout: 60000,
  retries: 0,
  workers: 1,
  projects: [
    {
      name: 'repro',
      use: {
        headless: true,
        trace: 'off',
        screenshot: 'only-on-failure',
        console: 'errors-only',
      },
    },
  ],
});
