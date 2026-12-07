import assert from "node:assert/strict";
import test from "node:test";
import {
  HEAVY_ROUTE_ANIMATION_FPS,
  HEAVY_ROUTE_COUNT,
  NORMAL_ROUTE_ANIMATION_FPS,
  createPacketLaserBuffer,
  planRouteLaser,
  routeAnimationFps,
  routeLaserFrame,
} from "../src/route-animation.js";

test("canvas route animation uses the normal frame rate below heavy load", () => {
  assert.equal(routeAnimationFps(0), NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(119), NORMAL_ROUTE_ANIMATION_FPS);
});

test("canvas route animation lowers the frame rate at heavy route counts", () => {
  assert.equal(HEAVY_ROUTE_COUNT, 120);
  assert.ok(HEAVY_ROUTE_ANIMATION_FPS < NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(120), HEAVY_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(350), HEAVY_ROUTE_ANIMATION_FPS);
});

test("invalid route counts keep the normal frame rate", () => {
  assert.equal(routeAnimationFps(Number.NaN), NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(-1), NORMAL_ROUTE_ANIMATION_FPS);
});

test("laser crosses the next hop with a continuous trail and fades only at the end", () => {
  const points = [{ lat: 50, lon: 14 }, { lat: 50, lon: 15 }, { lat: 51, lon: 15 }];
  const plan = planRouteLaser(points, 1000);
  const [run] = plan.runs;
  const crossing = run.startedAt + run.travelMs * run.distances[1] / run.length;
  const first = routeLaserFrame(plan, crossing - 10);
  const second = routeLaserFrame(plan, crossing + 10);
  assert.equal(first.opacity, 1);
  assert.equal(second.opacity, 1);
  assert.ok(first.locations.at(-1)[1] < 15);
  assert.deepEqual(second.locations[1], [50, 15]);
  assert.ok(second.locations.at(-1)[0] > 50);
  assert.ok(routeLaserFrame(plan, run.startedAt + run.travelMs + 50).opacity < 1);
  assert.equal(routeLaserFrame(plan, 999), null);
  assert.equal(routeLaserFrame(plan, plan.endsAt), null);
});

test("laser leaves gaps dark and resumes at the next known hop", () => {
  const points = [
    { lat: 50, lon: 14 },
    { lat: 50.1, lon: 14 },
    { lat: 50.2, lon: 14, breakBefore: true },
    { lat: 50.3, lon: 14 },
  ];
  const plan = planRouteLaser(points, 0);
  const [first, second] = plan.runs;
  assert.equal(routeLaserFrame(plan, (first.endsAt + second.startedAt) / 2), null);
  const next = routeLaserFrame(plan, second.startedAt + 90);
  assert.deepEqual(next.locations[0], [50.2, 14]);
});

function packetPlayback() {
  let time = 0;
  const timers = new Map();
  const played = [];
  const buffer = createPacketLaserBuffer((route, at) => played.push({ route, at }), {
    now: () => time,
    setTimer: (callback, delay) => {
      const id = Symbol();
      timers.set(id, { callback, at: time + delay });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  });
  function advance(to) {
    for (const [id, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > to || !timers.delete(id)) continue;
      time = timer.at;
      timer.callback();
    }
    time = to;
  }
  return { buffer, advance, played };
}

test("laser waits for more observations, then plays the most complete observed route once", () => {
  const { buffer, advance, played } = packetPlayback();
  const a = { lat: 50, lon: 14 };
  const b = { lat: 50.1, lon: 14 };
  const c = { lat: 50.2, lon: 14 };
  const d = { lat: 50.3, lon: 14 };
  const complete = { points: [a, b, c] };
  buffer.observe("abc")({ points: [b, { ...c, breakBefore: true }, d] });
  advance(650);
  const resolved = buffer.observe("ABC");
  advance(1000);
  assert.deepEqual(played, []);
  resolved(complete);
  advance(1549);
  assert.deepEqual(played, []);
  advance(1550);
  assert.deepEqual(played, [{ route: complete, at: 1550 }]);
  assert.equal(buffer.observe("abc"), null);
});

test("pending resolutions cannot hold a packet indefinitely or replay it after the deadline", () => {
  const { buffer, advance, played } = packetPlayback();
  const route = { points: [{ lat: 50, lon: 14 }, { lat: 50.1, lon: 14 }] };
  buffer.observe("one")(route);
  advance(500);
  const late = buffer.observe("one");
  advance(2500);
  assert.deepEqual(played, [{ route, at: 2500 }]);
  late(route);
  advance(20_000);
  assert.equal(played.length, 1);
  buffer.observe("different-packet")(route);
  advance(20_900);
  assert.equal(played.length, 2);
});

test("leaving live playback cancels pending laser routes", () => {
  const { buffer, advance, played } = packetPlayback();
  const resolved = buffer.observe("one");
  buffer.clear();
  resolved({ points: [{ lat: 50, lon: 14 }, { lat: 50.1, lon: 14 }] });
  advance(3000);
  assert.deepEqual(played, []);
});
