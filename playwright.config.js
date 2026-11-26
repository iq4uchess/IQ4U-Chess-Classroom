import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
dotenv.config();

export default defineConfig({
  testDir: './tests',
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120000,
  },
  timeout: 60000,
  retries: 1,
  workers: 1,
  projects: [
    {
      name: 'setup',
      testMatch: /.*\.setup\.js/,
      use: {
        baseURL: 'http://localhost:5173',
      },
    },
    {
      name: 'playwright-tests',
      testMatch: /.*\.spec\.js/,
      use: {
        baseURL: 'http://localhost:5173',
        storageState: 'playwright/.auth/user.json',
        headless: true,
        trace: 'off',
        screenshot: 'only-on-failure',
        video: 'off',
        console: 'errors-only',
      },
      dependencies: ['setup'],
    },
  ],
});
