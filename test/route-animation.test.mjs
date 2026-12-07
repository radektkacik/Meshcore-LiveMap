import assert from "node:assert/strict";
import test from "node:test";
import {
  HEAVY_ROUTE_ANIMATION_FPS,
  HEAVY_ROUTE_COUNT,
  NORMAL_ROUTE_ANIMATION_FPS,
  createRouteLaserPlanner,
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
  const planRoute = createRouteLaserPlanner();
  const points = [{ lat: 50, lon: 14 }, { lat: 50, lon: 15 }, { lat: 51, lon: 15 }];
  const plan = planRoute({ points, packetHash: "one" }, 1000);
  const [run] = plan.runs;
  const crossing = run.startedAt + run.travelMs * run.distances[1] / run.length;
  const first = routeLaserFrame(plan, crossing - 10);
  const second = routeLaserFrame(plan, crossing + 10);
  assert.equal(first.opacity, 1);
  assert.equal(second.opacity, 1);
  assert.ok(first.locations.at(-1)[1] < 15);
  assert.deepEqual(second.locations[1], [50, 15]);
  assert.ok(second.locations.at(-1)[0] > 50);
  const fading = routeLaserFrame(plan, run.startedAt + run.travelMs + 550);
  assert.ok(fading.opacity > 0 && fading.opacity < 1);
  assert.deepEqual(fading.locations.at(-1), [51, 15]);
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
  const plan = createRouteLaserPlanner()({ points, packetHash: "one" }, 0);
  const [first, second] = plan.runs;
  assert.equal(routeLaserFrame(plan, (first.endsAt + second.startedAt) / 2), null);
  const next = routeLaserFrame(plan, second.startedAt + 90);
  assert.deepEqual(next.locations[0], [50.2, 14]);
});

test("the laser gives closely spaced hops time to be seen", () => {
  const points = Array.from({ length: 6 }, (_, index) => ({ lat: 50 + index * 0.005, lon: 14 }));
  const [run] = createRouteLaserPlanner()({ points, packetHash: "local" }, 0).runs;
  assert.ok(run.travelMs >= 2_250);
});

test("laser ignores repeat observations of a route, including a different observer endpoint", () => {
  const planRoute = createRouteLaserPlanner();
  const a = { lat: 50, lon: 14 };
  const b = { lat: 50.1, lon: 14 };
  const observerA = { lat: 50.1, lon: 14.1, endpoint: "observer" };
  const observerB = { lat: 50.1, lon: 14.2, endpoint: "observer" };
  assert.ok(planRoute({ points: [a, b, observerA], packetHash: "one" }, 0));
  assert.equal(planRoute({ points: [a, b, observerB], packetHash: "one" }, 300), null);
  assert.equal(planRoute({ points: [a, b, observerB], packetHash: "two" }, 1500), null);
  assert.ok(planRoute({ points: [b, a], packetHash: "reverse" }, 1600));
  assert.ok(planRoute({ points: [a, b, observerB], packetHash: "three" }, 10_000));
});

test("an alternate observation of the same packet lights up only the new branch", () => {
  const planRoute = createRouteLaserPlanner();
  const a = { lat: 50, lon: 14 };
  const b = { lat: 50.1, lon: 14 };
  const c = { lat: 50.2, lon: 14 };
  const d = { lat: 50.1, lon: 14.1 };
  planRoute({ points: [a, b, c], packetHash: "one" }, 0);
  const branch = planRoute({ points: [a, b, d], packetHash: "one" }, 100);
  assert.equal(branch.runs.length, 1);
  assert.deepEqual(branch.runs[0].points, [b, d]);
});
