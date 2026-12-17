import { escapeHtml } from "../html.mjs";
import { formatDateTime, formatDecimal, formatNumber, t, tCount } from "./i18n.js";
import { validCoords } from "./node-model.js";
import { observerAnchor } from "./observer-locations.js";

export function observerPosition(observer, nodeByKey) {
  const node = nodeByKey?.get(String(observer.id || "").toUpperCase());
  if (node && validCoords(node.lat, node.lon)) {
    return { lat: node.lat, lon: node.lon, approx: false };
  }
  const anchor = observerAnchor(observer.iata);
  return anchor ? { ...anchor, approx: true } : null;
}

export function observerHealth(observer, now = Date.now()) {
  const last = Date.parse(observer.last_seen || "");
  if (!Number.isFinite(last)) return "offline";
  const age = now - last;
  if (age <= 15 * 60 * 1000) return "online";
  if (age <= 24 * 60 * 60 * 1000) return "stale";
  return "offline";
}

export function observerHealthColor(health) {
  if (health === "online") return "#2e9b63";
  if (health === "stale") return "#d18a1f";
  return "#8a8f8c";
}

export function observerDetailRows(observer) {
  const uptime = Number(observer.uptime_secs);
  const uptimeText = Number.isFinite(uptime)
    ? `${Math.floor(uptime / 86400)} d ${Math.floor((uptime % 86400) / 3600)} h`
    : "—";
  return [
    [t("observers.lastSeen"), observer.last_seen ? formatDateTime(observer.last_seen) : "—"],
    [t("observers.packets"), Number.isFinite(Number(observer.packet_count)) ? formatNumber(Number(observer.packet_count)) : "—"],
    [t("observers.packetsHour"), Number.isFinite(Number(observer.packetsLastHour)) ? formatNumber(Number(observer.packetsLastHour)) : "—"],
    [t("observers.noise"), Number.isFinite(Number(observer.noise_floor)) ? `${formatDecimal(Number(observer.noise_floor), 0)} dBm` : "—"],
    [t("observers.battery"), Number.isFinite(Number(observer.battery_mv)) ? `${formatNumber(Number(observer.battery_mv))} mV` : "—"],
    [t("observers.uptime"), uptimeText],
    [t("observers.clock"), Number.isFinite(Number(observer.clock_skew_seconds)) ? `${formatDecimal(Number(observer.clock_skew_seconds), 0)} s` : "—"],
    [t("observers.model"), observer.model || "—"],
    [t("observers.firmware"), observer.firmware || "—"],
  ];
}

export function observerPopupHtml(observer, position) {
  const rows = observerDetailRows(observer);
  return `
    <section class="observer-popup-card">
      <header>
        <h3>${escapeHtml(observer.name || t("packet.unknownObserver"))}</h3>
        <small>${escapeHtml(observer.iata || "")} · ${t(position.approx ? "observers.approx" : "observers.exact")}</small>
      </header>
      <dl>${rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd>`).join("")}</dl>
    </section>
  `;
}

export function observerClusterPopupHtml(observers, position) {
  const rows = observers.map((observer) => {
    const health = observerHealth(observer);
    const packets = Number.isFinite(Number(observer.packetsLastHour)) ? formatNumber(Number(observer.packetsLastHour)) : "—";
    const detail = observerDetailRows(observer)
      .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd>`)
      .join("");
    return `
      <li>
        <details>
          <summary>
            <b><i class="observer-dot ${health}"></i>${escapeHtml(observer.name || t("packet.unknownObserver"))}</b>
            <small>${escapeHtml(t(`network.${health}`))} · ${packets} pkt/h</small>
          </summary>
          <dl class="observer-detail-dl">${detail}</dl>
        </details>
      </li>
    `;
  }).join("");
  const title = position.approx
    ? `≈ ${escapeHtml(observers[0].iata || "")} · ${tCount("units.observers", observers.length)}`
    : tCount("units.observers", observers.length);
  return `
    <section class="observer-popup-card observer-cluster-card">
      <header>
        <h3>${title}</h3>
        <small>${t(position.approx ? "observers.approx" : "observers.exact")}</small>
      </header>
      <ul class="observer-cluster-list">${rows}</ul>
    </section>
  `;
}

export function groupObservers(observers, nodeByKey) {
  const groups = new Map();
  for (const observer of observers) {
    const position = observerPosition(observer, nodeByKey);
    if (!position) continue;
    const key = `${position.lat.toFixed(5)},${position.lon.toFixed(5)}`;
    const group = groups.get(key);
    if (group) {
      group.observers.push(observer);
      group.position = { ...group.position, approx: group.position.approx && position.approx };
    } else {
      groups.set(key, { observers: [observer], position });
    }
  }
  return [...groups.values()];
}

export function createObserverMapLayer({ L, map, state, layer, scheduleMarkers = () => {} }) {
  let singleMarkers = [];

  function groups() {
    return groupObservers(state.observers, state.nodeByKey);
  }

  function nearestMarker(event) {
    if (!map || !singleMarkers.length) return null;
    if (!state.showObservers) return null;
    if (typeof map.hasLayer === "function" && !map.hasLayer(layer)) return null;
    const point = event.containerPoint || (event.latlng ? map.latLngToContainerPoint(event.latlng) : null);
    if (!point) return null;
    let nearest = null;
    let nearestDistance = Infinity;
    for (const entry of singleMarkers) {
      const markerPoint = map.latLngToContainerPoint(entry.latlng);
      const distance = Math.hypot(markerPoint.x - point.x, markerPoint.y - point.y);
      if (distance <= entry.radius + 3 && distance < nearestDistance) {
        nearest = entry;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  if (typeof map?.on === "function") {
    map.on("click", (event) => {
      const nearest = nearestMarker(event);
      if (!nearest) return;
      nearest.marker.openPopup();
    });
  }

  function render() {
    layer.clearLayers();
    singleMarkers = [];
    for (const { observers, position } of groups()) {
      if (position.approx) {
        L.circle([position.lat, position.lon], {
          radius: 25000,
          color: "#b07a2a",
          weight: 1,
          opacity: 0.5,
          dashArray: "4 7",
          fillColor: "#d18a1f",
          fillOpacity: 0.07,
          interactive: false,
          className: "observer-approx-circle",
          webglHitOnly: true,
        }).addTo(layer);
      }
      if (observers.length > 1) {
        const clusterMarker = L.circleMarker([position.lat, position.lon], {
          radius: 11,
          color: "#d18a1f",
          weight: 1.4,
          dashArray: position.approx ? "3 3" : null,
          fillColor: "#f5c06a",
          fillOpacity: 0.28,
          pane: "observerPane",
          className: "observer-circle-marker observer-cluster-marker",
          webglHitOnly: true,
        })
          .bindTooltip(`${position.approx ? `≈ ${observers[0].iata} · ` : ""}${tCount("units.observers", observers.length)}`, {
            className: "node-tooltip",
            direction: "top",
          })
          .bindPopup(observerClusterPopupHtml(observers, position), {
            className: "observer-popup",
            maxWidth: 360,
            minWidth: 300,
            autoPan: true,
          })
          .on("click", (event) => {
            L.DomEvent.stopPropagation(event);
            clusterMarker.openPopup();
          })
          .on("popupopen", (event) => {
            const root = event.popup.getElement();
            if (root) {
              L.DomEvent.disableClickPropagation(root);
              L.DomEvent.disableScrollPropagation(root);
            }
          })
          .addTo(layer);
        singleMarkers.push({
          marker: clusterMarker,
          latlng: { lat: position.lat, lon: position.lon },
          radius: 11,
        });
        continue;
      }
      const observer = observers[0];
      const radius = 11;
      const marker = L.circleMarker([position.lat, position.lon], {
        radius,
        color: "#d18a1f",
        weight: 1.4,
        dashArray: position.approx ? "3 3" : null,
        fillColor: "#f5c06a",
        fillOpacity: 0.28,
        pane: "observerPane",
        className: "observer-circle-marker",
        webglHitOnly: true,
      })
        .bindTooltip(`${position.approx ? "≈ " : ""}${observer.name || t("packet.unknownObserver")}`, {
          className: "node-tooltip",
          direction: "top",
        })
        .bindPopup(observerPopupHtml(observer, position), {
          className: "observer-popup",
          maxWidth: 320,
          minWidth: 250,
          autoPan: true,
        })
        .addTo(layer);
      singleMarkers.push({
        marker,
        latlng: { lat: position.lat, lon: position.lon },
        radius,
      });
    }
    scheduleMarkers();
  }

  return { groups, render };
}
