import assert from "node:assert/strict";
import test from "node:test";
import { createNodeRoutes } from "../node-routes.mjs";

function createRoutes(runtime = {}) {
  const calls = [];
  const routes = createNodeRoutes({
    packetStore: {
      linkAnalytics(from, to, since, until) {
        calls.push({ from, to, since, until });
        return {
          observations: 6,
          uniqueHashes: 5,
          directions: { forward: 4, backward: 2 },
          snr: { samples: 6, median: 6, variance: 2, stdDev: Math.sqrt(2), mean: 6, min: 2, max: 9 },
          firstAt: since + 1000,
          lastAt: until - 1000,
        };
      },
      nodeActivity(key, since, until) {
        calls.push({ key, since, until });
        return {
          observations: 4,
          uniqueHashes: 3,
          observers: 2,
          adverts: 1,
          snr: { samples: 2, avg: 6, min: 4, max: 8 },
          firstAt: since + 1000,
          lastAt: until - 1000,
        };
      },
      oldest: () => 1_000,
    },
    checkNodeHistory: () => true,
    sendJson(response, status, payload) {
      response.writeHead(status);
      response.end(JSON.stringify(payload));
    },
    ...runtime,
  }, () => true);
  return { routes, calls };
}

test("node activity validates the key and clamps the requested window", async () => {
  const { routes, calls } = createRoutes();
  const key = "a".repeat(64);
  let body;
  await routes["/api/node-activity"]({ method: "GET" }, {
    writeHead(status) { assert.equal(status, 200); return this; },
    end(value) { body = JSON.parse(value); },
  }, new URL(`https://example.invalid/api/node-activity?key=${key}&days=99`));
  assert.equal(body.days, 30);
  assert.equal(body.key, key);
  assert.equal(body.activity.observations, 4);
  assert.equal(calls[0].key, key);
  assert.equal(calls[0].until - calls[0].since, 30 * 86_400_000);

  let status;
  await routes["/api/node-activity"]({ method: "GET" }, {
    writeHead(code) { status = code; return this; },
    end() {},
  }, new URL("https://example.invalid/api/node-activity?key=short"));
  assert.equal(status, 400);
});

test("link analytics validates both nodes and clamps the window", async () => {
  const { routes, calls } = createRoutes();
  const from = "a".repeat(64);
  const to = "b".repeat(64);
  let body;
  await routes["/api/link-analytics"]({ method: "GET" }, {
    writeHead(status) { assert.equal(status, 200); return this; },
    end(value) { body = JSON.parse(value); },
  }, new URL(`https://example.invalid/api/link-analytics?from=${from}&to=${to}&days=99`));
  assert.equal(body.days, 30);
  assert.equal(body.directions.forward, 4);
  assert.equal(body.snr.median, 6);
  assert.equal(calls.at(-1).from, from);
  assert.equal(calls.at(-1).to, to);
  assert.equal(calls.at(-1).until - calls.at(-1).since, 30 * 86_400_000);

  let status;
  await routes["/api/link-analytics"]({ method: "GET" }, {
    writeHead(code) { status = code; return this; },
    end() {},
  }, new URL(`https://example.invalid/api/link-analytics?from=${from}&to=${from}`));
  assert.equal(status, 400);
});

test("node activity rejects unsupported methods", async () => {
  const { routes } = createRoutes();
  let status;
  await routes["/api/node-activity"]({ method: "POST" }, {
    writeHead(code) { status = code; return this; },
    end() {},
  }, new URL("https://example.invalid/api/node-activity"));
  assert.equal(status, 405);
});
