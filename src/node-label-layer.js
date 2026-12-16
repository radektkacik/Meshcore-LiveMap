import { escapeHtml } from "../html.mjs";
import { formatDecimal } from "./i18n.js";
import { validCoords } from "./node-model.js";
import { nodeLabelLimit, nodeLabelPriority, selectNodeLabels } from "./node-label-layout.js";

const LABEL_MIN_ZOOM = 9;
const LABEL_MAX = 400;
const HEALTH_LABEL_GAP = 2;
const HEALTH_LABEL_COLUMNS = [0, -1, 1];
const HEALTH_LABEL_WIDE_COLUMNS = [2, -2];
const HEALTH_LABEL_MAX_ROWS = 4;

function healthLabelsOverlap(a, b) {
  return a.left < b.right + HEALTH_LABEL_GAP
    && a.right + HEALTH_LABEL_GAP > b.left
    && a.top < b.bottom + HEALTH_LABEL_GAP
    && a.bottom + HEALTH_LABEL_GAP > b.top;
}

function findHealthLabelSlot(placed, rect, columns) {
  const stepX = rect.width + HEALTH_LABEL_GAP;
  const stepY = rect.height + HEALTH_LABEL_GAP;
  for (let row = 0; row < HEALTH_LABEL_MAX_ROWS; row += 1) {
    for (const column of columns) {
      const dx = column * stepX;
      const dy = -row * stepY;
      const box = {
        left: rect.left + dx,
        right: rect.right + dx,
        top: rect.top + dy,
        bottom: rect.bottom + dy,
      };
      if (!placed.some((other) => healthLabelsOverlap(box, other))) return { box, dx, dy };
    }
  }
  return null;
}

function temperatureTone(temperature) {
  if (temperature == null) return "";
  if (temperature < 0) return "tone-cold";
  if (temperature > 40) return "tone-alert";
  return "";
}

export function createNodeLabelLayer({
  L,
  map,
  state,
  layer,
  passesFilters,
  healthSnapshot,
  healthStatus,
  healthValueMode = () => state.healthValueMode,
  locale = () => "cs-CZ",
  fontScale = () => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--font-scale");
    return Number.parseFloat(raw) || 1;
  },
  fontSizeKey = () => document.documentElement.dataset.fontSize || "",
} = {}) {
  let labelRebuildTimer = null;
  let labelRenderGeneration = 0;
  let lastLabelSignature = null;

  function nodeMapHealthValue(node) {
    const { health, battery, temperature } = healthSnapshot(node);
    if (!health) return "";
    const batteryText = battery == null ? "" : `${formatDecimal(battery / 1000, 2)} V`;
    const temperatureText = temperature == null ? "" : `${formatDecimal(temperature, 1)} °C`;
    return healthValueMode() === "voltage"
      ? (batteryText || temperatureText)
      : (temperatureText || batteryText);
  }

  function nodeMapHealthTone(node) {
    const { battery, temperature } = healthSnapshot(node);
    const status = healthStatus(node);
    const statusAlert = status === "warn" || status === "critical";
    if (healthValueMode() === "voltage") {
      return battery == null ? temperatureTone(temperature) : (statusAlert ? "tone-alert" : "");
    }
    return temperature == null ? (statusAlert ? "tone-alert" : "") : temperatureTone(temperature);
  }

  function resolveHealthLabelCollisions(markers, generation) {
    if (generation !== labelRenderGeneration) return;
    const placed = [];
    for (const marker of markers) {
      const element = marker.getElement();
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const slot = findHealthLabelSlot(placed, rect, HEALTH_LABEL_COLUMNS)
        || findHealthLabelSlot(placed, rect, HEALTH_LABEL_WIDE_COLUMNS);
      if (!slot) {
        element.style.display = "none";
        continue;
      }
      if (slot.dx) {
        const baseMarginLeft = Number.parseFloat(element.style.marginLeft) || 0;
        element.style.marginLeft = `${baseMarginLeft + slot.dx}px`;
      }
      if (slot.dy) {
        const baseMarginTop = Number.parseFloat(element.style.marginTop) || 0;
        element.style.marginTop = `${baseMarginTop + slot.dy}px`;
      }
      placed.push(slot.box);
    }
  }

  function rebuild() {
    const showHealthValues = state.healthOnly && state.showHealthValues;
    const zoom = map.getZoom();
    if ((!state.showNodeLabels && !showHealthValues) || (!showHealthValues && zoom < LABEL_MIN_ZOOM)) {
      if (layer.getLayers().length) layer.clearLayers();
      labelRenderGeneration += 1;
      lastLabelSignature = null;
      return;
    }
    const bounds = map.getBounds().pad(0.15);
    const scale = fontScale();
    const candidates = [];
    for (const entry of state.nodeMarkers) {
      const { node } = entry;
      if (!node.name) continue;
      if (!passesFilters(node)) continue;
      if (!validCoords(node.lat, node.lon)) continue;
      if (!bounds.contains([node.lat, node.lon])) continue;
      const value = showHealthValues ? nodeMapHealthValue(node) : "";
      if (showHealthValues && !value) continue;
      candidates.push({
        entry,
        node,
        tone: showHealthValues ? nodeMapHealthTone(node) : "",
        value,
        priority: nodeLabelPriority(entry),
      });
    }
    candidates.sort((a, b) => a.priority - b.priority
      || String(a.node.name || "").localeCompare(String(b.node.name || ""), locale())
      || String(a.node.public_key || "").localeCompare(String(b.node.public_key || "")));
    const limit = showHealthValues ? LABEL_MAX : nodeLabelLimit(zoom);
    let labels;
    if (showHealthValues) {
      labels = candidates.slice(0, limit);
    } else {
      const positioned = candidates.map((candidate) => ({
        ...candidate,
        point: map.latLngToContainerPoint([candidate.node.lat, candidate.node.lon]),
        text: candidate.node.name,
      }));
      labels = selectNodeLabels(positioned, { limit, fontScale: scale });
    }
    const size = map.getSize();
    const signature = JSON.stringify([
      showHealthValues,
      zoom,
      size.x,
      size.y,
      fontSizeKey(),
      labels.map(({ entry, node, tone, value }) => [
        node.public_key,
        node.lat,
        node.lon,
        value,
        tone,
        node.name,
        entry.tier || "",
        entry.active ? 1 : 0,
      ]),
    ]);
    if (signature === lastLabelSignature && layer.getLayers().length === labels.length) return;
    lastLabelSignature = signature;
    layer.clearLayers();
    labelRenderGeneration += 1;
    const generation = labelRenderGeneration;
    const healthMarkers = [];
    for (const { node, tone, value } of labels) {
      const html = showHealthValues
        ? `<span class="node-label-values${tone ? ` ${tone}` : ""}">${tone === "tone-cold" ? '<span class="node-label-snowflake" aria-hidden="true">❄︎</span> ' : ""}${escapeHtml(value)}</span>`
        : escapeHtml(node.name);
      const marker = L.marker([node.lat, node.lon], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: showHealthValues ? "node-label node-label-health" : "node-label",
          html,
          iconSize: null,
          iconAnchor: showHealthValues ? [-6, 28] : [-9, 10],
        }),
      }).addTo(layer);
      if (showHealthValues) healthMarkers.push(marker);
    }
    if (healthMarkers.length > 1) {
      setTimeout(() => resolveHealthLabelCollisions(healthMarkers, generation), 0);
    }
  }

  function schedule(delay = 120) {
    clearTimeout(labelRebuildTimer);
    labelRebuildTimer = setTimeout(rebuild, delay);
  }

  return { rebuild, schedule };
}
