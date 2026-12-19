import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient } from "../src/api-client.js";
import { createFeatureNotices } from "../src/feature-notices.js";
import { createSettings, keys } from "../src/settings.js";

test("existing preferences and seen notices survive reload, including a shared panel indicator", () => {
  const saved = new Map([
    ["meshcoreAnimateRoutes", "false"],
    ["meshcoreEraseLiveRoutes", "true"],
    ["meshcore.usefulnessChangeSeen", "1"],
  ]);
  const store = createSettings({
    getItem: (key) => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
  });
  assert.equal(store.flag(keys.animateRoutes, true), false);
  assert.equal(store.flag(keys.eraseRoutes), true);
  store.set(keys.animateRoutes, true);
  assert.equal(saved.get("meshcoreAnimateRoutes"), "true");

  const register = createFeatureNotices(store);
  const panel = {}, first = {}, second = {}, seen = {};
  const useFirst = register("first", panel, first);
  const useSecond = register("second", panel, second);
  register("meshcore.usefulnessChangeSeen", panel, seen);
  assert.equal(seen.hidden, true);
  useFirst();
  useFirst();
  assert.equal(first.hidden, true);
  assert.equal(panel.hidden, false);
  assert.equal(second.hidden, false);
  useSecond();
  assert.equal(panel.hidden, true);
  const reloaded = {};
  createFeatureNotices(store)("second", reloaded);
  assert.equal(reloaded.hidden, true);
});

test("a notice key registered for dynamically rendered controls hides all its dots", () => {
  const saved = new Map();
  const store = createSettings({
    getItem: (key) => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
  });
  const register = createFeatureNotices(store);
  const opener = {}, link = {};
  register("dynamic-notice", opener);
  const markSeen = register("dynamic-notice", link);
  assert.equal(opener.hidden, false);
  assert.equal(link.hidden, false);
  markSeen();
  assert.equal(opener.hidden, true);
  assert.equal(link.hidden, true);
  assert.equal(saved.get("dynamic-notice"), "1");
  const reloaded = {};
  register("dynamic-notice", reloaded);
  assert.equal(reloaded.hidden, true);
});

test("unavailable browser storage does not prevent using settings and notices", () => {
  const blocked = () => { throw new Error("storage disabled"); };
  for (const storage of [null, { getItem: blocked, setItem: blocked, removeItem: blocked }]) {
    const store = createSettings(storage);
    assert.equal(store.flag(keys.animateRoutes, true), true);
    assert.equal(store.flag(keys.eraseRoutes), false);
    assert.equal(store.set(keys.theme, "dark"), false);
    store.remove(keys.activitySize);
    const dot = {};
    const markSeen = createFeatureNotices(store)("test", dot);
    assert.equal(dot.hidden, false);
    markSeen();
    assert.equal(dot.hidden, true);
  }
});

test("API client preserves independent responses, freshness headers and resolver backoff", async (t) => {
  const pending = new Map();
  t.mock.method(globalThis, "fetch", (url, options) => new Promise((resolve) => {
    pending.set(url, { resolve, options });
  }));
  const api = createApiClient((path) => `/beta${path}`);
  const nodes = api.getJsonWithResponse("/api/nodes");
  const stats = api.getJson("/api/stats");
  const resolver = api.getResponse("/api/resolve-hops");
  const first = pending.get("/beta/api/nodes");
  assert.notEqual(first.options.signal, pending.get("/beta/api/stats").options.signal);
  pending.get("/beta/api/stats").resolve(Response.json({ count: 4 }));
  assert.deepEqual(await stats, { count: 4 });
  pending.get("/beta/api/resolve-hops").resolve(new Response(null, { status: 429, headers: { "Retry-After": "9" } }));
  assert.equal((await resolver).headers.get("Retry-After"), "9");
  first.resolve(Response.json({ nodes: [] }, { headers: { "X-Data-Stale": "1" } }));
  const result = await nodes;
  assert.equal(result.response.headers.get("X-Data-Stale"), "1");
  assert.deepEqual(result.data, { nodes: [] });
});

test("comment POST verifies write configuration and preserves server error text", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options });
    if (url === "/beta/api/security/config") return Response.json({ enabled: false });
    return Response.json({ error: "Limit komentářů" }, { status: 429 });
  });
  const api = createApiClient((path) => `/beta${path}`);
  await assert.rejects(api.postJson("/api/comments", { text: "test" }), { status: 429, message: "Limit komentářů" });
  assert.deepEqual(requests.map(({ url }) => url), ["/beta/api/security/config", "/beta/api/comments"]);
  const { options } = requests[1];
  assert.equal(options.method, "POST");
  assert.equal(options.headers.get("Content-Type"), "application/json");
  assert.deepEqual(JSON.parse(options.body), { text: "test" });
});
