import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";
dotenv.config();

export default defineConfig({
  testDir: "./tests/bugs",
  testMatch: /.*\.spec\.js/,
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 120000,
  },
  timeout: 180000,
  expect: { timeout: 20000 },
  retries: 0,
  workers: 1,
  projects: [
    {
      name: "bugs",
      use: {
        headless: true,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        video: "off",
        console: "errors-only",
      },
    },
  ],
});
