import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.js";

const profiles = ["Pixel 7", "Galaxy S24", "iPhone SE", "iPhone 15 Pro"];

export default defineConfig({
  ...base,
  testMatch: "mobile.visual.js",
  outputDir: "../test-results/mobile",
  snapshotPathTemplate: "{testDir}/baseline/mobile/{projectName}/{arg}{ext}",
  projects: profiles.map(name => ({
    name: name.replaceAll(" ", "-"),
    use: { ...devices[name], browserName: devices[name].defaultBrowserType, colorScheme: "light" },
  })),
});
