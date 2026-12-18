import { test as base, expect } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, preview } from "vite";

const now = new Date("2026-06-15T12:00:00Z");
const nodes = [
  { name: "Test Alfa", public_key: "AA11".repeat(16), lat: 50.08, lon: 14.43, role: "repeater",
    relay_count_24h: 12, advert_count_24h: 2,
    health: { batteryMv: 4120, temperatureC: 23, firmware: "TEST-1.2" } },
  { name: "Test Beta", public_key: "BB22".repeat(16), lat: 49.98, lon: 14.92, role: "companion",
    relay_count_24h: 4, advert_count_24h: 0 },
].map(node => ({ ...node, last_seen: now.toISOString(), hash_size: 2 }));

const packet = {
  id: 1, hash: "ABCDEF01", payload_type: 2, timestamp: now.toISOString(),
  path_json: '["AA11","BB22"]', resolved_path: nodes.map(node => node.public_key),
  observer_id: "TEST", snr: 7,
};
const responses = {
  nodes: { nodes },
  stats: { totalNodes: 2, packetsLastHour: 123, packetsLast24h: 456 },
  packets: { packets: [packet] },
  history: { packets: [packet] },
  recent: { packets: [] },
  observers: { observers: [] },
  "photos/nodes": { nodes: [] },
  "resolve-hops": { resolved: Object.fromEntries(nodes.map(node =>
    [node.public_key.slice(0, 4), { candidates: [node] }])) },
};

export const test = base.extend({
  markerPreview: [false, { option: true, scope: "worker" }],
  app: [async ({ markerPreview }, use) => {
    const outDir = await mkdtemp(join(tmpdir(), "meshcore-browser-"));
    const streams = new Set();
    let server;
    try {
      process.env.VITE_BETA = "1";
      const config = {
        base: "/beta/", envFile: false, logLevel: "error", build: { outDir },
        define: { "import.meta.env.VITE_MARKER_PREVIEW": JSON.stringify(markerPreview ? "1" : "0") },
      };
      await build(config);
      server = await preview({
        ...config, configFile: false, preview: { host: "127.0.0.1", port: 0 },
        plugins: [{
          name: "synthetic-api",
          configurePreviewServer({ middlewares }) {
            middlewares.use((req, res, next) => {
              const { pathname, searchParams } = new URL(req.url, "http://localhost");
              if (pathname.startsWith("/beta/api/")) {
                if (pathname === "/beta/api/resolve-hops") res.setHeader("Server-Timing", "queue;dur=1.5, total;dur=4");
                res.setHeader("Content-Type", "application/json");
                const data = responses[pathname.slice("/beta/api/".length)] ?? {};
                return res.end(JSON.stringify(pathname === "/beta/api/history" && searchParams.has("until")
                  ? { ...data, until: Number(searchParams.get("until")) } : data));
              }
              if (pathname !== "/beta/events/packets") return next();
              res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
              streams.add(res);
              res.on("close", () => streams.delete(res));
              res.write('retry: 1000\nevent: status\ndata: {"connected":true,"viewers":7}\n\n');
            });
          },
        }],
      });
      await use({ origin: "http://127.0.0.1:" + server.httpServer.address().port, streams });
    } finally {
      for (const stream of streams) stream.end();
      await server?.close();
      await rm(outDir, { recursive: true, force: true });
    }
  }, { scope: "worker" }],

  animation: ["canvas", { option: true }],
  previewMode: ["0", { option: true }],
  perf: [false, { option: true }],
  map: async ({ app, page, animation, previewMode, perf }, use) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install({ time: now });
    await page.route("**/*", route => {
      if (new URL(route.request().url()).origin === app.origin) return route.continue();
      if (route.request().resourceType() === "image") {
        return route.fulfill({ contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e1eadf" stroke="#bfd3cc"/></svg>' });
      }
      return route.abort();
    });
    await page.goto(app.origin + "/beta/?anim=" + animation + "&preview=" + previewMode + "&base=osm" + (perf ? "&perf" : ""));
    await expect(page.locator("#packet-rate")).toHaveText("123");
    await expect(page.locator("#connection-dot")).toHaveClass(/online/);
    await use(page);
    expect(errors).toEqual([]);
  },
});

export function sendPacket(stream) {
  stream.write("event: packet\ndata: " + JSON.stringify({ ...packet, hash: "ABCDEF02", id: 2 }) + "\n\n");
}
