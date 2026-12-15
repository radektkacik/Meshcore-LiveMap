import L from "leaflet";
import { escapeHtml } from "../html.mjs";
import { createElevationService, ElevationError } from "./elevation.js";
import { formatDecimal, getLocale, roleLabel, t } from "./i18n.js";
import { analyzePath, interpolatePath, nearestOnPath, profilePointAt } from "./los.js";
import { nodeMatchesQuery, parseNodeQuery } from "./node-model.js";

export function createLosController({
  elements, state, map, routeSvgRenderer, elevationEndpoint, initialParams,
  copyText, findNodeEntry, nodeIsActive, disableCoverage,
}) {
  const los = {
    abortController: null,
    chartScale: null,
    computeId: 0,
    timer: null,
    cursorMarker: null,
    endpoints: null,
    fraction: 0.6,
    markers: [],
    nodeKeys: [null, null],
    profile: null,
    recomputeButton: document.querySelector("#los-recompute"),
    samples: null,
  };

  const losLayer = L.layerGroup().addTo(map);
  const losMarkerLayer = L.layerGroup().addTo(map);

  const LOS_SAMPLE_COUNT = 100;
  const LOS_NODE_INPUTS = [elements.losNodeA, elements.losNodeB];
  const LOS_NODE_RESULTS = [elements.losResultsA, elements.losResultsB];

  function losOptions() {
    const frequencyMhz = Number(elements.losFrequency.value) || 869.525;
    return {
      antennaAM: Math.max(1, Number(elements.losAntennaA.value) || 2),
      antennaBM: Math.max(1, Number(elements.losAntennaB.value) || 2),
      frequencyGhz: Math.max(0.1, frequencyMhz / 1000),
    };
  }

  function recomputeLos() {
    if (!los.samples || !los.endpoints || !elements.losDialog.open) return;
    const [a, b] = los.endpoints;
    renderLosResult(a, b, analyzePath(los.samples, losOptions()));
  }

  function setLosStatus(text) {
    elements.losHint.textContent = text || "";
  }

  function clearLosDrawing() {
    losLayer.clearLayers();
    los.cursorMarker = null;
  }

  function updateLosActions() {
    elements.losShare.disabled = !(los.markers[0] && los.markers[1]);
  }

  function hideLosResults(index) {
    if (index == null) {
      for (const results of LOS_NODE_RESULTS) results.hidden = true;
      return;
    }
    LOS_NODE_RESULTS[index].hidden = true;
  }

  function clearLosMarkers() {
    losMarkerLayer.clearLayers();
    los.markers = [];
    los.nodeKeys = [null, null];
    for (const input of LOS_NODE_INPUTS) input.value = "";
    hideLosResults();
    updateLosActions();
    renderLosBudget();
  }

  function createLosMarker(latlng, label, index, node = null) {
    if (los.markers[index]) losMarkerLayer.removeLayer(los.markers[index]);
    const marker = L.marker(latlng, {
      draggable: true,
      keyboard: false,
      bubblingMouseEvents: false,
      icon: L.divIcon({ className: "los-point", html: label, iconSize: [22, 22], iconAnchor: [11, 11] }),
    });
    if (node) {
      marker.bindTooltip(t("los.pointTooltip", {
        label,
        name: escapeHtml(node.name || t("common.unknownNode")),
        role: escapeHtml(roleLabel(node.role)),
      }), {
        className: "node-tooltip",
      });
    }
    const container = map.getContainer();
    marker.on("dragstart", () => {
      invalidateLos();
      container.classList.add("los-dragging");
      marker.unbindTooltip();
      los.nodeKeys[index] = null;
      LOS_NODE_INPUTS[index].value = "";
    });
    marker.on("dragend", () => {
      scheduleLos();
      // Až po kliknutí (mouseup) zase povolíme vrstvy, aby nod pod kurzorem nechytil klik.
      setTimeout(() => container.classList.remove("los-dragging"), 0);
    });
    marker.addTo(losMarkerLayer);
    los.markers[index] = marker;
    los.nodeKeys[index] = node?.public_key?.toUpperCase() || null;
    LOS_NODE_INPUTS[index].value = node ? (node.name || t("common.unknownNode")) : "";
    updateLosActions();
  }

  function losRepeaterMatches(value) {
    const { query, hexQuery } = parseNodeQuery(value);
    if ((!query || query.length < 2) && hexQuery.length < 2) return [];
    return state.nodeMarkers
      .filter((entry) => (entry.node.role || "unknown") === "repeater")
      .filter((entry) => nodeMatchesQuery(entry.node, query, hexQuery))
      .sort((a, b) => Number(nodeIsActive(b.node))
        - Number(nodeIsActive(a.node))
        || String(a.node.name || "").localeCompare(String(b.node.name || ""), getLocale()))
      .slice(0, 8);
  }

  function renderLosResults(index, entries) {
    const results = LOS_NODE_RESULTS[index];
    results.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "los-picker-empty";
      empty.textContent = t("los.noResults");
      results.appendChild(empty);
    } else {
      for (const entry of entries) {
        const button = document.createElement("button");
        button.type = "button";
        const active = nodeIsActive(entry.node);
        button.innerHTML = `<strong>${escapeHtml(entry.node.name || t("common.unknownNode"))}</strong><small>${escapeHtml(roleLabel(entry.node.role))} · ${active ? t("common.active") : t("common.inactive")}</small>`;
        button.addEventListener("click", () => {
          LOS_NODE_INPUTS[index].value = entry.node.name || t("common.unknownNode");
          hideLosResults(index);
          setLosEndpoint(index, entry.marker.getLatLng(), entry.node);
        });
        results.appendChild(button);
      }
    }
    results.hidden = false;
  }

  function updateLosResults(index) {
    const value = LOS_NODE_INPUTS[index].value.trim();
    const { query, hexQuery } = parseNodeQuery(value);
    if ((query.length < 2) && (hexQuery.length < 2)) {
      hideLosResults(index);
      return;
    }
    renderLosResults(index, losRepeaterMatches(value));
  }

  function bindLosPicker(index) {
    const input = LOS_NODE_INPUTS[index];
    input.addEventListener("input", () => updateLosResults(index));
    input.addEventListener("focus", () => updateLosResults(index));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        hideLosResults(index);
        input.blur();
        return;
      }
      if (event.key !== "Enter") return;
      const first = LOS_NODE_RESULTS[index].querySelector("button");
      if (!first) return;
      event.preventDefault();
      first.click();
    });
  }

  function cancelLos() {
    los.computeId++;
    clearTimeout(los.timer);
    los.timer = null;
    los.abortController?.abort();
    los.abortController = null;
  }

  function invalidateLos() {
    cancelLos();
    los.profile = null;
    los.samples = null;
    los.endpoints = null;
    los.chartScale = null;
    clearLosCursor();
    clearLosDrawing();
    elements.losSummary.textContent = "";
    elements.losChart.replaceChildren();
    renderLosBudget();
  }

  function scheduleLos() {
    if (!los.markers[0] || !los.markers[1]) return;
    clearTimeout(los.timer);
    setLosStatus(t("los.calculating"));
    los.timer = setTimeout(() => void computeLos(), 150);
  }

  function setLosEndpoint(index, latlng, node = null) {
    invalidateLos();
    createLosMarker(latlng, index === 0 ? "A" : "B", index, node);
    if (los.markers[0] && los.markers[1]) {
      scheduleLos();
    } else if (index === 0) {
      setLosStatus(node
        ? t("los.pointA", {
          name: node.name || t("common.unknownNode"),
          role: roleLabel(node.role),
        })
        : t("los.pointBHint"));
    } else {
      setLosStatus(t("los.firstHint"));
    }
  }

  function renderLosBudget(result = null) {
    const summary = elements.losBudgetSummary;
    if (!summary) return;
    const endpoints = los.endpoints;
    const distanceKm = result?.distanceKm
      ?? (endpoints ? map.distance([endpoints[0].lat, endpoints[0].lon], [endpoints[1].lat, endpoints[1].lon]) / 1000 : 0);
    if (!endpoints || !(distanceKm > 0)) {
      summary.textContent = t("los.budgetNoPath");
      summary.className = "los-budget-summary";
      return;
    }
    const frequencyMhz = Number(elements.losFrequency.value) || 869.525;
    const txPower = Number(elements.losTxPower.value);
    const gainA = Number(elements.losGainA.value);
    const gainB = Number(elements.losGainB.value);
    const lossA = Number(elements.losLossA.value);
    const lossB = Number(elements.losLossB.value);
    const sensitivity = Number(elements.losSensitivity.value);
    const required = Number(elements.losRequiredMargin.value);
    const values = [txPower, gainA, gainB, lossA, lossB, sensitivity, required];
    if (values.some((value) => !Number.isFinite(value))) {
      summary.textContent = t("los.budgetNoPath");
      summary.className = "los-budget-summary";
      return;
    }
    const fspl = 32.44 + 20 * Math.log10(distanceKm) + 20 * Math.log10(frequencyMhz);
    const rx = txPower + gainA + gainB - lossA - lossB - fspl;
    const margin = rx - sensitivity;
    const reserve = margin - required;
    const status = margin < 0 ? "fail" : (reserve < 0 ? "tight" : "ok");
    const statusKey = status === "fail" ? "los.budgetFail" : status === "tight" ? "los.budgetTight" : "los.budgetOk";
    summary.textContent = `${t("los.budgetSummary", {
      fspl: formatDecimal(fspl, 1),
      rx: formatDecimal(rx, 1),
      margin: formatDecimal(margin, 1),
      reserve: formatDecimal(reserve, 1),
    })} · ${t(statusKey)}`;
    summary.className = `los-budget-summary ${status}`;
  }

  function losShareUrl() {
    const a = los.markers[0]?.getLatLng();
    const b = los.markers[1]?.getLatLng();
    if (!a || !b) return null;
    const url = new URL(location.href);
    url.searchParams.delete("node");
    url.searchParams.delete("sheet");
    url.searchParams.set("los", [a.lat, a.lng, b.lat, b.lng].map((value) => value.toFixed(6)).join(","));
    url.searchParams.set("losF", elements.losFrequency.value || "869.525");
    url.searchParams.set("losA", elements.losAntennaA.value || "2");
    url.searchParams.set("losB", elements.losAntennaB.value || "2");
    url.searchParams.set("losTx", elements.losTxPower.value || "22");
    url.searchParams.set("losGA", elements.losGainA.value || "3");
    url.searchParams.set("losGB", elements.losGainB.value || "3");
    url.searchParams.set("losLA", elements.losLossA.value || "1");
    url.searchParams.set("losLB", elements.losLossB.value || "1");
    url.searchParams.set("losSens", elements.losSensitivity.value || "-137");
    url.searchParams.set("losMargin", elements.losRequiredMargin.value || "10");
    if (los.nodeKeys[0]) url.searchParams.set("losNodeA", los.nodeKeys[0]);
    else url.searchParams.delete("losNodeA");
    if (los.nodeKeys[1]) url.searchParams.set("losNodeB", los.nodeKeys[1]);
    else url.searchParams.delete("losNodeB");
    url.searchParams.set("lang", getLocale());
    return url.toString();
  }

  async function shareLosLink() {
    const url = losShareUrl();
    if (!url) return;
    const copied = await copyText(url);
    setLosStatus(copied ? t("los.linkCopied") : t("common.copyFailed"));
  }

  function parseLosLink() {
    const raw = initialParams.get("los");
    if (!raw) return null;
    const values = raw.split(",").map(Number);
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) return null;
    const [latA, lonA, latB, lonB] = values;
    if (Math.abs(latA) > 90 || Math.abs(latB) > 90 || Math.abs(lonA) > 180 || Math.abs(lonB) > 180) return null;
    const numeric = (name) => {
      const raw = initialParams.get(name);
      if (raw == null || raw === "") return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    };
    return {
      points: [{ lat: latA, lon: lonA }, { lat: latB, lon: lonB }],
      frequency: numeric("losF"),
      antennaA: numeric("losA"),
      antennaB: numeric("losB"),
      budget: {
        txPower: numeric("losTx"),
        gainA: numeric("losGA"),
        gainB: numeric("losGB"),
        lossA: numeric("losLA"),
        lossB: numeric("losLB"),
        sensitivity: numeric("losSens"),
        required: numeric("losMargin"),
      },
      nodeKeys: [initialParams.get("losNodeA"), initialParams.get("losNodeB")],
    };
  }

  function initSharedLos(link) {
    setLosMode(true);
    if (link.frequency != null) elements.losFrequency.value = String(link.frequency);
    if (link.antennaA != null) elements.losAntennaA.value = String(link.antennaA);
    if (link.antennaB != null) elements.losAntennaB.value = String(link.antennaB);
    const budgetFields = {
      txPower: elements.losTxPower,
      gainA: elements.losGainA,
      gainB: elements.losGainB,
      lossA: elements.losLossA,
      lossB: elements.losLossB,
      sensitivity: elements.losSensitivity,
      required: elements.losRequiredMargin,
    };
    for (const [key, input] of Object.entries(budgetFields)) {
      if (link.budget?.[key] != null) input.value = String(link.budget[key]);
    }
    const entries = link.nodeKeys.map((key) => (key ? findNodeEntry(key) : null));
    const latlngs = link.points.map((point, index) => (
      entries[index] ? entries[index].marker.getLatLng() : L.latLng(point.lat, point.lon)
    ));
    setLosEndpoint(0, latlngs[0], entries[0]?.node || null);
    setLosEndpoint(1, latlngs[1], entries[1]?.node || null);
    const bounds = L.latLngBounds(latlngs);
    if (bounds.isValid()) map.fitBounds(bounds, { maxZoom: 12, padding: [40, 40] });
  }

  const elevationService = createElevationService({ endpoint: elevationEndpoint });

  function losSegmentColor(point, fraction) {
    if (point.clearanceM < 0) return "#d1374d";
    if (point.clearanceM < fraction * point.fresnelM) return "#e3911c";
    return "#2bbf88";
  }

  function renderLosChart(result) {
    const width = 600;
    const height = 170;
    const pad = 10;
    const fraction = result.fresnelFraction || 0.6;
    const values = result.profile.flatMap((point) => [
      point.effectiveTerrainM,
      point.lineM + point.fresnelM,
      point.lineM - point.fresnelM,
    ]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(1, max - min);
    const x = (index) => pad + (width - 2 * pad) * (index / Math.max(1, result.profile.length - 1));
    const y = (value) => height - pad - (height - 2 * pad) * ((value - min) / span);
    const terrain = result.profile.map((point, index) => `${x(index).toFixed(1)},${y(point.effectiveTerrainM).toFixed(1)}`).join(" ");
    const line = result.profile.map((point, index) => `${x(index).toFixed(1)},${y(point.lineM).toFixed(1)}`).join(" ");
    const bandUpper = result.profile.map((point, index) => `${x(index).toFixed(1)},${y(point.lineM + fraction * point.fresnelM).toFixed(1)}`).join(" ");
    const bandLower = result.profile
      .map((point, index) => ({ point, index }))
      .reverse()
      .map(({ point, index }) => `${x(index).toFixed(1)},${y(point.lineM - fraction * point.fresnelM).toFixed(1)}`)
      .join(" ");
    const fullUpper = result.profile.map((point, index) => `${x(index).toFixed(1)},${y(point.lineM + point.fresnelM).toFixed(1)}`).join(" ");
    const fullLower = result.profile
      .map((point, index) => ({ point, index }))
      .reverse()
      .map(({ point, index }) => `${x(index).toFixed(1)},${y(point.lineM - point.fresnelM).toFixed(1)}`)
      .join(" ");
    const area = `${pad},${height - pad} ${terrain} ${width - pad},${height - pad}`;
    const blockers = result.profile.slice(1, -1).map((point, offset) => {
      const index = offset + 1;
      if (point.clearanceM >= fraction * point.fresnelM) return "";
      const color = point.clearanceM < 0 ? "#d1374d" : "#e3911c";
      return `<circle cx="${x(index).toFixed(1)}" cy="${y(point.effectiveTerrainM).toFixed(1)}" r="3" fill="${color}" />`;
    }).join("");
    los.chartScale = { count: result.profile.length, height, pad, width, x, y };
    return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${t("los.chartLabel")}">
      <polygon points="${fullUpper} ${fullLower}" fill="rgba(40,127,201,0.07)" />
      <polygon points="${bandUpper} ${bandLower}" fill="rgba(40,127,201,0.16)" />
      <polygon points="${area}" fill="rgba(7,142,98,0.16)" />
      <polyline points="${terrain}" fill="none" stroke="#5b6b73" stroke-width="1.5" />
      <polyline points="${line}" fill="none" stroke="#246fc4" stroke-width="2" stroke-dasharray="5 5" />
      ${blockers}
      <g class="los-cursor" style="display:none">
        <line class="los-cursor-bar" x1="0" y1="0" x2="0" y2="0" stroke="#17271f" stroke-width="1" stroke-dasharray="3 3" />
        <circle class="los-cursor-line-dot" cx="0" cy="0" r="3.2" fill="#246fc4" stroke="#fff" stroke-width="1.5" />
        <circle class="los-cursor-ground-dot" cx="0" cy="0" r="3.2" fill="#5b6b73" stroke="#fff" stroke-width="1.5" />
      </g>
    </svg>`;
  }

  function clearLosCursor() {
    if (los.cursorMarker) {
      losLayer.removeLayer(los.cursorMarker);
      los.cursorMarker = null;
    }
    const group = elements.losChart.querySelector(".los-cursor");
    if (group) group.style.display = "none";
    elements.losHover.textContent = "";
  }

  function showLosCursor(point) {
    if (!los.cursorMarker) {
      los.cursorMarker = L.circleMarker([point.lat, point.lon], {
        renderer: routeSvgRenderer,
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#17271f",
        fillOpacity: 1,
        interactive: false,
      }).addTo(losLayer);
    } else {
      los.cursorMarker.setLatLng([point.lat, point.lon]);
    }
    const scale = los.chartScale;
    const group = elements.losChart.querySelector(".los-cursor");
    if (scale && group) {
      const index = Math.max(0, Math.min(scale.count - 1, point.index + point.t));
      const cursorX = scale.x(index);
      const groundY = scale.y(point.effectiveTerrainM);
      const lineY = scale.y(point.lineM);
      group.style.display = "";
      const bar = group.querySelector(".los-cursor-bar");
      bar.setAttribute("x1", cursorX.toFixed(1));
      bar.setAttribute("x2", cursorX.toFixed(1));
      bar.setAttribute("y1", Math.min(groundY, lineY).toFixed(1));
      bar.setAttribute("y2", Math.max(groundY, lineY).toFixed(1));
      const lineDot = group.querySelector(".los-cursor-line-dot");
      lineDot.setAttribute("cx", cursorX.toFixed(1));
      lineDot.setAttribute("cy", lineY.toFixed(1));
      const groundDot = group.querySelector(".los-cursor-ground-dot");
      groundDot.setAttribute("cx", cursorX.toFixed(1));
      groundDot.setAttribute("cy", groundY.toFixed(1));
    }
    const status = point.clearanceM < 0
      ? t("los.status.terrain")
      : (point.clearanceM < (los.fraction || 0.6) * point.fresnelM ? t("los.status.fresnel") : t("los.status.clear"));
    elements.losHover.textContent = t("los.hover", {
      distance: point.distanceKm.toFixed(1),
      terrain: point.terrainM.toFixed(0),
      line: point.lineM.toFixed(0),
      clearance: point.clearanceM.toFixed(1),
      status,
    });
  }

  function handleLosHover(event) {
    if (!los.profile || !elements.losDialog.open) return;
    const point = nearestOnPath(los.profile, event.latlng.lat, event.latlng.lng);
    if (point) showLosCursor(point);
  }

  function handleLosChartHover(event) {
    if (!los.profile || !elements.losDialog.open || !los.chartScale) return;
    const svg = elements.losChart.querySelector("svg");
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const scale = los.chartScale;
    const svgX = ((event.clientX - rect.left) / rect.width) * scale.width;
    const fraction = (svgX - scale.pad) / Math.max(1, scale.width - 2 * scale.pad);
    const index = fraction * (scale.count - 1);
    const point = profilePointAt(los.profile, index);
    if (point) showLosCursor(point);
  }

  function renderLosResult(a, b, result) {
    clearLosDrawing();
    los.cursorMarker = null;
    los.profile = result.profile;
    los.fraction = result.fresnelFraction || 0.6;
    const fraction = los.fraction;
    for (let index = 0; index < result.profile.length - 1; index += 1) {
      const from = result.profile[index];
      const to = result.profile[index + 1];
      L.polyline([[from.lat, from.lon], [to.lat, to.lon]], {
        renderer: routeSvgRenderer,
        color: losSegmentColor(from, fraction),
        weight: 4,
        opacity: 0.95,
      }).addTo(losLayer);
    }
    const status = !result.clear
      ? t("los.result.blocked")
      : (result.fresnelClear ? t("los.result.clear") : t("los.result.fresnel"));
    elements.losSummary.textContent = t("los.summary", {
      distance: result.distanceKm.toFixed(1),
      fresnel: result.fresnelM.toFixed(0),
      clearance: result.minClearanceM.toFixed(1),
      fresnelClearance: result.minFresnelClearanceM.toFixed(1),
      status,
    });
    elements.losChart.innerHTML = renderLosChart(result);
    renderLosBudget(result);
    if (!elements.losDialog.open) elements.losDialog.show();
    updateLosActions();
  }

  async function computeLos(allowRetry = true) {
    if (!state.losMode || !los.markers[0] || !los.markers[1]) return;
    cancelLos();
    const computeId = los.computeId;
    los.abortController = new AbortController();
    const a = los.markers[0].getLatLng();
    const b = los.markers[1].getLatLng();
    los.endpoints = [{ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng }];
    setLosStatus(t("los.calculating"));
    try {
      const { points } = interpolatePath(los.endpoints[0], los.endpoints[1], LOS_SAMPLE_COUNT);
      const elevations = await elevationService.fetchElevations(points, los.abortController.signal);
      if (computeId !== los.computeId) return;
      if (elevations.some((value) => value == null || !Number.isFinite(Number(value)))) {
        setLosStatus(t("los.someMissing"));
        return;
      }
      const samples = points.map((point, index) => ({
        distanceKm: point.distanceKm,
        lat: point.lat,
        lon: point.lon,
        terrainM: Number(elevations[index]),
      }));
      los.samples = samples;
      renderLosResult(los.endpoints[0], los.endpoints[1], analyzePath(samples, losOptions()));
      setLosStatus(t("los.dragHint"));
    } catch (error) {
      if (computeId !== los.computeId || error?.name === "AbortError") return;
      console.error("LOS se nepodařilo spočítat", error);
      if (error instanceof ElevationError && error.retryAfterMs > 0) {
        const seconds = Math.max(1, Math.ceil(error.retryAfterMs / 1000));
        if (allowRetry && error.status === 429 && error.retryAfterMs <= 120_000) {
          setLosStatus(t("los.retryScheduled", { seconds }));
          los.timer = setTimeout(() => {
            if (computeId === los.computeId) void computeLos(false);
          }, error.retryAfterMs + 50);
        } else {
          setLosStatus(t("los.rateLimited", { seconds }));
        }
      } else {
        setLosStatus(t("los.loadFailed"));
      }
    }
  }

  async function handleLosClick(latlng, node = null) {
    if (los.markers[0] && los.markers[1]) {
      clearLosMarkers();
      if (elements.losDialog.open) elements.losDialog.close();
    }
    if (!los.markers[0]) {
      setLosEndpoint(0, latlng, node);
      return;
    }
    setLosEndpoint(1, latlng, node);
  }

  function setLosMode(on) {
    if (on && state.coverageMode) disableCoverage();
    state.losMode = Boolean(on);
    elements.losToggle.classList.toggle("active", state.losMode);
    elements.losToggle.setAttribute("aria-pressed", String(state.losMode));
    elements.losHint.hidden = !state.losMode;
    map.getContainer().style.cursor = state.losMode ? "crosshair" : "";
    invalidateLos();
    clearLosMarkers();
    if (elements.losDialog.open) elements.losDialog.close();
    if (state.losMode) {
      setLosStatus(t("los.firstHint"));
      elements.losDialog.show();
    }
  }

  elements.losToggle.addEventListener("click", () => setLosMode(!state.losMode));

  los.recomputeButton.addEventListener("click", () => void computeLos());
  elements.losClose.addEventListener("click", () => elements.losDialog.close());
  elements.losDialog.addEventListener("close", clearLosCursor);
  elements.losChart.addEventListener("mousemove", handleLosChartHover);
  elements.losChart.addEventListener("mouseleave", clearLosCursor);
  elements.losShare.addEventListener("click", () => void shareLosLink());
  const refreshLosInputs = () => {
    if (los.samples && los.endpoints) recomputeLos();
    else renderLosBudget();
  };
  elements.losFrequency.addEventListener("input", refreshLosInputs);
  for (const input of [
    elements.losAntennaA,
    elements.losAntennaB,
    elements.losTxPower,
    elements.losGainA,
    elements.losGainB,
    elements.losLossA,
    elements.losLossB,
    elements.losSensitivity,
    elements.losRequiredMargin,
  ]) {
    input.addEventListener("input", refreshLosInputs);
  }
  bindLosPicker(0);
  bindLosPicker(1);
  document.addEventListener("click", (event) => {
    if (event.target.closest(".los-picker")) return;
    hideLosResults();
  });
  updateLosActions();

  map.on("mousemove", handleLosHover);
  map.on("mouseout", clearLosCursor);

  return { handleLosClick, setLosMode, parseLosLink, initSharedLos };
}
