import { expect } from "@playwright/test";
import { test, sendPacket } from "./fixtures.js";

test("beta without perf has no diagnostic overlay", async ({ map }) => {
  await expect(map.locator("#perf-overlay")).toHaveCount(0);
  expect(await map.evaluate(() => Boolean(window.__perf))).toBe(false);
});

for (const animation of ["svg", "canvas"]) {
  test.describe(animation, () => {
    test.use({ animation, perf: true });
    test("beta perf counts a live route and archive separately", async ({ map, app }) => {
      const overlay = map.locator("#perf-overlay");
      await expect(overlay).toContainText(/live\s+0 \/ –/);
      sendPacket([...app.streams][0]);
      await expect(overlay).toContainText(/live\s+1 \/ [\d.]+/);
      await map.locator('[data-window-ms="300000"]').evaluate(button => button.click());
      await expect(overlay).toContainText("6C · ms");
      await expect(overlay).toContainText(/queue\s+\d+ \/ 1.5/);
      await expect(overlay).toContainText("live max / wait / HTTP / server");
      await expect(overlay).toContainText(/archive\s+1 \/ [\d.]+/);
      await expect(overlay).toContainText(/live\s+1 \/ [\d.]+/);
    });
  });
}
