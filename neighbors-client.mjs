import { Worker } from "node:worker_threads";

export function createNeighborsClient(packetDbPath, { timeoutMs = 10_000 } = {}) {
  const pending = new Map();
  let worker;

  return function getNeighbors(key) {
    if (pending.has(key)) return pending.get(key).promise;
    if (pending.size >= 16) return Promise.reject(new Error("Neighbors worker queue is full"));

    if (!worker) {
      const current = new Worker(new URL("./neighbors-worker.mjs", import.meta.url), {
        workerData: { packetDbPath },
      });
      worker = current;
      current.on("message", ({ key, neighbors, error }) => {
        if (worker !== current) return;
        const job = pending.get(key);
        if (!job) return;
        pending.delete(key);
        clearTimeout(job.timer);
        if (error) job.reject(new Error(error));
        else job.resolve(neighbors);
      });
      const fail = (error) => {
        if (worker !== current) return;
        worker = undefined;
        for (const job of pending.values()) {
          clearTimeout(job.timer);
          job.reject(error);
        }
        pending.clear();
      };
      current.on("error", fail);
      current.on("exit", (code) => fail(new Error(`Neighbors worker exited (${code})`)));
      current.unref();
    }

    const job = {};
    job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    // Keep timed-out jobs until the worker replies to bound the backlog.
    job.timer = setTimeout(() => job.reject(new Error("Neighbors query timed out")), timeoutMs);
    pending.set(key, job);
    worker.postMessage({ key });
    return job.promise;
  };
}
