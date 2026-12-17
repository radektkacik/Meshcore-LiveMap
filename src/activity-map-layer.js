import { formatDate, formatDecimal, formatNumber, t } from "./i18n.js";
import { escapeHtml } from "../html.mjs";
import { validCoords } from "./node-model.js";

export const ACTIVITY_MAP_MODES = ["traffic", "nodes", "observers", "links", "snr", "telemetry", "growth"];

const MODE_COLORS = {
  traffic: "#246fc4",
  nodes: "#078e62",
  observers: "#d18a1f",
  links: "#246fc4",
  snr: "#078e62",
  telemetry: "#078e62",
  growth: "#078e62",
};

const DAY_MS = 86_400_000;

function snrMapColor(value) {
  const snr = Number(value);
  if (!Number.isFinite(snr)) return "#246fc4";
  if (snr >= 10) return "#078e62";
  if (snr >= 3) return "#246fc4";
  if (snr >= -3) return "#d18a1f";
  return "#c63e32";
}

function telemetryColor(temperature) {
  if (!Number.isFinite(temperature)) return "#078e62";
  if (temperature <= 0) return "#246fc4";
  if (temperature <= 15) return "#078e62";
  if (temperature <= 25) return "#d18a1f";
  return "#c63e32";
}

function nodeTelemetry(node) {
  const health = node?.health || {};
  const battery = health.batteryMv ?? node?.battery_mv;
  const temperature = health.temperatureC ?? node?.temperature_c;
  return {
    battery: battery != null && Number.isFinite(Number(battery)) ? Number(battery) : null,
    temperature: temperature != null && Number.isFinite(Number(temperature)) ? Number(temperature) : null,
  };
}

export function buildActivityMapItems({
  mode,
  nodes = [],
  observers = [],
  links = [],
  nodeByKey = null,
  observerPosition = () => null,
  observerHealth = () => "offline",
  now = Date.now(),
} = {}) {
  const items = [];
  const nodeMap = nodeByKey || new Map(nodes.map((node) => [String(node.public_key || "").toUpperCase(), node]));
  const nodeLookup = new Map();
  for (const [key, node] of nodeMap.entries()) nodeLookup.set(String(key || "").toUpperCase(), node);
  const nodeName = (key) => {
    const node = nodeLookup.get(String(key || "").toUpperCase());
    return node?.name || t("common.unknownNode");
  };
  const linkEndpoints = (link) => {
    const from = nodeLookup.get(String(link?.a || "").toUpperCase());
    const to = nodeLookup.get(String(link?.b || "").toUpperCase());
    if (!from || !to || !validCoords(from.lat, from.lon) || !validCoords(to.lat, to.lon)) return null;
    return { from, to };
  };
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
      items.push({ kind: "point", lat: Number(node.lat), lon: Number(node.lon), weight, label, detail });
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
      items.push({ kind: "point", lat: Number(position.lat), lon: Number(position.lon), weight, label, detail });
    }
  } else if (mode === "links" || mode === "snr") {
    for (const link of links) {
      const endpoints = linkEndpoints(link);
      if (!endpoints) continue;
      const weight = Math.max(0, Number(link.observations) || 0);
      if (!weight) continue;
      const label = `${endpoints.from.name || t("common.unknownNode")} ↔ ${endpoints.to.name || t("common.unknownNode")}`;
      let detail;
      let color = MODE_COLORS[mode];
      if (mode === "snr") {
        const samples = Number(link.snr?.samples) || 0;
        const average = Number(link.snr?.avg);
        if (!samples || !Number.isFinite(average)) continue;
        detail = t("activityMap.snrDetail", {
          snr: formatDecimal(average, 1),
          samples: formatNumber(samples),
        });
        color = snrMapColor(average);
      } else {
        detail = t("activityMap.linkDetail", {
          count: formatNumber(weight),
          continuity: formatDecimal((Number(link.continuity) || 0) * 100, 1),
        });
      }
      items.push({
        kind: "line",
        from: { lat: Number(endpoints.from.lat), lon: Number(endpoints.from.lon) },
        to: { lat: Number(endpoints.to.lat), lon: Number(endpoints.to.lon) },
        weight,
        label,
        detail,
        color,
      });
    }
  } else if (mode === "telemetry") {
    for (const node of nodes) {
      if (!validCoords(node?.lat, node?.lon)) continue;
      const telemetry = nodeTelemetry(node);
      if (telemetry.battery == null && telemetry.temperature == null) continue;
      const batteryText = telemetry.battery == null ? "—" : `${formatDecimal(telemetry.battery / 1000, 2)} V`;
      const temperatureText = telemetry.temperature == null ? "—" : `${formatDecimal(telemetry.temperature, 1)} °C`;
      items.push({
        kind: "point",
        lat: Number(node.lat),
        lon: Number(node.lon),
        weight: 1,
        label: node.name || t("common.unknownNode"),
        detail: t("activityMap.telemetryDetail", { battery: batteryText, temperature: temperatureText }),
        color: telemetryColor(telemetry.temperature),
      });
    }
  } else if (mode === "growth") {
    const current = Number(now);
    for (const node of nodes) {
      if (!validCoords(node?.lat, node?.lon)) continue;
      const firstSeen = Date.parse(node.first_seen || "");
      if (!Number.isFinite(firstSeen) || firstSeen <= 0 || firstSeen > current || !Number.isFinite(current)) continue;
      const ageDays = Math.max(0, (current - firstSeen) / DAY_MS);
      const weight = Math.max(1, 31 - Math.min(30, Math.floor(ageDays)));
      const color = ageDays <= 7 ? "#078e62" : ageDays <= 30 ? "#d18a1f" : "#246fc4";
      items.push({
        kind: "point",
        lat: Number(node.lat),
        lon: Number(node.lon),
        weight,
        label: node.name || t("common.unknownNode"),
        detail: t("activityMap.growthDetail", {
          date: formatDate(firstSeen),
          days: formatNumber(Math.floor(ageDays)),
        }),
        color,
      });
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
  now = () => Date.now(),
  onSummary = () => {},
}) {
  const layer = L.layerGroup();
  const renderer = L.canvas({ padding: 0.5 });
  const telemetryRenderer = map.getPane?.("activityMapPane")
    ? L.canvas({ padding: 0.5, pane: "activityMapPane" })
    : renderer;
  let mode = "";
  let links = [];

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
      links,
      nodeByKey: state.nodeByKey,
      observerPosition,
      observerHealth,
      now: now(),
    });
    const color = MODE_COLORS[mode] || "#246fc4";
    for (const item of items) {
      if (item.kind === "line") {
        L.polyline([[item.from.lat, item.from.lon], [item.to.lat, item.to.lon]], {
          renderer,
          color: item.color || color,
          weight: 2 + Math.sqrt(item.ratio) * 6,
          opacity: 0.3 + item.ratio * 0.55,
          interactive: true,
        })
          .bindTooltip(escapeHtml(`${item.label} · ${item.detail}`), {
            className: "node-tooltip",
            direction: "top",
            sticky: true,
          })
          .addTo(layer);
        continue;
      }
      const itemColor = item.color || color;
      const telemetry = mode === "telemetry";
      L.circleMarker([item.lat, item.lon], {
        renderer: telemetry ? telemetryRenderer : renderer,
        radius: telemetry ? 6 : 4 + Math.sqrt(item.ratio) * 16,
        color: itemColor,
        weight: 1,
        opacity: 0.75,
        fillColor: itemColor,
        fillOpacity: telemetry ? 0.82 : 0.16 + item.ratio * 0.34,
        interactive: true,
      })
        .bindTooltip(escapeHtml(`${item.label} · ${item.detail}`), {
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
    setMode(nextMode, nextLinks = links) {
      links = nextLinks;
      mode = ACTIVITY_MAP_MODES.includes(nextMode) ? nextMode : "";
      render();
    },
    setLinks(nextLinks) {
      links = Array.isArray(nextLinks) ? nextLinks : [];
      if (mode) render();
    },
    refresh() {
      if (mode) render();
    },
    getMode: () => mode,
    layer,
  };
}
