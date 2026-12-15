import { defineConfig } from "@playwright/test";

// The built widget in a real browser. Everything it would fetch is answered by the test, so this
// needs no server, no network and no key. Run `npm run build` first.
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  globalSetup: "./tests/e2e/build-fake-call.ts",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    browserName: "chromium",
    // The full browser: Playwright's default headless shell has no microphone.
    channel: "chromium",
    locale: "en-GB",
    launchOptions: { args: ["--use-fake-device-for-media-stream"] },
  },
});
