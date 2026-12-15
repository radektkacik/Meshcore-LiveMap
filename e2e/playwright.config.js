import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  outputDir: "../test-results",
  snapshotPathTemplate: "{testDir}/baseline/{arg}{ext}",
  workers: 1,
  use: {
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    locale: "cs-CZ",
    timezoneId: "Europe/Prague",
    serviceWorkers: "block",
    screenshot: "only-on-failure",
  },
});
