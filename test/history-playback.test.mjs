import assert from "node:assert/strict";
import test from "node:test";
import {
  PLAYBACK_DURATION_MS,
  buildPlaybackChunks,
  metricDeltaPercent,
  overviewHours,
  overviewSummary,
  playbackAdvance,
  playbackBoundaries,
  playbackChunkIndex,
  playbackRange,
  previousComparisonRange,
} from "../src/history-playback.js";

test("playback range uses custom bounds or the selected window ending now", () => {
  assert.deepEqual(playbackRange({ windowMs: 3_600_000, now: 10_000_000 }), { from: 6_400_000, to: 10_000_000 });
  assert.deepEqual(playbackRange({ windowMs: 1_000, customRange: { from: 100, to: 900 }, now: 10_000 }), { from: 100, to: 900 });
  assert.equal(playbackRange({ windowMs: 0, now: 10_000 }), null);
  assert.deepEqual(playbackRange({ windowMs: 1_000, customRange: { from: 900, to: 100 }, now: 10_000 }), { from: 9_000, to: 10_000 });
});

test("playback chunks cover the range and step between boundaries", () => {
  const range = { from: 1_000, to: 13_000 };
  const chunks = buildPlaybackChunks(range);
  assert.equal(chunks.length, 12);
  assert.equal(chunks[0].from, range.from);
  assert.equal(chunks.at(-1).to, range.to);
  for (let index = 0; index < chunks.length; index += 1) {
    assert.equal(chunks[index].index, index);
    assert.ok(chunks[index].to > chunks[index].from);
    if (index > 0) assert.equal(chunks[index].from, chunks[index - 1].to);
  }
  assert.deepEqual(playbackBoundaries(range, chunks), [1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000, 8_000, 9_000, 10_000, 11_000, 12_000, 13_000]);
  assert.equal(playbackChunkIndex(chunks, range.from), -1);
  assert.equal(playbackChunkIndex(chunks, 2_000), 0);
  assert.equal(playbackChunkIndex(chunks, 2_001), 1);
  assert.equal(playbackChunkIndex(chunks, range.to), 11);
  assert.equal(buildPlaybackChunks({ from: 0, to: 500 }).length, 1);
  assert.deepEqual(buildPlaybackChunks({ from: 5, to: 5 }), []);
});

test("playback speed scales elapsed time across the selected window", () => {
  const rangeMs = 3_600_000;
  const oneSecond = playbackAdvance(0, 1_000, { rangeMs, speed: 1 });
  const twoSeconds = playbackAdvance(0, 1_000, { rangeMs, speed: 2 });
  assert.equal(oneSecond, rangeMs / PLAYBACK_DURATION_MS * 1_000);
  assert.equal(twoSeconds, oneSecond * 2);
  assert.equal(playbackAdvance(500, -50, { rangeMs, speed: 1 }), 500);
  assert.equal(playbackAdvance(500, 1_000, { rangeMs: 0, speed: 1 }), 500);
});

test("comparison range uses the preceding window of equal length", () => {
  const range = { from: 10_000, to: 13_000 };
  assert.deepEqual(previousComparisonRange(range), { from: 7_000, to: 10_000 });
  assert.equal(previousComparisonRange({ from: 0, to: 100 }), null);
  assert.equal(previousComparisonRange({ from: 300, to: 300 }), null);
  assert.equal(overviewHours({ from: 0, to: 900_000 }), 0.25);
});

test("overview summaries and deltas expose comparison metrics", () => {
  const summary = overviewSummary({
    packets: {
      total: 120,
      uniqueHashes: 80,
      observers: 3,
      snr: { samples: 90, avg: 5.5 },
      hops: { samples: 90, avg: 2.2 },
    },
  });
  assert.deepEqual(summary, { total: 120, unique: 80, observers: 3, snr: 5.5, hops: 2.2 });
  assert.deepEqual(overviewSummary({}), { total: 0, unique: 0, observers: 0, snr: null, hops: null });
  assert.equal(metricDeltaPercent(150, 100), 50);
  assert.equal(metricDeltaPercent(50, 100), -50);
  assert.equal(metricDeltaPercent(0, 0), 0);
  assert.equal(metricDeltaPercent(10, 0), null);
  assert.equal(metricDeltaPercent(null, 10), null);
});
