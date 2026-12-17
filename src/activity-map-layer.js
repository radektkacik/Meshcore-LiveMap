import { formatNumber, t } from "./i18n.js";
import { validCoords } from "./node-model.js";

export const ACTIVITY_MAP_MODES = ["traffic", "nodes", "observers"];

const MODE_COLORS = {
  traffic: "#246fc4",
  nodes: "#078e62",
  observers: "#d18a1f",
};

export function buildActivityMapItems({
  mode,
  nodes = [],
  observers = [],
  observerPosition = () => null,
  observerHealth = () => "offline",
} = {}) {
  const items = [];
  if (mode === "traffic" || mode === "nodes") {
    for (const node of nodes) {
      if (!validCoords(node?.lat, node?.lon)) continue;
      const relay = Math.max(0, Number(node.relay_count_24h) || 0);
      const adverts = Math.max(0, Number(node.advert_count_24h) || 0);
      const weight = mode === "traffic" ? relay : relay + adverts;
      if (!weight) continue;
      const label = node.name || t("common.unknownNode");
      const detail = mode === "traffic"
        ? t("activityMap.trafficDetail", { count: formatNumber(relay) })
        : t("activityMap.nodeDetail", { relay: formatNumber(relay), adverts: formatNumber(adverts) });
      items.push({ lat: Number(node.lat), lon: Number(node.lon), weight, label, detail });
    }
  } else if (mode === "observers") {
    for (const observer of observers) {
      const position = observerPosition(observer);
      if (!position || !validCoords(position.lat, position.lon)) continue;
      const packets = observer.packetsLastHour == null || observer.packetsLastHour === ""
        ? NaN
        : Number(observer.packetsLastHour);
      const fallback = observer.packet_count == null || observer.packet_count === ""
        ? NaN
        : Number(observer.packet_count);
      const weight = Math.max(0, Number.isFinite(packets) ? packets : (Number.isFinite(fallback) ? fallback : 0));
      if (!weight) continue;
      const label = observer.name || observer.iata || t("packet.unknownObserver");
      const health = observerHealth(observer);
      const detail = t("activityMap.observerDetail", {
        count: formatNumber(weight),
        state: t(`network.${health === "online" || health === "stale" ? health : "offline"}`),
      });
      items.push({ lat: Number(position.lat), lon: Number(position.lon), weight, label, detail });
    }
  }
  const maxWeight = items.reduce((max, item) => Math.max(max, item.weight), 0);
  return {
    items: items.map((item) => ({ ...item, ratio: maxWeight > 0 ? item.weight / maxWeight : 0 })),
    maxWeight,
  };
}

export function createActivityMapLayer({
  L,
  map,
  state,
  observerPosition,
  observerHealth,
  onSummary = () => {},
}) {
  const layer = L.layerGroup();
  const renderer = L.canvas({ padding: 0.5 });
  let mode = "";

  function render() {
    layer.clearLayers();
    if (!mode) {
      if (map.hasLayer(layer)) map.removeLayer(layer);
      onSummary({ mode, count: 0, maxWeight: 0 });
      return;
    }
    const { items, maxWeight } = buildActivityMapItems({
      mode,
      nodes: [...state.nodeByKey.values()],
      observers: state.observers,
      observerPosition,
      observerHealth,
    });
    const color = MODE_COLORS[mode] || "#246fc4";
    for (const item of items) {
      L.circleMarker([item.lat, item.lon], {
        renderer,
        radius: 4 + Math.sqrt(item.ratio) * 16,
        color,
        weight: 1,
        opacity: 0.75,
        fillColor: color,
        fillOpacity: 0.16 + item.ratio * 0.34,
        interactive: true,
      })
        .bindTooltip(`${item.label} · ${item.detail}`, {
          className: "node-tooltip",
          direction: "top",
          sticky: true,
        })
        .addTo(layer);
    }
    if (!map.hasLayer(layer)) layer.addTo(map);
    onSummary({ mode, count: items.length, maxWeight });
  }

  return {
    setMode(nextMode) {
      mode = ACTIVITY_MAP_MODES.includes(nextMode) ? nextMode : "";
      render();
    },
    refresh() {
      if (mode) render();
    },
    getMode: () => mode,
    layer,
  };
}
