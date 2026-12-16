// Run from the repository root. No live HTTP or persistent databases.
// Compare the deployed 6A source to the working tree with diagnostics off/on.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "mesh-diagnostics-"));
const baseline = "d021f0a";
const nodes = Array.from({ length: 1000 }, (_, i) => ({
  public_key: i.toString(16).padStart(64, "0"), role: "repeater", usefulness_score: i / 1000,
}));
const epoch = Date.UTC(2026, 11, 1);
const oldFetch = globalThis.fetch;
const oldLog = console.log;
const groups = [];

async function setup(name, enabled, original = false) {
  const dir = mkdtempSync(join(root, name));
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  const files = ["node-metrics.mjs", "sqlite-store.mjs", "stats-diagnostics.mjs", "stats-refresh.mjs",
    "upstream-handler.mjs", "src/hop-resolver.js", "src/perf.js", "src/route-utils.js", "src/los.js"];
  if (!original) files.push("resolver-diagnostics.mjs", "src/resolver-perf.js");
  for (const file of files) {
    const target = join(dir, file.replace("src/", ""));
    if (original) writeFileSync(target, execFileSync("git", ["show", baseline + ":" + file]));
    else copyFileSync(file, target);
  }
  process.env.PUBLIC_BASE_URL = "https://example.invalid/beta/";
  process.env.STATS_DIAGNOSTICS = enabled ? "1" : "0";
  const load = file => import(pathToFileURL(join(dir, file)));
  const { startTiming } = await load("stats-diagnostics.mjs");
  const { createNodeMetricsStore } = await load("node-metrics.mjs");
  const { createUpstreamHandler } = await load("upstream-handler.mjs");
  const { createHopResolver } = await load("hop-resolver.js");
  const { createRouteMetrics } = await load("perf.js");
  const store = createNodeMetricsStore(":memory:");
  const handle = createUpstreamHandler({ upstream: "https://example.invalid", upstreamTimeoutMs: 5000,
    resolveCacheSet() {}, resolveCacheGet: () => null });
  const routes = createRouteMetrics(new EventTarget(), fn => fn());
  const state = { prefixCache: new Map(), prefixCacheAt: new Map() };
  const headers = new Headers(enabled ? { "Server-Timing":
    "cache;dur=0.1, queue;dur=1, headers;dur=88, body;dur=2, waitAll;dur=91, merge;dur=1, serialize;dur=1, total;dur=93" } : {});
  const payload = { resolved: { AA: {} } };
  const getResponse = async () => ({ ok: true, headers, json: async () => payload });
  const client = createHopResolver(state, getResponse, { routes, hit() {} });
  const plainClient = createHopResolver(state, getResponse, { routes: null, hit() {} });
  const response = Object.assign(new EventEmitter(), {
    setHeader() {}, writeHead() {}, end() {},
  });
  const cached = new URL("https://example.invalid/api/resolve-hops?hops=AA");
  await handle({}, response, cached, {});
  let serial = 0;
  let cycle = 0;
  return { name, store,
    nodes() {
      const now = epoch + cycle++ * 900000;
      const timing = enabled ? startTiming("node-collection") : undefined;
      const count = store.recordNodes(nodes, now, timing);
      assert.equal(count, nodes.length);
      timing?.finish();
    },
    cache: () => handle({}, response, cached, {}),
    miss: () => handle({}, response, new URL("https://example.invalid/api/resolve-hops?hops=" + (++serial).toString(16)), {}),
    async plainClient() {
      state.prefixCache.clear();
      await plainClient(["AA"], { archive: true });
    },
    async clientPerf() {
      state.prefixCache.clear();
      const token = routes.start();
      await client(["AA"], { archive: true, token });
      routes.presented("archive", token, () => true);
    },
    overlay: () => routes.lines(),
  };
}

try {
  // Synthetic upstream. Include JSON encoding of diagnostic events, exclude terminal I/O.
  console.log = () => {};
  globalThis.fetch = async url => {
    const key = new URL(url).searchParams.get("hops").toUpperCase();
    const body = Buffer.from(JSON.stringify({ resolved: { [key]: {} } }));
    return { ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => body };
  };
  groups.push(await setup("6A", false, true), await setup("off", false), await setup("on", true));
  for (const [metric, count] of Object.entries({ nodes: 2, cache: 2000, miss: 500, plainClient: 1000, clientPerf: 1000, overlay: 10 })) {
    const results = groups.map(() => []);
    for (let round = 0; round < 18; round++) {
      for (let offset = 0; offset < groups.length; offset++) {
        const index = (round + offset) % groups.length;
        const run = groups[index][metric];
        const start = performance.now();
        for (let i = 0; i < count; i++) await run();
        if (round >= 3) results[index].push((performance.now() - start) * 1000 / count);
      }
    }
    const medians = results.map(values => values.sort((a, b) => a - b)[7]);
    oldLog(metric, "us/op (6A, server off, server on)", ...medians.map(v => v.toFixed(2)),
      "delta on-6A", (medians[2] - medians[0]).toFixed(2));
  }
} finally {
  globalThis.fetch = oldFetch;
  console.log = oldLog;
  for (const group of groups) group.store.close();
  rmSync(root, { recursive: true, force: true });
}
