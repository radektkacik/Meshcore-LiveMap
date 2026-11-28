import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";
import { createNeighborQuery } from "./packet-store.mjs";

const db = new Database(workerData.packetDbPath, { readonly: true });
const neighborsSince = createNeighborQuery(db);
parentPort.on("message", ({ key }) => {
  try {
    const now = Date.now();
    parentPort.postMessage({ key, neighbors: neighborsSince(key, now - 86_400_000, now) });
  } catch (error) {
    parentPort.postMessage({ key, error: error.message });
  }
});
