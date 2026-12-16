// Only instantiated by the beta route monitor. Keep numeric data, never URLs or prefixes.
const phases = ["cache", "queue", "headers", "body", "waitAll", "merge", "serialize", "total"];
const columns = ["batch", "capacity", "http", ...phases, "client"];

function add(samples, sample) {
  samples.push(sample);
  if (samples.length > 1000) samples.shift();
}

function summary(values) {
  values.sort((a, b) => a - b);
  return [0.5, 0.95, 1].map(q => values[Math.ceil(values.length * q) - 1].toFixed(1)).join(" / ");
}

export function createResolverPerf() {
  const batches = [];
  const routes = { live: [], archive: [] };
  const counts = { slow: 0, errors: 0, timeouts: 0, partial: 0, stale: 0 };

  function record({ start, queued, capacity, received, end, response, error, source }) {
    const sample = { source, end, capacity, batch: start - queued, http: received - start, client: end - received };
    const headers = response?.headers;
    for (const part of (headers?.get("Server-Timing") || "").split(",")) {
      const match = part.trim().match(/^(\w+);dur=(\d+(?:\.\d+)?)$/);
      if (match && phases.includes(match[1]) && Number.isFinite(+match[2])) sample[match[1]] = +match[2];
    }
    if (sample.http >= 1000) counts.slow++;
    if (error || !response?.ok) counts.errors++;
    if (error?.name === "TimeoutError" || response?.status === 504) counts.timeouts++;
    if (headers?.get("X-Data-Partial") === "1") counts.partial++;
    if (headers?.get("X-Data-Stale") === "1") counts.stale++;
    add(batches, sample);
    return sample;
  }

  function presented(source, token, elapsed) {
    add(routes[source], { elapsed, wait: token.resolverWait ?? 0, batch: token.batch });
  }

  function lines() {
    const result = ["6C · ms · n / p50 / p95 / max"];
    for (const key of columns) {
      const values = batches.map(sample => sample[key]).filter(Number.isFinite);
      if (values.length) result.push(key.padEnd(10) + " " + values.length + " / " + summary(values));
    }
    result.push(`Slow ${counts.slow} · errors ${counts.errors} · timeout ${counts.timeouts} · partial ${counts.partial} · stale ${counts.stale}`);
    for (const [source, samples] of Object.entries(routes)) {
      if (!samples.length) continue;
      const worst = samples.reduce((a, b) => a.elapsed > b.elapsed ? a : b);
      const values = [worst.elapsed, worst.wait, worst.batch?.http, worst.batch?.total];
      result.push(`${source} max / wait / HTTP / server  ${values.map(v => v?.toFixed(1) ?? "–").join(" / ")}`);
    }
    return result;
  }

  return { record, presented, lines };
}
