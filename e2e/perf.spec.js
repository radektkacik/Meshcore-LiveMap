import { expect } from "@playwright/test";
import { test, sendPacket } from "./fixtures.js";

for (const animation of ["svg", "canvas"]) {
  test.describe(animation, () => {
    test.use({ animation, perf: true });
    test("beta perf counts a live route and archive separately", async ({ map, app }) => {
      const overlay = map.locator("#perf-overlay");
      await expect(overlay).toContainText(/live\s+0 \/ –/);
      sendPacket([...app.streams][0]);
      await expect(overlay).toContainText(/live\s+1 \/ [\d.]+/);
      await map.locator('[data-window-ms="300000"]').evaluate(button => button.click());
      await expect(overlay).toContainText(/archive\s+1 \/ [\d.]+/);
      await expect(overlay).toContainText(/live\s+1 \/ [\d.]+/);
    });
  });
}
