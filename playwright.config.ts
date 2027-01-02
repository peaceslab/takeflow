import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3479";
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 9000 },
  workers: 1,
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL || undefined,
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command:
        "pnpm --filter takeflow-example-nextjs-integration exec next start -H 127.0.0.1 -p 3482",
      url: "http://127.0.0.1:3482",
    },
    { command: "node examples/serve.mjs", url: "http://127.0.0.1:3480" },
    {
      command: "pnpm --filter web start -p 3479",
      env: { TAKEFLOW_JOB_DIR: process.cwd() + "/test-results/jobs" },
      url: baseURL,
      reuseExistingServer: false,
    },
  ],
});
