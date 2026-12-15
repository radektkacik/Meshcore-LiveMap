export function createPacketStream({
  state, openSource, getJson, dispatchPacket, processPacketBatch,
  reloadForServerBuild, onConnection, onViewers, updatePacketAge, updateMapStatus,
  now = Date.now,
}) {
  function interrupt() {
    state.packetStreamState = "interrupted";
    onConnection(null);
  }

  function connectPacketStream() {
    if (state.packetSource) {
      state.packetSource.close();
      state.packetSource = null;
    }
    const source = openSource();
    state.packetSource = source;
    state.packetStreamStartedAt = now();
    source.addEventListener("status", (event) => {
      if (source !== state.packetSource) return;
      const status = JSON.parse(event.data);
      reloadForServerBuild(status.build);
      state.packetStreamState = "open";
      state.mqttConnected = Boolean(status.connected);
      onConnection(status.connected);
      if (Number.isFinite(Number(status.time))) state.serverSkewMs = Number(status.time) - now();
      if (Number.isFinite(Number(status.viewers))) {
        onViewers(Number(status.viewers));
      }
    });
    source.addEventListener("packet", (event) => {
      if (source !== state.packetSource) return;
      const packet = JSON.parse(event.data);
      state.packetStreamState = "open";
      const first = !state.lastPacketAt;
      state.lastPacketAt = now();
      if (first) {
        updatePacketAge();
        updateMapStatus();
      }
      dispatchPacket(packet);
    });
    source.onerror = () => {
      if (source === state.packetSource) interrupt();
    };
  }

  const STREAM_STALL_MS = 300_000;
  async function loadRecentPackets() {
    try {
      const data = await getJson("/api/recent?seconds=30");
      return data.packets || [];
    } catch (error) {
      console.error("Snapshot posledních paketů se nepodařilo načíst", error);
      return [];
    }
  }

  function watchPacketStream() {
    if (!state.mqttConnected) return;
    const lastActivity = Math.max(state.lastPacketAt, state.packetStreamStartedAt);
    if (now() - lastActivity < STREAM_STALL_MS) return;
    console.warn("SSE stream se zasekl, obnovuji připojení");
    interrupt();
    connectPacketStream();
    void loadRecentPackets().then(processPacketBatch);
  }

  return { connectPacketStream, watchPacketStream, loadRecentPackets };
}
