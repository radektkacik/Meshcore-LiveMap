import { expect } from "@playwright/test";
import { test } from "./fixtures.js";

test.use({ animation: "svg" });

test("resolver handles overlapping live routes and reuses warm entries", async ({ map, app }) => {
  const size = 24;
  const requests = [];
  let limited = 0;
  await map.route("**/beta/api/resolve-hops?*", async route => {
    const hops = new URL(route.request().url()).searchParams.get("hops").split(",");
    requests.push(hops);
    const resolved = Object.fromEntries(hops.map(prefix => [prefix, {
      candidates: [{ pubkey: prefix.repeat(16), name: prefix,
        lat: 50, lon: prefix === "AA11" ? 14 : 15 + parseInt(prefix.slice(2), 16) / 100 }],
    }]));
    await route.fulfill({ json: { resolved } });
  });
  map.on("response", response => {
    if (response.url().includes("/api/resolve-hops?") && response.status() === 429) limited++;
  });

  for (const round of [1, 2]) {
    const events = Array.from({ length: size }, (_, i) => {
      const prefix = (0xbb00 + i).toString(16).toUpperCase();
      const packet = {
        hash: (0xabcdef00 + round * size + i).toString(16).toUpperCase(),
        payload_type: 2, path_json: JSON.stringify(["AA11", prefix]), observer_id: "TEST",
      };
      return "event: packet\ndata: " + JSON.stringify(packet) + "\n\n";
    });
    const before = requests.length;
    const start = performance.now();
    const [stream] = app.streams;
    stream.write(events.join(""));
    await map.waitForFunction(count =>
      [...document.querySelectorAll(".route-svg-path")].filter(path => path.getAttribute("d")?.includes("L")).length >= count,
    round * size);
    const calls = requests.length - before;
    console.log("burst", { round, calls, limited, ms: Math.round(performance.now() - start) });
    expect(requests.flat()).toHaveLength(size + 1);
    expect(new Set(requests.flat()).size).toBe(size + 1);
    expect(calls).toBe(round === 1 ? 1 : 0);
  }
});
