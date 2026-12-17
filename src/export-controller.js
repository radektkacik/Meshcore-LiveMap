import { buildCsv, exportFileName, featureCollection, multiLineFeature, pointFeature } from "./export-model.js";
import { formatDateTime, t, tCount } from "./i18n.js";
import { haversineKm } from "./los.js";
import { networkReportCsv } from "./network-health.js";
import { validCoords } from "./node-model.js";
import { PRIMARY_PACKET_TYPES } from "./route-utils.js";

const EXPORT_DATASETS = ["nodes", "observers", "routes", "report"];
const NODE_EXPORT_COLUMNS = [
  "name", "role", "public_key", "prefix", "lat", "lon", "last_seen",
  "relay_24h", "advert_count", "advert_count_24h", "usefulness_score", "coverage_score",
  "bridge_score", "redundancy_score", "traffic_share_score",
];
const OBSERVER_EXPORT_COLUMNS = [
  "name", "id", "iata", "status", "lat", "lon", "approx", "last_seen",
  "packets", "packets_per_hour", "noise_floor", "battery_mv", "uptime_secs",
  "clock_skew_seconds", "model", "firmware",
];
const ROUTE_EXPORT_COLUMNS = [
  "hash", "type", "type_code", "observer", "observed_at", "from", "to",
  "hops", "distance_km", "snr_db", "scope",
];
const RANGE_MS = {
  "1h": 3_600_000,
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};
const RANGE_LABELS = {
  map: "export.rangeMap",
  "1h": "export.range1h",
  "24h": "export.range24h",
  "7d": "export.range7d",
  "30d": "export.range30d",
  custom: "export.rangeCustom",
};
const ROLE_LABELS = {
  all: "export.roleAll",
  repeater: "export.roleRepeater",
  companion: "export.roleCompanion",
  room: "export.roleRoom",
  sensor: "export.roleSensor",
  unknown: "export.roleUnknown",
};
const TYPE_LABELS = {
  map: "export.typesMap",
  primary: "export.typesPrimary",
  all: "export.typesAll",
};
const HASH_LABELS = {
  map: "export.hashMap",
  all: "export.hashAll",
  "2": "export.hash2",
  "3": "export.hash3",
};

export function createExportController({
  state,
  elements,
  routeStore,
  nowMs,
  observerPosition,
  observerHealth,
  shortNodePrefix,
  nodeIsActive,
  nodeActiveMs,
  loadObservers,
  getJson,
  loadArchiveRangeRoutes,
  onOpen = () => {},
  copyText,
  buildShareUrl,
}) {
  function localDateTimeValue(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }

  function searchQuery() {
    return String(elements.exportSearch?.value || "").trim().toLowerCase();
  }

  function hashMatches(hashBytes) {
    const mode = elements.exportHash?.value || "map";
    if (mode === "all") return true;
    if (mode === "map") {
      const allowed = state.allowedHashBytes;
      if (!allowed || (allowed.has(1) && allowed.has(2) && allowed.has(3))) return true;
      return allowed.has(Number(hashBytes));
    }
    return Number(hashBytes) >= Number(mode);
  }

  function typesMode() {
    const value = elements.exportTypes?.value || "map";
    if (value === "primary") return "primary";
    if (value === "all") return "all";
    return state.showOtherPacketTypes ? "all" : "primary";
  }

  function reportHashMinimum() {
    const mode = elements.exportHash?.value || "map";
    if (mode === "3") return 3;
    if (mode === "2") return 2;
    if (mode === "all") return 1;
    const allowed = state.allowedHashBytes;
    if (!allowed || !allowed.size || allowed.has(1)) return 1;
    if (allowed.has(2)) return 2;
    return 3;
  }

  function matchesSearch(values, query = searchQuery()) {
    if (!query) return true;
    return values.some((value) => String(value || "").toLowerCase().includes(query));
  }

  function exportableNodes() {
    const role = elements.exportRole?.value || "all";
    const query = searchQuery();
    return [...state.nodeByKey.values()].filter((node) => (
      validCoords(node.lat, node.lon)
      && (role === "all" || (node.role || "unknown") === role)
      && matchesSearch([node.name, node.public_key, shortNodePrefix(node)], query)
    ));
  }

  function exportableObservers() {
    const query = searchQuery();
    return state.observers.filter((observer) => (
      matchesSearch([observer.name, observer.id, observer.iata], query)
    ));
  }

  function observerExportPairs() {
    return exportableObservers()
      .map((observer) => ({ observer, position: observerPosition(observer) }))
      .filter(({ position }) => position);
  }

  function filterRouteList(routes) {
    const types = typesMode();
    const query = searchQuery();
    return routes.filter((route) => (
      (types === "all" || PRIMARY_PACKET_TYPES.has(Number(route.packetType)))
      && hashMatches(route.hashBytes ?? 1)
      && matchesSearch([
        route.from,
        route.to,
        route.observerName,
        route.observerId,
        route.packetHash,
        route.typeLabel,
      ], query)
    ));
  }

  function exportableRouteList() {
    let routes = state.routeWindowMs !== 0
      ? [...state.archiveRoutes.values()]
      : routeStore.visibleLive(state, nowMs());
    if (state.routeWindowMs !== 0 && state.playbackActive && Number.isFinite(Number(state.playbackCursor))) {
      routes = routes.filter((route) => Number(route.timestamp) <= Number(state.playbackCursor));
    }
    return filterRouteList(routes).sort((a, b) => b.timestamp - a.timestamp);
  }

  function exportRangeValue() {
    return elements.exportRange?.value || "map";
  }

  function resolveExportRange() {
    const value = exportRangeValue();
    if (value === "map") {
      if (state.routeWindowMs !== 0) {
        if (state.customRouteRange) {
          return { from: state.customRouteRange.from, to: state.customRouteRange.to, map: true };
        }
        const to = nowMs();
        return { from: to - state.routeWindowMs, to, map: true };
      }
      const to = nowMs();
      return { from: to - 86_400_000, to, map: true, live: true };
    }
    if (value === "custom") {
      const from = new Date(elements.exportFrom?.value || "").getTime();
      const to = new Date(elements.exportTo?.value || "").getTime();
      if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to
        || to > nowMs() + 60_000 || to - from > 31 * 86_400_000) return null;
      return { from, to, custom: true };
    }
    const duration = RANGE_MS[value];
    if (!duration) return null;
    const to = nowMs();
    return { from: to - duration, to, preset: true };
  }

  function fillCustomRangeDefaults() {
    if (!elements.exportFrom || !elements.exportTo) return;
    if (elements.exportFrom.value && elements.exportTo.value) return;
    const to = new Date(nowMs());
    const from = state.routeWindowMs !== 0
      ? (state.customRouteRange
        ? new Date(state.customRouteRange.from)
        : new Date(to.getTime() - state.routeWindowMs))
      : new Date(to.getTime() - 3_600_000);
    elements.exportFrom.value = localDateTimeValue(from);
    elements.exportTo.value = localDateTimeValue(to);
  }

  function routeDistanceKm(route) {
    let total = 0;
    let previous = null;
    for (const point of route.points || []) {
      if (previous && !point.breakBefore) {
        total += haversineKm(previous, point);
      }
      previous = point;
    }
    return total;
  }

  function routeLines(route) {
    const lines = [];
    let line = [];
    for (const point of route.points || []) {
      if (point.breakBefore && line.length) {
        lines.push(line);
        line = [];
      }
      line.push([point.lon, point.lat]);
    }
    if (line.length) lines.push(line);
    return lines;
  }

  function nodeExportRow(node) {
    return {
      advert_count: node.advert_count ?? "",
      advert_count_24h: node.advert_count_24h ?? "",
      bridge_score: node.bridge_score ?? "",
      coverage_score: node.coverage_score ?? "",
      last_seen: node.last_seen || "",
      lat: node.lat,
      lon: node.lon,
      name: node.name || "",
      prefix: shortNodePrefix(node),
      public_key: node.public_key || "",
      redundancy_score: node.redundancy_score ?? "",
      relay_24h: node.relay_count_24h ?? "",
      role: node.role || "unknown",
      traffic_share_score: node.traffic_share_score ?? "",
      usefulness_score: node.usefulness_score ?? "",
    };
  }

  function observerExportRow(observer, position) {
    return {
      approx: position ? (position.approx ? "yes" : "no") : "",
      battery_mv: observer.battery_mv ?? "",
      clock_skew_seconds: observer.clock_skew_seconds ?? "",
      firmware: observer.firmware || "",
      iata: observer.iata || "",
      id: observer.id || "",
      last_seen: observer.last_seen || "",
      lat: position?.lat ?? "",
      lon: position?.lon ?? "",
      model: observer.model || "",
      name: observer.name || "",
      noise_floor: observer.noise_floor ?? "",
      packets: observer.packet_count ?? "",
      packets_per_hour: observer.packetsLastHour ?? "",
      status: observerHealth(observer),
      uptime_secs: observer.uptime_secs ?? "",
    };
  }

  function routeExportRow(route) {
    return {
      distance_km: Number(routeDistanceKm(route).toFixed(1)),
      from: route.from || "",
      hash: route.packetHash || "",
      hops: route.nodeCount ?? (route.points || []).length,
      observer: route.observerName || route.observerId || "",
      observed_at: route.timestamp ? new Date(route.timestamp).toISOString() : "",
      scope: route.scope || "",
      snr_db: route.snr ?? "",
      to: route.to || "",
      type: route.typeLabel || "",
      type_code: route.packetType ?? "",
    };
  }

  function buildExportPayload(dataset, format, routeList = exportableRouteList()) {
    if (format !== "csv") {
      let features = [];
      if (dataset === "nodes") {
        features = exportableNodes().map((node) => pointFeature(node.lon, node.lat, {
          active: nodeIsActive(node, nowMs(), nodeActiveMs),
          name: node.name || "",
          public_key: node.public_key || "",
          role: node.role || "unknown",
          usefulness_score: node.usefulness_score ?? null,
        }));
      } else if (dataset === "observers") {
        features = observerExportPairs().map(({ observer, position }) => pointFeature(position.lon, position.lat, {
          approx: Boolean(position.approx),
          id: observer.id || "",
          iata: observer.iata || "",
          name: observer.name || "",
          status: observerHealth(observer),
        }));
      } else {
        features = routeList.map((route) => multiLineFeature(routeLines(route), {
          from: route.from || "",
          hash: route.packetHash || "",
          hops: route.nodeCount ?? (route.points || []).length,
          observer: route.observerName || route.observerId || "",
          observed_at: route.timestamp ? new Date(route.timestamp).toISOString() : "",
          snr_db: route.snr ?? null,
          to: route.to || "",
          type: route.typeLabel || "",
        }));
      }
      return {
        mime: "application/geo+json",
        name: exportFileName(dataset, "geojson"),
        text: JSON.stringify(featureCollection(features), null, 2),
      };
    }

    if (dataset === "nodes") {
      return {
        mime: "text/csv;charset=utf-8",
        name: exportFileName("nodes", "csv"),
        text: buildCsv(NODE_EXPORT_COLUMNS, exportableNodes().map(nodeExportRow)),
      };
    }
    if (dataset === "observers") {
      return {
        mime: "text/csv;charset=utf-8",
        name: exportFileName("observers", "csv"),
        text: buildCsv(OBSERVER_EXPORT_COLUMNS, exportableObservers().map((observer) => {
          const position = observerPosition(observer);
          return observerExportRow(observer, position);
        })),
      };
    }
    return {
      mime: "text/csv;charset=utf-8",
      name: exportFileName("routes", "csv"),
      text: buildCsv(ROUTE_EXPORT_COLUMNS, routeList.map(routeExportRow)),
    };
  }

  function nodeKeyName(key) {
    const node = state.nodeByKey.get(String(key || "").toUpperCase());
    return node?.name || String(key || "").slice(0, 8).toUpperCase();
  }

  async function buildReportPayload(format) {
    const range = resolveExportRange();
    if (!range) throw new RangeError("range");
    const types = typesMode();
    const minHashBytes = reportHashMinimum();
    const sizes = elements.exportHash?.value === "map" && state.allowedHashBytes
      ? "&sizes=" + [...state.allowedHashBytes].join(",") : "";
    const report = await getJson(
      `/api/network-report?from=${range.from}&to=${range.to}&types=${types}&minHashBytes=${minHashBytes}${sizes}`,
    );
    const note = [
      report.coveredBuckets < report.bucketCount && t("archive.partial"),
      Object.values(report.truncated || {}).some(Boolean) && t("report.partial"),
    ].filter(Boolean).join(" ");
    if (format === "json") {
      return {
        note,
        mime: "application/json",
        name: exportFileName("report", "json"),
        text: JSON.stringify(report, null, 2),
      };
    }
    return {
      mime: "text/csv;charset=utf-8",
      name: exportFileName("report", "csv"),
      note,
      text: networkReportCsv(report, nodeKeyName),
    };
  }

  function exportRecordCount(dataset, format) {
    if (dataset === "nodes") return exportableNodes().length;
    if (dataset === "observers") {
      return format === "csv" ? exportableObservers().length : observerExportPairs().length;
    }
    if (dataset === "report") return resolveExportRange() ? 1 : 0;
    if (dataset === "routes" && exportRangeValue() !== "map") return resolveExportRange() ? 1 : 0;
    return exportableRouteList().length;
  }

  let exporting = false;
  function updateExportSummary() {
    if (exporting) return;
    const dataset = elements.exportDataset.value || "nodes";
    const format = elements.exportFormat.value || "geojson";
    if (dataset === "report") {
      const range = resolveExportRange();
      if (!range) {
        elements.exportSummary.textContent = t("export.rangeInvalid");
        elements.exportDownload.disabled = true;
        return;
      }
      elements.exportSummary.textContent = t("export.reportReady", {
        from: formatDateTime(range.from),
        to: formatDateTime(range.to),
      });
      elements.exportDownload.disabled = false;
      return;
    }
    if (dataset === "routes" && exportRangeValue() !== "map") {
      const range = resolveExportRange();
      if (!range) {
        elements.exportSummary.textContent = t("export.rangeInvalid");
        elements.exportDownload.disabled = true;
        return;
      }
      elements.exportSummary.textContent = t("export.routesReady", {
        from: formatDateTime(range.from),
        to: formatDateTime(range.to),
      }) + " " + t("export.limitNote");
      elements.exportDownload.disabled = false;
      return;
    }
    if (dataset === "observers" && state.observersLoading) {
      elements.exportSummary.textContent = t("export.observersLoading");
      elements.exportDownload.disabled = true;
      return;
    }
    const count = exportRecordCount(dataset, format);
    elements.exportSummary.textContent = count ? tCount("export.count", count) : t("export.empty");
    elements.exportDownload.disabled = count === 0;
  }

  function setOptionLabels(select, labels) {
    if (!select) return;
    for (const option of select.options) {
      const key = labels[option.value];
      if (key) option.textContent = t(key);
    }
  }

  function updateExportControls() {
    const dataset = elements.exportDataset.value || "nodes";
    const needsRange = dataset === "routes" || dataset === "report";
    const needsPacketFilters = dataset === "routes" || dataset === "report";
    if (elements.exportRangeWrap) elements.exportRangeWrap.hidden = !needsRange;
    if (elements.exportRoleWrap) elements.exportRoleWrap.hidden = dataset !== "nodes";
    if (elements.exportFilterRow) elements.exportFilterRow.hidden = !needsPacketFilters;
    if (elements.exportSearchWrap) elements.exportSearchWrap.hidden = dataset === "report";
    if (needsRange && exportRangeValue() === "custom") fillCustomRangeDefaults();
    if (elements.exportCustomRange) {
      elements.exportCustomRange.hidden = !(needsRange && exportRangeValue() === "custom");
    }
    const geoOption = elements.exportFormat?.querySelector('option[value="geojson"]');
    const jsonOption = elements.exportFormat?.querySelector('option[value="json"]');
    if (dataset === "report") {
      if (geoOption) geoOption.disabled = true;
      if (jsonOption) jsonOption.disabled = false;
      if (!["csv", "json"].includes(elements.exportFormat.value)) elements.exportFormat.value = "csv";
    } else {
      if (geoOption) geoOption.disabled = false;
      if (jsonOption) jsonOption.disabled = true;
      if (!["geojson", "csv"].includes(elements.exportFormat.value)) elements.exportFormat.value = "geojson";
    }
    updateExportSummary();
  }

  function renderExportDialog() {
    elements.exportTitle.textContent = t("export.title");
    elements.exportNote.textContent = t("export.note");
    elements.exportClose.setAttribute("aria-label", t("export.close"));
    elements.exportDatasetLabel.textContent = t("export.dataset");
    elements.exportFormatLabel.textContent = t("export.format");
    elements.exportRangeLabel.textContent = t("export.range");
    elements.exportRoleLabel.textContent = t("export.role");
    elements.exportTypesLabel.textContent = t("export.types");
    elements.exportHashLabel.textContent = t("export.hash");
    elements.exportSearchLabel.textContent = t("export.search");
    elements.exportFromLabel.textContent = t("export.from");
    elements.exportToLabel.textContent = t("export.to");
    elements.exportDownload.textContent = t("export.download");
    setOptionLabels(elements.exportRange, RANGE_LABELS);
    setOptionLabels(elements.exportRole, ROLE_LABELS);
    setOptionLabels(elements.exportTypes, TYPE_LABELS);
    setOptionLabels(elements.exportHash, HASH_LABELS);
    const selected = elements.exportDataset.value || "nodes";
    elements.exportDataset.replaceChildren(...EXPORT_DATASETS.map((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = t(`export.${value}`);
      return option;
    }));
    elements.exportDataset.value = selected;
    updateExportControls();
  }

  function downloadTextFile(name, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  elements.shareView.addEventListener("click", async () => {
    const copied = await copyText(buildShareUrl());
    elements.shareView.textContent = copied ? t("map.viewLinkCopied") : t("common.copyFailed");
    setTimeout(() => {
      elements.shareView.textContent = t("map.shareView");
    }, 1_800);
  });

  elements.exportToggle.addEventListener("click", () => {
    renderExportDialog();
    onOpen();
    if (!state.observersLoadedAt && !state.observersLoading) {
      void loadObservers().finally(() => {
        if (elements.exportDialog.open) updateExportSummary();
      });
    }
    if (!elements.exportDialog.open) elements.exportDialog.showModal();
  });

  elements.exportClose.addEventListener("click", () => elements.exportDialog.close());
  elements.exportDialog.addEventListener("click", (event) => {
    if (event.target === elements.exportDialog) elements.exportDialog.close();
  });
  elements.exportDataset.addEventListener("change", updateExportControls);
  elements.exportFormat.addEventListener("change", updateExportSummary);
  for (const control of [elements.exportRange, elements.exportRole, elements.exportTypes, elements.exportHash]) {
    control?.addEventListener("change", updateExportControls);
  }
  for (const input of [elements.exportFrom, elements.exportTo, elements.exportSearch]) {
    input?.addEventListener("input", updateExportSummary);
    input?.addEventListener("change", updateExportSummary);
  }
  elements.exportDownload.addEventListener("click", async () => {
    const dataset = elements.exportDataset.value;
    const format = elements.exportFormat.value;
    if (exporting) return;
    exporting = true;
    const controls = elements.exportDialog.querySelectorAll("input:enabled, select:enabled");
    for (const control of controls) control.disabled = true;
    let note = "";
    elements.exportDownload.disabled = true;
    try {
      let payload;
      if (dataset === "report") {
        payload = await buildReportPayload(format);
        note = payload.note;
      } else if (dataset === "routes" && exportRangeValue() !== "map") {
        const range = resolveExportRange();
        if (!range) {
          updateExportSummary();
          return;
        }
        if (typeof loadArchiveRangeRoutes !== "function") throw new Error("Chybí načítač archivních tras.");
        const loaded = await loadArchiveRangeRoutes(range, filterRouteList);
        const routes = loaded.routes;
        payload = buildExportPayload("routes", format, routes);
        if (loaded?.truncated) note = t("export.truncated");
      } else {
        payload = buildExportPayload(dataset, format);
      }
      if (!payload.text) {
        elements.exportSummary.textContent = t("export.empty");
        return;
      }
      if (note && !window.confirm(note + " " + elements.exportDownload.textContent.trim() + "?")) return;
      downloadTextFile(payload.name, payload.text, payload.mime);
    } catch (error) {
      console.error("Export se nepodařilo vytvořit", error);
      note = error instanceof RangeError ? t("export.rangeInvalid") : t("export.failed");
    } finally {
      exporting = false;
      for (const control of controls) control.disabled = false;
      updateExportSummary();
      if (note) elements.exportSummary.textContent = note;
    }
  });

  return { buildExportPayload, exportRecordCount, updateExportSummary, renderExportDialog, downloadTextFile };
}
