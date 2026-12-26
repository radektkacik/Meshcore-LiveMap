import assert from "node:assert/strict";
import test from "node:test";
import { createWatchAlertSync } from "../src/watch-alert-sync.js";

const KEY_A = "a".repeat(64).toUpperCase();
const KEY_B = "b".repeat(64).toUpperCase();
const KEY_C = "c".repeat(64).toUpperCase();

test("watch alert sync stays local without an admin session", async () => {
  const posts = [];
  const changes = [];
  const sync = createWatchAlertSync({
    getJson: async () => ({ admin: false }),
    postJson: async (...args) => { posts.push(args); return { ok: true }; },
    getKeys: () => new Set([KEY_A]),
    onChange: (state) => changes.push(state),
  });
  assert.equal(await sync.init(), false);
  assert.equal(sync.isAdmin(), false);
  assert.equal(sync.isEnabled(), false);
  assert.equal(await sync.noteLocalChange(), false);
  assert.equal(posts.length, 0);
  assert.equal(changes.at(-1).admin, false);
});

test("watch alert sync imports local nodes once and then sends only changes", async () => {
  let local = new Set([KEY_B, KEY_A]);
  const posts = [];
  const status = { admin: true, enabled: true, initialized: false, keys: [] };
  const sync = createWatchAlertSync({
    getJson: async () => status,
    postJson: async (path, body) => {
      posts.push({ path, body });
      return { ok: true, enabled: true };
    },
    getKeys: () => local,
  });
  assert.equal(await sync.init(), true);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, "/api/watch-alerts");
  assert.deepEqual(posts[0].body.keys, [KEY_A, KEY_B]);
  assert.equal(sync.isAdmin(), true);
  assert.equal(sync.isEnabled(), true);

  await sync.noteLocalChange();
  assert.equal(posts.length, 1, "identical watchlist is not sent twice");

  local = new Set([KEY_A, KEY_B, KEY_C]);
  await sync.noteLocalChange();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].body.keys, [KEY_A, KEY_B, KEY_C]);
});

test("an initialized server list is exposed without overwriting the local list", async () => {
  let local = new Set([KEY_B]);
  const posts = [];
  const changes = [];
  const sync = createWatchAlertSync({
    getJson: async () => ({ admin: true, enabled: true, initialized: true, keys: [KEY_A] }),
    postJson: async (path, body) => { posts.push({ path, body }); return { ok: true, enabled: true }; },
    getKeys: () => local,
    onChange: (state) => changes.push(state),
  });
  await sync.init();
  assert.equal(posts.length, 0);
  assert.deepEqual(changes.at(-1).serverKeys, [KEY_A]);
  assert.equal(changes.at(-1).localChanged, false);
  local = new Set([KEY_C]);
  await sync.noteLocalChange();
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body.keys, [KEY_C]);
});

test("a local change made before session discovery is pushed after init", async () => {
  let local = new Set([KEY_A]);
  const posts = [];
  let resolveStatus;
  const statusPromise = new Promise((resolve) => { resolveStatus = resolve; });
  const sync = createWatchAlertSync({
    getJson: () => statusPromise,
    postJson: async (path, body) => { posts.push({ path, body }); return { ok: true, enabled: true }; },
    getKeys: () => local,
  });
  const initialized = sync.init();
  local = new Set([KEY_A, KEY_B]);
  const changed = sync.noteLocalChange();
  resolveStatus({ admin: true, enabled: true, initialized: true, keys: [KEY_C] });
  await Promise.all([initialized, changed]);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body.keys, [KEY_A, KEY_B]);
});

test("watch alert sync drops admin state after an unauthorized write", async () => {
  let local = new Set([KEY_A]);
  const errors = [];
  let posts = 0;
  const sync = createWatchAlertSync({
    getJson: async () => ({ admin: true, enabled: true, initialized: true, keys: [KEY_A] }),
    postJson: async () => {
      posts += 1;
      throw Object.assign(new Error("forbidden"), { status: 403 });
    },
    getKeys: () => local,
    onError: (error) => errors.push(error),
  });
  await sync.init();
  local = new Set([KEY_A, KEY_B]);
  assert.equal(await sync.noteLocalChange(), false);
  assert.equal(posts, 1);
  assert.equal(sync.isAdmin(), false);
  assert.equal(errors.length, 1);
});
