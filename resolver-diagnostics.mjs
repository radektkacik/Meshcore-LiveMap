// One limiter per handler. Never retain URLs, prefixes, upstream bodies or errors.
export function createResolverDiagnostics(log = console.info, now = () => performance.now()) {
  let emitted = 0;
  let suppressed = 0;
  const report = fields => log(JSON.stringify({ component: "stats-diagnostics", ...fields }));

  function flush() {
    if (suppressed) report({ operation: "resolver-suppressed", count: suppressed });
    suppressed = emitted = 0;
  }

  function start(startedAt) {
    const fields = { operation: "resolver-slow", chunks: 0, sharedChunks: 0, failedChunks: 0 };
    let waitingAt;
    let mergedAt;
    let settledAt;
    let finished = false;

    function cache(requested, missing) {
      fields.requested = requested;
      fields.missing = missing;
      waitingAt = now();
      fields.cacheMs = waitingAt - startedAt;
    }

    function settled(jobs, results) {
      settledAt = now();
      fields.waitAllMs = settledAt - waitingAt;
      fields.chunks = jobs.length;
      fields.sharedChunks = jobs.filter(job => job.shared).length;
      fields.failedChunks = results.filter(r => r.status === "rejected" || !r.value.ok).length;
      fields.timeout = results.some(r => r.status === "rejected" && r.reason?.name === "TimeoutError");
      // Parallel fetches overlap. Clip the last finishing job to this caller's wait.
      const last = jobs.reduce((a, b) => a.timing.end >= b.timing.end ? a : b);
      const { begin, headers, end } = last.timing;
      const sent = Math.max(waitingAt, begin);
      const received = Math.max(sent, headers ?? end);
      fields.criticalShared = last.shared;
      fields.queueMs = sent - waitingAt;
      fields.headersMs = received - sent;
      fields.bodyMs = Math.max(0, end - received);
    }

    function merged() {
      mergedAt = now();
      fields.mergeMs = mergedAt - settledAt;
    }

    function finish(outcome, response) {
      if (finished) return;
      finished = true;
      const end = now();
      if (mergedAt != null) fields.serializeMs = end - mergedAt;
      else if (!fields.missing) fields.serializeMs = end - waitingAt;
      fields.totalMs = end - startedAt;
      fields.outcome = outcome;
      if (response && !response.headersSent && !response.destroyed) {
        const metrics = ["cache", "queue", "headers", "body", "waitAll", "merge", "serialize", "total"];
        const header = metrics.filter(k => Number.isFinite(fields[k + "Ms"]))
          .map(k => k + ";dur=" + fields[k + "Ms"].toFixed(2)).join(", ");
        response.setHeader("Server-Timing", header);
      }
      if (fields.totalMs < 1000 && !fields.failedChunks && outcome === "ok") return;
      if (emitted >= 20) suppressed++;
      else {
        emitted++;
        report(fields);
      }
    }

    return { cache, settled, merged, finish };
  }

  return { start, flush };
}
