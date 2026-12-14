import assert from "node:assert/strict";
import { createStatsRefresh, statsFailure } from "../stats-refresh.mjs";

// Model the former direct cold-cache path and the coordinated path with the
// same upstream. No HTTP, real clock or live cache is needed for request counts.
async function simulate(coordinated, outage) {
  let time = 0;
  let calls = 0;
  const collect = async () => {
    calls++;
    return outage && time < 60000 ? statsFailure(true) : { status: 200 };
  };
  const { refresh } = createStatsRefresh({ collect, periodicMs: 0, now: () => time, random: () => 0 });
  const request = coordinated ? () => refresh("cold") : collect;
  const clients = outage ? 1 : 100;
  let requests = 0;
  let firstSuccessSec;
  for (; time <= (outage ? 105000 : 0); time += 1000) {
    requests += clients;
    if (firstSuccessSec !== undefined) continue; // Fresh cache after recovery.
    const results = await Promise.all(Array.from({ length: clients }, request));
    assert.ok(results.every(result => result.status === results[0].status));
    if (results[0].status === 200) firstSuccessSec = time / 1000;
  }
  assert.notEqual(firstSuccessSec, undefined);
  return { requests, calls, firstSuccessSec };
}

for (const outage of [false, true]) {
  const direct = await simulate(false, outage);
  const coordinated = await simulate(true, outage);
  console.log(outage ? "60 s outage" : "100 concurrent requests", { direct, coordinated });
  assert.equal(coordinated.calls, outage ? 4 : 1);
}
