import { defineConfig } from "@playwright/test";
const port = Number(process.env.WEBHUB_TEST_PORT || 3100);
export default defineConfig({
  name: "chromium", testDir: "./tests/browser", fullyParallel: false, workers: 1,
  use: { baseURL: `http://127.0.0.1:${port}`, browserName: "chromium", reducedMotion: "reduce", trace: "retain-on-failure" },
  webServer: { env: { VERCEL_ENV: "preview", RESEND_API_KEY: "", EMAIL_FROM: "", EMAIL_TO: "", GHL_WEBHOOK_URL: "" }, command: `npm run start -- --hostname 127.0.0.1 --port ${port}`, url: `http://127.0.0.1:${port}`, reuseExistingServer: !process.env.CI, timeout: 30000 },
});
