// One bounded record per operation. Never include request bodies, URLs or node IDs.
// Match the environment reported by /api/version. Unknown environments stay silent.
export function betaStatsDiagnostics({ STATS_DIAGNOSTICS, PUBLIC_BASE_URL }) {
  if (STATS_DIAGNOSTICS !== "1") return false;
  try {
    return new URL(PUBLIC_BASE_URL).pathname.replace(/\/+$/, "") === "/beta";
  } catch {
    return false;
  }
}

export const statsDiagnostics = betaStatsDiagnostics(process.env);

export function startTiming(operation, fields = {}) {
  const start = performance.now();
  let previous = start;
  return {
    fields,
    mark(name) {
      const now = performance.now();
      fields[name] = now - previous;
      previous = now;
    },
    finish(outcome = "ok") {
      console.log(JSON.stringify({
        component: "stats-diagnostics", operation, outcome, ...fields,
        totalMs: performance.now() - start,
      }));
    },
  };
}
