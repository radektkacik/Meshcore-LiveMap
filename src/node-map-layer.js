import { escapeHtml } from "../html.mjs";
import { batteryPercent } from "./health-chart-utils.js";
import { formatDecimal, t } from "./i18n.js";
import { isNewNode, validCoords } from "./node-model.js";

const TOP_TIER_COLOR = "#df5064";
const SECOND_TIER_COLOR = "#efa438";
const NODE_ROLE_RANK = { repeater: 0, companion: 1, room: 2, sensor: 3, unknown: 4 };
const NODE_TIER_RANK = { top: 0, second: 1 };
const NODE_CULL_PAD = 0.25;

export function roleColor(role) {
  if (role === "repeater") return "#3b91d9";
  if (role === "companion") return "#21aa79";
  if (role === "room") return "#718097";
  if (role === "sensor") return "#ab5cc8";
  return "#3b91d9";
}

export function nodeMarkerStyle(node, tier, now = Date.now()) {
  const color = roleColor(node.role);
  const isNew = isNewNode(node, now);
  const base = {
    radius: node.role === "repeater" || node.role === "companion" ? 7 : 6,
    color: isNew ? "#f59e0b" : "#202a33",
    fillColor: color,
    fillOpacity: 1,
    opacity: 1,
    weight: isNew ? 3 : 1,
  };
  if (tier === "top") {
    return { ...base, fillColor: TOP_TIER_COLOR };
  }
  if (tier === "second") {
    return { ...base, fillColor: SECOND_TIER_COLOR };
  }
  return base;
}

export function nodeStackRank(entry) {
  return (NODE_TIER_RANK[entry.tier] ?? 2) * 10 + (NODE_ROLE_RANK[entry.node.role] ?? 9);
}

export function createNodeMapLayer({
  L,
  map,
  state,
  layer,
  healthLayer,
  now = () => Date.now(),
  isActive,
  passesFilters,
  tooltipContent,
  popupContent,
  onPopupOpen,
  onClick,
  afterRefresh,
  healthSnapshot,
  healthStatus,
  healthSampleText,
  cullPad = NODE_CULL_PAD,
  locale = () => "cs-CZ",
}) {
  let nodeStackSignature = "";

  function styleKey(node, tier) {
    return `${node.role || "unknown"}:${tier || "none"}:${isNewNode(node, now()) ? "new" : "old"}`;
  }

  function healthMapTitle(node, percent = batteryPercent(node?.health)) {
    const { health, battery, temperature } = healthSnapshot(node);
    if (!health) return "";
    const status = healthStatus(node);
    return [
      battery == null ? null : `${t("node.battery")}: ${formatDecimal(battery / 1000, 2)} V`,
      status === "unknown" ? t("common.unknown") : t(`node.healthBattery.${status}`),
      percent == null ? null : `${t("node.healthEstimate")}: ${percent} %`,
      temperature == null ? null : `${t("node.temperature")}: ${formatDecimal(temperature, 1)} °C`,
      healthSampleText(node),
    ].filter(Boolean).join(" · ");
  }

  function healthRingIcon(status, percent, title) {
    const value = percent == null ? "–" : `${percent}%`;
    const progress = percent > 0
      ? `<circle class="node-health-ring-progress" cx="18" cy="18" r="15" pathLength="100" stroke-dasharray="${percent} 100" transform="rotate(-90 18 18)"></circle>`
      : "";
    return L.divIcon({
      className: "node-health-map-icon",
      html: `<span class="node-health-ring ${status}${percent == null ? " no-value" : ""}" title="${escapeHtml(title)}">
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <circle class="node-health-ring-center" cx="18" cy="18" r="12.5"></circle>
          <circle class="node-health-ring-track" cx="18" cy="18" r="15"></circle>
          ${progress}
        </svg>
        <span class="node-health-ring-text">${value}</span>
      </span>`,
      iconAnchor: [18, 18],
      iconSize: [36, 36],
    });
  }

  function syncHealthBadge(entry) {
    const node = entry?.node;
    const shouldShow = Boolean(state.healthOnly
      && node
      && node.health
      && validCoords(node.lat, node.lon)
      && passesFilters(node));
    if (!shouldShow) {
      if (entry?.healthMarker) {
        healthLayer.removeLayer(entry.healthMarker);
        entry.healthMarker = null;
        entry.healthIconKey = null;
      }
      return;
    }
    const status = healthStatus(node);
    const percent = batteryPercent(node.health);
    const title = healthMapTitle(node, percent);
    const iconKey = `${status}|${percent ?? ""}|${title}`;
    const latlng = [node.lat, node.lon];
    if (entry.healthMarker) {
      entry.healthMarker.setLatLng(latlng);
      if (entry.healthIconKey === iconKey) return;
      entry.healthMarker.setIcon(healthRingIcon(status, percent, title));
      entry.healthIconKey = iconKey;
      return;
    }
    entry.healthMarker = L.marker(latlng, {
      icon: healthRingIcon(status, percent, title),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(healthLayer);
    entry.healthIconKey = iconKey;
  }

  function syncHealthBadges() {
    if (!state.healthOnly) {
      healthLayer.clearLayers();
      for (const entry of state.nodeMarkers) {
        entry.healthMarker = null;
        entry.healthIconKey = null;
      }
      return;
    }
    for (const entry of state.nodeMarkers) syncHealthBadge(entry);
  }

  function applyStackOrder() {
    const visible = state.nodeMarkers
      .filter((entry) => entry.shown && layer.hasLayer(entry.marker))
      .sort((a, b) => nodeStackRank(b) - nodeStackRank(a)
        || String(a.node.name || "").localeCompare(String(b.node.name || ""), locale())
        || String(a.node.public_key || "").localeCompare(String(b.node.public_key || "")));
    const signature = visible.map((entry) => `${entry.node.public_key}:${entry.node.role || ""}:${entry.tier || ""}`).join(",");
    if (signature === nodeStackSignature) return;
    nodeStackSignature = signature;
    // Lowest priority first leaves top-tier markers on top of the canvas.
    for (const entry of visible) entry.marker.bringToFront();
  }

  function applyStacking(entry) {
    if (entry.tier) applyStackOrder();
    else entry.marker.bringToBack();
  }

  function applyStyle(entry, tier) {
    entry.tier = tier || null;
    const nextStyleKey = styleKey(entry.node, entry.tier);
    if (entry.styleKey === nextStyleKey) return;
    entry.styleKey = nextStyleKey;
    entry.marker.setStyle(nodeMarkerStyle(entry.node, entry.tier, now()));
  }

  function refreshPresentation(entry) {
    const { marker, node } = entry;
    entry.active = isActive(node, now());
    if (validCoords(node.lat, node.lon)) marker.setLatLng([node.lat, node.lon]);
    marker.setTooltipContent(() => tooltipContent(node));
    applyStyle(entry, entry.tier);
    syncHealthBadge(entry);
    const role = node.role || "unknown";
    if (entry.stackRole !== role) {
      entry.stackRole = role;
      if (layer.hasLayer(marker)) applyStackOrder();
    }
    afterRefresh?.(entry);
  }

  function add(node) {
    const active = isActive(node, now());
    const entry = {
      active,
      healthIconKey: null,
      healthMarker: null,
      marker: null,
      node,
      shown: false,
      stackRole: node.role || "unknown",
      styleKey: styleKey(node, null),
      tier: null,
    };
    const marker = L.circleMarker([node.lat, node.lon], {
      ...nodeMarkerStyle(node, null, now()),
      pane: "markerPane",
      className: "node-circle-marker",
      webglHitOnly: true,
    })
      .bindTooltip(() => tooltipContent(node), {
        className: "node-tooltip",
      })
      .on("tooltipopen", (event) => {
        const image = event.tooltip.getElement()?.querySelector(".node-tooltip-photo");
        if (!image) return;
        const hideBroken = () => image.remove();
        if (image.complete && image.naturalWidth === 0) hideBroken();
        else image.addEventListener("error", hideBroken, { once: true });
      })
      .bindPopup(() => popupContent(entry), {
        className: "node-popup",
        maxWidth: 380,
        minWidth: 300,
      })
      .on("popupopen", (event) => {
        const root = event.popup.getElement();
        if (root) {
          L.DomEvent.disableClickPropagation(root);
          L.DomEvent.disableScrollPropagation(root);
        }
        onPopupOpen?.(event, entry);
      })
      .on("click", (event) => {
        L.DomEvent.stopPropagation(event);
        onClick(event, entry);
      });
    marker.off("click", marker._openPopup, marker);
    const key = node.public_key?.toUpperCase();
    const allowed = passesFilters(node);
    if (allowed) marker.addTo(layer);
    entry.marker = marker;
    entry.shown = allowed;
    state.nodeMarkers.push(entry);
    if (key) state.nodeMarkerByKey.set(key, entry);
    if (allowed) applyStacking(entry);
    syncHealthBadge(entry);
    return entry;
  }

  function remove(entry) {
    if (!entry) return;
    layer.removeLayer(entry.marker);
    if (entry.healthMarker) healthLayer.removeLayer(entry.healthMarker);
    entry.healthIconKey = null;
    const key = entry.node.public_key?.toUpperCase();
    if (key) state.nodeMarkerByKey.delete(key);
    state.nodeMarkers = state.nodeMarkers.filter((candidate) => candidate !== entry);
  }

  function reveal(entry) {
    if (!layer.hasLayer(entry.marker)) {
      entry.marker.addTo(layer);
      entry.shown = true;
      applyStacking(entry);
    }
  }

  function applyMembership() {
    const bounds = map.getBounds().pad(cullPad);
    for (const entry of state.nodeMarkers) {
      const allowed = passesFilters(entry.node);
      const shouldShow = allowed
        && (entry.marker.isPopupOpen() || bounds.contains([entry.node.lat, entry.node.lon]));
      const shown = layer.hasLayer(entry.marker);
      if (shouldShow && !shown) {
        entry.marker.addTo(layer);
        entry.shown = true;
        applyStacking(entry);
      } else if (!shouldShow && shown) {
        layer.removeLayer(entry.marker);
        entry.shown = false;
      }
    }
  }

  return {
    add,
    applyMembership,
    applyStackOrder,
    applyStacking,
    applyStyle,
    healthMapTitle,
    refreshPresentation,
    remove,
    reveal,
    syncHealthBadge,
    syncHealthBadges,
  };
}
