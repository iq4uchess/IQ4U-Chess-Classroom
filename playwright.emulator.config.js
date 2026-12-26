import { defineConfig } from "@playwright/test";

export default defineConfig({
  outputDir: process.env.E2E_ARTIFACT_DIR || "test-results",
  testDir: "./tests",
  testMatch: process.env.E2E_TEST_FILES
    ? process.env.E2E_TEST_FILES.split(",").map((file) => file.trim()).filter(Boolean)
    : ["emulator-e2e.spec.js", "draw-sync-e2e.spec.js"],
  ...(process.env.E2E_GREP ? { grep: new RegExp(process.env.E2E_GREP) } : {}),
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:5174",
    headless: true,
    viewport: { width: 1366, height: 860 },
    trace: "retain-on-failure"
  },
  webServer: {
    command: `"${process.execPath}" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort`,
    url: "http://127.0.0.1:5174",
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      ...process.env,
      VITE_USE_FIREBASE_EMULATOR: "true",
      VITE_FUNCTIONS_REGION: "asia-southeast1"
    }
  }
});
