import { liveRouteCreatedAt, packetPathHashBytes, parsePath } from "./route-utils.js";
import { routeTimestamp } from "./route-model.js";

export function createLivePackets({
  state, nowMs, routeVersions, routeStore, observePacket, updateAdvertNode,
  resolvePrefixes, packetPoints, routeSegments, routeRecord, syncRoutePresentation,
  routeMetrics, liveStarts, maxPathLength, maxPending = 5000,
}) {
  async function handlePacket(packet, { live = false } = {}) {
    try {
      const start = live && !state.routeWindowMs && routeMetrics?.start();
      observePacket(packet);
      updateAdvertNode(packet, { live });
      if (!packet.hash) return;
      const path = parsePath(packet);
      if (path.length > maxPathLength) return;
      const hashBytes = packetPathHashBytes(packet, path);
      if (!path.length) return;
      const now = nowMs();
      const packetTime = routeTimestamp(packet, now);
      const createdAt = liveRouteCreatedAt(packetTime, now, state.retentionMs);
      if (createdAt == null) return;
      const observerId = packet.observer_id || "observer";
      const routeId = `${packet.hash}:${observerId}`;
      const versionId = `${routeId}:${JSON.stringify(path)}`;
      await routeVersions.run(versionId, async () => {
        await resolvePrefixes(path, { live, token: start });
        const points = packetPoints(packet, path, hashBytes);
        if (!routeSegments(points).length) return false;
        const route = routeRecord(packet, path, points, hashBytes, routeId, versionId, createdAt);
        route.shownAt = performance.now() - (live ? 0 : Math.max(0, nowMs() - createdAt));
        const added = routeStore.addLive(route);
        if (added && start) liveStarts.set(versionId, start);
        if (!activeBatches) syncRoutePresentation();
        return true;
      });
    } catch (error) {
      console.error(error);
    }
  }

  let packetHandlingReady = false;
  let activeBatches = 0;
  const pendingPackets = [];

  function dispatchPacket(packet) {
    if (packetHandlingReady) {
      void handlePacket(packet, { live: true });
      return;
    }
    if (pendingPackets.length >= maxPending) pendingPackets.shift();
    pendingPackets.push(packet);
  }

  async function processPacketBatch(packets) {
    if (!packets.length) return;
    activeBatches++;
    try {
      await resolvePrefixes(packets.flatMap((packet) => parsePath(packet)));
    } catch (error) {
      console.error("Cache tras se nepodařilo připravit", error);
    }
    try {
      for (const packet of packets) await handlePacket(packet);
    } finally {
      activeBatches--;
    }
    if (!activeBatches) syncRoutePresentation();
  }

  async function releasePendingPackets(snapshotPackets = []) {
    const packets = [...snapshotPackets, ...pendingPackets.splice(0)];
    await processPacketBatch(packets);
    packetHandlingReady = true;
    for (const packet of pendingPackets.splice(0)) void handlePacket(packet, { live: true });
  }

  return { dispatchPacket, processPacketBatch, releasePendingPackets, isReady: () => packetHandlingReady };
}
