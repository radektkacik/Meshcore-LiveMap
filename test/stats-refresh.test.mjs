import assert from "node:assert/strict";
import test from "node:test";
import { createStatsRefresh, statsFailure } from "../stats-refresh.mjs";

const ok = { status: 200, body: Buffer.from("{}") };

test("cold readers, scheduled and stale refreshes share one operation", async () => {
  for (const first of ["startup", "refresh", "cold"]) {
    const calls = [];
    const { refresh } = createStatsRefresh({ collect: async trigger => {
      calls.push(trigger);
      return ok;
    } });
    const results = await Promise.all([refresh(first), refresh("interval"), refresh(),
      ...Array.from({ length: 100 }, () => refresh("cold"))]);
    assert.deepEqual(calls, [first]);
    assert.ok(results.every(result => result === ok));
  }
});

test("demand-driven retries keep original status and body, cap at five minutes and reset", async () => {
  let time = 0;
  let calls = 0;
  const error = { status: 503, body: Buffer.from("offline"), contentType: "text/plain" };
  const { refresh } = createStatsRefresh({
    periodicMs: 0, random: () => 0, now: () => time,
    collect: () => ++calls === 8 ? ok : error,
  });
  for (const wait of [15, 30, 60, 120, 240, 300, 300]) {
    assert.equal(await refresh(), error);
    const before = calls;
    time += wait * 1000 - 1;
    assert.equal(await refresh("cold"), error);
    assert.equal(calls, before);
    time++;
  }
  assert.equal(await refresh(), ok);
  assert.equal(await refresh(), error);
  time += 15000;
  assert.equal(await refresh(), error);
  assert.equal(calls, 10);
});

test("worker errors allow recovery and a stopped coordinator makes no more attempts", async () => {
  let time = 0;
  let calls = 0;
  const coordinator = createStatsRefresh({
    now: () => time, random: () => 0, periodicMs: 300000,
    collect: () => {
      if (++calls === 1) throw new Error("worker terminated");
      return ok;
    },
  });
  assert.deepEqual(await coordinator.refresh(), statsFailure());
  time += 15000;
  assert.equal(await coordinator.refresh(), ok);
  coordinator.stop();
  await coordinator.refresh();
  assert.equal(calls, 2);
});

test("periodic mode retries after the deadline and does not retry after success", async t => {
  let time = 0;
  let timer;
  const calls = [];
  t.mock.method(globalThis, "setTimeout", (callback, ms) => {
    timer = { callback, ms, unref() {} };
    return timer;
  });
  const coordinator = createStatsRefresh({
    now: () => time, random: () => 0, periodicMs: 300000,
    collect(trigger) {
      calls.push(trigger);
      return calls.length === 1 ? statsFailure(true) : ok;
    },
  });
  await coordinator.refresh("startup");
  assert.equal(timer.ms, 15000);
  time = 14999;
  timer.callback();
  assert.equal(timer.ms, 1);
  time++;
  timer.callback();
  const last = timer;
  assert.equal(await coordinator.refresh("cold"), ok);
  assert.deepEqual(calls, ["startup", "retry"]);
  assert.equal(timer, last);
  coordinator.stop();
});
