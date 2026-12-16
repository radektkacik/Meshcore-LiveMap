import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

test("production resolver sends no beta timing even with the diagnostics flag", async t => {
  const prior = { ...process.env };
  process.env.STATS_DIAGNOSTICS = "1";
  process.env.PUBLIC_BASE_URL = "https://example.invalid/";
  t.after(() => {
    for (const key of ["STATS_DIAGNOSTICS", "PUBLIC_BASE_URL"]) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
  const { createUpstreamHandler } = await import("../upstream-handler.mjs");
  const handle = createUpstreamHandler({ upstream: "https://example.invalid", upstreamTimeoutMs: 2000, resolveCacheSet() {} });
  t.mock.method(globalThis, "fetch", async () => Response.json({ resolved: {} }));
  const logs = t.mock.method(console, "info", () => {});
  const headers = {};
  const response = Object.assign(new EventEmitter(), {
    setHeader(key, value) { headers[key] = value; },
    writeHead(status, values) { Object.assign(headers, values); },
    end(body) { this.body = JSON.parse(body); },
  });
  await handle({}, response, new URL("https://example.invalid/api/resolve-hops?hops=AB"), {});
  assert.equal(headers["Server-Timing"], undefined);
  assert.equal(headers["X-Data-Partial"], "1");
  assert.deepEqual(response.body, { resolved: {} });
  assert.equal(logs.mock.callCount(), 0);
});
