import L from "leaflet";
import { CLEAR, PARTIAL } from "./coverage.js";
import { formatDecimal, formatNumber, t } from "./i18n.js";

export function createCoverageController({ elements, state, map, disableLos }) {
  const coverage = {
    center: null,
    computeId: 0,
    imageUrl: null,
    marker: null,
    overlay: null,
    worker: null,
  };

  const coverageInputs = [elements.coverageAntenna, elements.coverageRadius, elements.coverageFrequency];

  function coverageSettings() {
    const antenna = Math.min(300, Math.max(1, Number(elements.coverageAntenna.value) || 10));
    const radius = Math.min(200, Math.max(3, Number(elements.coverageRadius.value) || 100));
    const frequency = Math.min(6000, Math.max(100, Number(elements.coverageFrequency.value) || 868));
    return { antenna, radius, frequency };
  }

  function cancelCoverageCompute() {
    coverage.computeId += 1;
    if (coverage.worker) {
      coverage.worker.terminate();
      coverage.worker = null;
    }
  }

  function clearCoverageOverlay() {
    if (coverage.overlay) {
      map.removeLayer(coverage.overlay);
      coverage.overlay = null;
    }
    if (coverage.imageUrl) {
      URL.revokeObjectURL(coverage.imageUrl);
      coverage.imageUrl = null;
    }
  }

  function clearCoverageMarker() {
    if (coverage.marker) {
      map.removeLayer(coverage.marker);
      coverage.marker = null;
    }
  }

  function setCoverageStatus(text) {
    elements.coverageStatus.textContent = text || "";
  }

  function setCoverageMode(on) {
    const next = Boolean(on);
    if (next && state.losMode) disableLos();
    state.coverageMode = next;
    elements.coverageToggle.classList.toggle("active", next);
    elements.coverageToggle.setAttribute("aria-pressed", String(next));
    elements.coverageHint.hidden = !next;
    elements.coverageHint.textContent = next ? t("coverage.hint") : "";
    map.getContainer().style.cursor = next || state.losMode ? "crosshair" : "";
    if (!next) {
      cancelCoverageCompute();
      clearCoverageOverlay();
      clearCoverageMarker();
      coverage.center = null;
      setCoverageStatus("");
      elements.coverageSummary.textContent = "";
      if (elements.coverageDialog.open) elements.coverageDialog.close();
    }
  }

  function mercatorY(latDeg) {
    const rad = (latDeg * Math.PI) / 180;
    return Math.log(Math.tan(Math.PI / 4 + rad / 2));
  }

  function renderCoverage(result) {
    const center = result.center;
    const radiusKm = result.radiusKm;
    if (!Number.isFinite(result.centerGroundM)) {
      clearCoverageOverlay();
      elements.coverageSummary.textContent = "";
      setCoverageStatus(t("coverage.noTerrain"));
      return;
    }
    const size = 560;
    const latDelta = radiusKm / 111.32;
    const lonDelta = radiusKm / (111.32 * Math.max(0.05, Math.cos((center.lat * Math.PI) / 180)));
    const north = center.lat + latDelta;
    const south = center.lat - latDelta;
    const west = center.lon - lonDelta;
    const east = center.lon + lonDelta;
    const mercNorth = mercatorY(north);
    const mercSouth = mercatorY(south);
    const cosLat = Math.cos((center.lat * Math.PI) / 180);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    const image = context.createImageData(size, size);
    const pixels = image.data;
    const maxDistanceM = radiusKm * 1000;

    for (let py = 0; py < size; py += 1) {
      const merc = mercNorth + ((mercSouth - mercNorth) * py) / (size - 1);
      const lat = ((2 * Math.atan(Math.exp(merc)) - Math.PI / 2) * 180) / Math.PI;
      const northM = (lat - center.lat) * 110540;
      for (let px = 0; px < size; px += 1) {
        const lon = west + ((east - west) * px) / (size - 1);
        const eastM = (lon - center.lon) * 111320 * cosLat;
        const distanceM = Math.hypot(northM, eastM);
        const offset = (py * size + px) * 4;
        if (distanceM > maxDistanceM) continue;
        const azimuth = ((Math.atan2(eastM, northM) * 180) / Math.PI + 360) % 360;
        const ray = Math.min(result.rays - 1, Math.floor((azimuth / 360) * result.rays));
        const sample = Math.min(result.samples - 1, Math.max(0, Math.floor(distanceM / result.stepM) - 1));
        const status = result.statuses[ray * result.samples + sample];
        if (status === CLEAR) {
          pixels[offset] = 46;
          pixels[offset + 1] = 160;
          pixels[offset + 2] = 67;
          pixels[offset + 3] = 140;
        } else if (status === PARTIAL) {
          pixels[offset] = 224;
          pixels[offset + 1] = 145;
          pixels[offset + 2] = 30;
          pixels[offset + 3] = 150;
        } else if (status === 3) {
          pixels[offset] = 120;
          pixels[offset + 1] = 130;
          pixels[offset + 2] = 126;
          pixels[offset + 3] = 45;
        }
      }
    }

    context.putImageData(image, 0, 0);
    clearCoverageOverlay();
    coverage.overlay = L.imageOverlay(canvas.toDataURL("image/png"), [[south, west], [north, east]], {
      opacity: 1,
      interactive: false,
      className: "coverage-overlay",
    }).addTo(map);
    const area = result.visibleAreaKm2 + result.partialAreaKm2;
    elements.coverageSummary.textContent = t("coverage.summary", {
      ground: Number.isFinite(result.centerGroundM) ? formatNumber(Math.round(result.centerGroundM)) : "—",
      distance: formatDecimal(result.maxDistanceKm, 1),
      area: formatNumber(Math.round(area)),
    });
    setCoverageStatus(t("coverage.done", { tiles: result.tiles }));
  }

  async function computeCoverage() {
    if (!coverage.center) return;
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
      setCoverageStatus(t("coverage.unsupported"));
      return;
    }
    const settings = coverageSettings();
    elements.coverageAntenna.value = String(settings.antenna);
    elements.coverageRadius.value = String(settings.radius);
    elements.coverageFrequency.value = String(settings.frequency);
    clearCoverageOverlay();
    setCoverageStatus(t("coverage.loading", { loaded: 0, total: "?" }));
    elements.coverageSummary.textContent = "";
    cancelCoverageCompute();
    const computeId = coverage.computeId;
    const worker = new Worker(new URL("./coverage-worker.js", import.meta.url), { type: "module" });
    coverage.worker = worker;
    worker.onmessage = (event) => {
      if (computeId !== coverage.computeId) return;
      const data = event.data || {};
      if (data.type === "progress") {
        setCoverageStatus(t("coverage.loading", { loaded: data.loaded, total: data.total }));
        return;
      }
      if (data.type === "compute") {
        setCoverageStatus(t("coverage.computing"));
        return;
      }
      if (data.type === "error") {
        setCoverageStatus(t("coverage.failed"));
        worker.terminate();
        if (coverage.worker === worker) coverage.worker = null;
        return;
      }
      if (data.type === "done") {
        renderCoverage({ ...data, center: coverage.center, radiusKm: settings.radius });
        worker.terminate();
        if (coverage.worker === worker) coverage.worker = null;
      }
    };
    worker.onerror = () => {
      if (computeId !== coverage.computeId) return;
      setCoverageStatus(t("coverage.failed"));
      worker.terminate();
      if (coverage.worker === worker) coverage.worker = null;
    };
    worker.postMessage({
      center: coverage.center,
      radiusKm: settings.radius,
      antennaM: settings.antenna,
      frequencyMHz: settings.frequency,
      azimuthSteps: 720,
      samplesPerRay: 300,
    });
  }

  function handleCoverageClick(latlng) {
    coverage.center = { lat: latlng.lat, lon: latlng.lng };
    if (!coverage.marker) {
      coverage.marker = L.circleMarker([latlng.lat, latlng.lng], {
        radius: 7,
        color: "#1f6fb2",
        weight: 3,
        fillColor: "#ffffff",
        fillOpacity: 1,
        interactive: false,
        pane: "markerPane",
      }).addTo(map);
    } else {
      coverage.marker.setLatLng([latlng.lat, latlng.lng]);
    }
    if (!elements.coverageDialog.open) elements.coverageDialog.show();
    void computeCoverage();
  }

  elements.coverageToggle.addEventListener("click", () => {
    if (state.coverageMode) setCoverageMode(false);
    else {
      setCoverageMode(true);
      setCoverageStatus(t("coverage.hint"));
    }
  });

  elements.coverageClose.addEventListener("click", () => elements.coverageDialog.close());
  elements.coverageDialog.addEventListener("close", () => {
    if (state.coverageMode) setCoverageMode(false);
  });
  elements.coverageRecompute.addEventListener("click", () => void computeCoverage());
  for (const input of coverageInputs) {
    input.addEventListener("change", () => {
      if (coverageInputs.every((field) => Number.isFinite(field.valueAsNumber) && field.validity.valid)) {
        void computeCoverage();
      }
    });
  }

  return { handleCoverageClick, setCoverageMode };
}
