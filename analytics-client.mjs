import { Worker } from "node:worker_threads";

export function createAnalyticsClient(path) {
  let worker;
  let sequence = 0;
  const pending = new Map();
  const cache = new Map();

  function start() {
    const current = new Worker(new URL("./analytics-worker.mjs", import.meta.url), { workerData: path });
    worker = current;
    const fail = error => {
      if (worker !== current) return;
      worker = null;
      for (const job of pending.values()) {
        clearTimeout(job.timer);
        job.reject(error);
      }
      pending.clear();
    };
    current.on("error", fail);
    current.on("exit", code => fail(new Error("Analytics worker exited " + code)));
    current.on("message", ({ id, result, error }) => {
      const job = pending.get(id);
      if (!job || current !== worker) return;
      clearTimeout(job.timer);
      pending.delete(id);
      if (error) return job.reject(new Error(error));
      if (cache.size >= 12) cache.delete(cache.keys().next().value);
      if (job.cacheable) cache.set(job.key, { result, until: Date.now() + 30_000 });
      job.resolve(result);
    });
    current.unref();
  }

  function run(method, args) {
    const key = JSON.stringify([method, args]);
    const hit = cache.get(key);
    if (hit && Date.now() < hit.until) return hit.result;
    for (const job of pending.values()) if (job.key === key) return job.promise;
    if (pending.size >= 16) throw new Error("Analytics queue full");
    if (!worker) start();
    const id = ++sequence;
    const job = { key, cacheable: method !== "querySince" };
    job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    job.timer = setTimeout(() => job.reject(new Error("Analytics timeout")), 15_000);
    pending.set(id, job);
    worker.postMessage({ id, method, args });
    return job.promise;
  }
  return Object.fromEntries(["querySince", "overview", "networkHealth", "nodeActivity", "linkAnalytics"]
    .map(method => [method, (...args) => run(method, args)]));
}
