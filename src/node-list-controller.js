import { CZ_REGIONS, regionName } from "./cz-regions.js";
import { registerFeatureNotice } from "./feature-notices.js";
import { formatDecimal, formatNumber, getLocale, roleLabel, t } from "./i18n.js";
import { filterNodeList, nodeListTelemetry, sortNodeList } from "./node-list-model.js";
import { validCoords } from "./node-model.js";

export function bindNodeList({
  elements, nodeByKey, loadNodes, openNodeDetail, shortNodePrefix,
  nodeActivityAt, nodeIsActive, nowMs, formatNodeDate,
  healthStatuses, nodeHealthSnapshot, nodeHealthStatusText,
  getWatchedNodes = () => new Set(),
}) {
  let nodeListIncludeInactive = false;
  let nodeListSortBy = "activity";
  let nodeListSortDirection = "desc";
  let nodeListPage = 0;
  const NODE_LIST_PAGE_SIZE = 100;
  const nodeListData = document.querySelector("#node-list-data");
  const nodeListRegion = document.querySelector("#node-list-region");
  const nodeListBattery = document.querySelector("#node-list-battery");
  const nodeListRangeMetric = document.querySelector("#node-list-range-metric");
  const nodeListRangeMin = document.querySelector("#node-list-range-min");
  const nodeListRangeMax = document.querySelector("#node-list-range-max");
  const nodeListPrev = document.querySelector("#node-list-prev");
  const nodeListNext = document.querySelector("#node-list-next");
  const nodeListPageLabel = document.querySelector("#node-list-page");
  const nodeListScroll = elements.nodeListRows.closest(".node-list-table-scroll");
  const dialog = elements.nodeListDialog;
  const layoutToggle = document.querySelector("#node-list-layout");
  const filtersToggle = document.querySelector("#node-list-filters-toggle");
  const nodeListEn = getLocale() === "en";
  filtersToggle.textContent = t("preview.nodeFilters");

  function syncPanelControls() {
    const docked = dialog.dataset.docked === "true";
    const table = dialog.dataset.table === "true";
    layoutToggle.hidden = !docked;
    layoutToggle.textContent = t(table ? "preview.nodePanel" : "preview.nodeTable");
    layoutToggle.setAttribute("aria-pressed", String(table));
    filtersToggle.hidden = !docked || table;
    filtersToggle.setAttribute("aria-expanded", String(dialog.dataset.filters === "true"));
  }

  layoutToggle.addEventListener("click", () => {
    dialog.dataset.table = String(dialog.dataset.table !== "true");
    syncPanelControls();
  });
  filtersToggle.addEventListener("click", () => {
    dialog.dataset.filters = String(dialog.dataset.filters !== "true");
    syncPanelControls();
  });
  document.querySelector("#node-list-data-label").textContent = nodeListEn ? "Available data" : "Dostupná data";
  for (const [value, cs, en] of [
    ["all", "Bez omezení", "Any"],
    ["position", "S polohou", "With location"],
    ["hardware", "S hardwarem nebo firmwarem", "With hardware or firmware"],
    ["telemetry", "S telemetrií", "With telemetry"],
    ["watched", "Pouze hlídané", "Watched only"],
  ]) nodeListData.add(new Option(nodeListEn ? en : cs, value));
  nodeListRegion.add(new Option(nodeListEn ? "All regions" : "Všechny kraje", "all"));
  for (const region of CZ_REGIONS) nodeListRegion.add(new Option(region.cs, region.code));
  document.querySelector("#node-list-battery-label").textContent = t("nodeList.column.batteryStatus");
  nodeListBattery.add(new Option(nodeListEn ? "All statuses" : "Všechny stavy", "all"));
  for (const status of healthStatuses) {
    nodeListBattery.add(new Option(t(`node.healthBattery.${status}`), status));
  }
  nodeListBattery.add(new Option(nodeListEn ? "Not assessed" : "Bez hodnocení", "unknown"));
  for (const [key, cs, en] of [
    ["metric", "Rozsah hodnot", "Value range"],
    ["min", "Od", "Min"],
    ["max", "Do", "Max"],
  ]) document.querySelector(`[data-node-list-range-label="${key}"]`).textContent = nodeListEn ? en : cs;
  for (const [value, cs, en] of [
    ["all", "Bez omezení", "Any"],
    ["battery", "Napětí baterie (V)", "Battery voltage (V)"],
    ["temperature", "Teplota (°C)", "Temperature (°C)"],
    ["humidity", "Vlhkost (%)", "Humidity (%)"],
    ["current", "Proud (mA)", "Current (mA)"],
    ["relay", "Relay / 24 h", "Relays / 24 h"],
    ["activity", "Od poslední aktivity (h)", "Since last activity (h)"],
  ]) nodeListRangeMetric.add(new Option(nodeListEn ? en : cs, value));
  nodeListPrev.textContent = nodeListEn ? "Previous" : "Předchozí";
  nodeListNext.textContent = nodeListEn ? "Next" : "Další";

  const NODE_LIST_SORT_LABELS = {
    activity: "nodeList.column.activity",
    battery: "nodeList.column.battery",
    batteryStatus: "nodeList.column.batteryStatus",
    current: "node.current",
    humidity: "node.humidity",
    temperature: "node.temperature",
    id: "nodeList.column.id",
    hardware: "nodeList.column.hardware",
    name: "nodeList.column.name",
    relay: "nodeList.column.relay",
    role: "nodeList.column.role",
    position: "nodeList.column.position",
  };

  function updateNodeListControls() {
    elements.nodeListClose.setAttribute("aria-label", t("nodeList.close"));
    elements.nodeListSearch.placeholder = t("nodeList.search");
    elements.nodeListSearch.setAttribute("aria-label", t("nodeList.search"));
    elements.nodeListRoleLabel.textContent = t("nodeList.role");
    document.querySelector("#node-list-region-label").textContent = t("nodeList.region");
    for (const option of nodeListRegion.options) {
      option.textContent = option.value === "all"
        ? t("nodeList.allRegions")
        : regionName(option.value, getLocale());
    }
    for (const option of elements.nodeListRole.options) {
      option.textContent = option.value === "all" ? t("nodeList.allRoles") : roleLabel(option.value);
    }
    elements.nodeListInactiveToggle.textContent = t(
      nodeListIncludeInactive ? "nodeList.hideInactive" : "nodeList.includeInactive",
    );
    elements.nodeListInactiveToggle.setAttribute("aria-pressed", String(nodeListIncludeInactive));

    for (const button of elements.nodeListSortButtons) {
      const key = button.dataset.sort;
      const indicator = button.querySelector("span");
      const label = t(NODE_LIST_SORT_LABELS[key] || "nodeList.column.name");
      if (key === "battery") button.title = nodeListEn ? "Sort by battery voltage" : "Řadit podle napětí baterie";
      if (key === "position") button.title = nodeListEn ? "Sort by latitude" : "Řadit podle zeměpisné šířky";
      if (button.firstChild?.nodeType === Node.TEXT_NODE) button.firstChild.nodeValue = `${label} `;
      if (indicator) indicator.textContent = key === nodeListSortBy
        ? nodeListSortDirection === "asc" ? "↑" : "↓"
        : "↕";
      const heading = button.closest("th");
      heading?.setAttribute("aria-sort", key === nodeListSortBy
        ? nodeListSortDirection === "asc" ? "ascending" : "descending"
        : "none");
    }
  }

  function nodeListCell(className, text) {
    const cell = document.createElement("td");
    if (className) cell.className = className;
    cell.textContent = text;
    return cell;
  }

  function renderNodeList() {
    if (!elements.nodeListDialog) return;
    updateNodeListControls();
    const allNodes = [...nodeByKey.values()];
    const now = nowMs();
    const rangeMetric = nodeListRangeMetric.value;
    const activeCount = allNodes.filter((node) => nodeIsActive(node, now)).length;
    const availableNodes = nodeListIncludeInactive ? allNodes : allNodes.filter((node) => nodeIsActive(node, now));
    elements.nodeListSummary.textContent = t("nodeList.activeSummary", {
      active: formatNumber(activeCount),
      total: formatNumber(allNodes.length),
    });

    const filtered = filterNodeList(allNodes, {
      query: elements.nodeListSearch.value,
      includeInactive: nodeListIncludeInactive,
      isActive: (node) => nodeIsActive(node, now),
      role: elements.nodeListRole.value || "all",
      region: nodeListRegion.value || "all",
      data: nodeListData.value,
      watchedKeys: getWatchedNodes(),
      batteryStatus: nodeListBattery.value,
      min: rangeMetric === "all" || !Number.isFinite(nodeListRangeMin.valueAsNumber) ? null : nodeListRangeMin.valueAsNumber,
      max: rangeMetric === "all" || !Number.isFinite(nodeListRangeMax.valueAsNumber) ? null : nodeListRangeMax.valueAsNumber,
      rangeValue: (node) => {
        if (rangeMetric === "activity") {
          const activity = nodeActivityAt(node);
          return activity > 0 ? Math.max(0, now - activity) / 3_600_000 : null;
        }
        if (rangeMetric === "relay") return node.relay_count_24h == null ? null : Number(node.relay_count_24h);
        const value = nodeListTelemetry(node, rangeMetric);
        return value == null ? null : value / (rangeMetric === "battery" ? 1000 : 1);
      },
      locale: getLocale() === "en" ? "en-GB" : "cs-CZ",
    });
    const sorted = sortNodeList(filtered, {
      sortBy: nodeListSortBy,
      direction: nodeListSortDirection,
      activityAt: nodeActivityAt,
      locale: getLocale() === "en" ? "en-GB" : "cs-CZ",
    });
    elements.nodeListResults.textContent = t("nodeList.results", {
      shown: formatNumber(sorted.length),
      total: formatNumber(availableNodes.length),
    });

    const fragment = document.createDocumentFragment();
    const pageCount = Math.max(1, Math.ceil(sorted.length / NODE_LIST_PAGE_SIZE));
    nodeListPage = Math.min(nodeListPage, pageCount - 1);
    nodeListPrev.disabled = nodeListPage === 0;
    nodeListNext.disabled = nodeListPage >= pageCount - 1;
    nodeListPageLabel.textContent = `${nodeListPage + 1} / ${pageCount}`;
    if (!sorted.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "node-list-empty";
      cell.colSpan = 12;
      cell.textContent = allNodes.length ? t("nodeList.noResults") : t("nodeList.loading");
      row.appendChild(cell);
      fragment.appendChild(row);
    } else {
      for (const node of sorted.slice(nodeListPage * NODE_LIST_PAGE_SIZE, (nodeListPage + 1) * NODE_LIST_PAGE_SIZE)) {
        const key = String(node.public_key || "").toUpperCase();
        const health = nodeHealthSnapshot(node);
        const active = nodeIsActive(node, now);
        const row = document.createElement("tr");

        const idCell = document.createElement("td");
        idCell.className = "node-list-id";
        const status = document.createElement("span");
        status.className = `node-list-status-dot${active ? " active" : ""}`;
        status.title = active ? t("common.active") : t("common.inactive");
        status.setAttribute("aria-label", status.title);
        const id = document.createElement("code");
        id.textContent = key.slice(0, 8) || "—";
        id.title = key;
        idCell.append(status, id);

        const nameCell = document.createElement("td");
        nameCell.className = "node-list-name";
        const open = document.createElement("button");
        open.type = "button";
        open.className = "node-list-open";
        open.dataset.nodeKey = key;
        open.setAttribute("aria-label", t("nodeList.openNode", {
          name: node.name || t("common.unknownNode"),
        }));
        const name = document.createElement("strong");
        name.textContent = node.name || t("common.unknownNode");
        if (getWatchedNodes().has(key)) {
          const star = document.createElement("span");
          star.className = "node-list-watch";
          star.textContent = "★";
          star.title = t("nodeList.watchedBadge");
          star.setAttribute("aria-label", t("nodeList.watchedBadge"));
          name.append(" ", star);
        }
        const prefix = document.createElement("small");
        prefix.textContent = shortNodePrefix(node);
        const compactMeta = document.createElement("small");
        compactMeta.className = "node-list-compact-meta";
        compactMeta.textContent = [roleLabel(node.role), active ? t("common.active") : t("common.inactive"), shortNodePrefix(node)].join(" · ");
        open.append(name, prefix, compactMeta);
        nameCell.appendChild(open);

        const hardwareCell = document.createElement("td");
        hardwareCell.className = "node-list-hardware";
        const hardware = document.createElement("span");
        hardware.textContent = health.health?.boardName || "—";
        const firmware = document.createElement("small");
        firmware.textContent = health.health?.firmware || "";
        hardwareCell.append(hardware, firmware);

        const position = validCoords(node.lat, node.lon)
          ? `${formatDecimal(node.lat, 4)} / ${formatDecimal(node.lon, 4)}`
          : t("nodeList.noLocation");

        const relayCount = Number(node.relay_count_24h);
        const relay = node.relay_count_24h != null && Number.isFinite(relayCount)
          ? formatNumber(relayCount)
          : "—";

        const activity = nodeActivityAt(node);
        const lastSeen = activity ? formatNodeDate(activity) : t("common.unknown");
        const telemetryCells = [
          ["battery", 1000, 2, "V"],
          ["temperature", 1, 1, "°C"],
          ["humidity", 1, 1, "%"],
          ["current", 1, 1, "mA"],
        ].map(([metric, scale, digits, unit]) => {
          const value = nodeListTelemetry(node, metric);
          const cell = nodeListCell("node-list-telemetry", value == null ? "—" : `${formatDecimal(value / scale, digits)} ${unit}`);
          if (value != null && health.health?.stale) {
            const stale = document.createElement("small");
            stale.textContent = t("nodeList.telemetryStale");
            cell.appendChild(stale);
          }
          return cell;
        });

        row.append(
          idCell,
          nameCell,
          nodeListCell("node-list-role", roleLabel(node.role)),
          hardwareCell,
          nodeListCell("node-list-position", position),
          nodeListCell("node-list-relays", relay),
          nodeListCell("node-list-activity", lastSeen),
          ...telemetryCells,
        );
        telemetryCells[0].after(nodeListCell("node-list-telemetry", nodeHealthStatusText(node) || "—"));
        fragment.appendChild(row);
      }
    }
    elements.nodeListRows.replaceChildren(fragment);
  }

  function changeNodeListPage(page = 0) {
    nodeListPage = page;
    renderNodeList();
    nodeListScroll.scrollTop = 0;
  }

  function openNodeList() {
    markNodeListRegionSeen();
    changeNodeListPage();
    if (!nodeByKey.size) void loadNodes().then(() => {
      if (elements.nodeListDialog.open) changeNodeListPage();
    });
    if (!dialog.open) {
      const docked = document.documentElement.dataset.preview === "2";
      dialog.dataset.docked = String(docked);
      dialog.setAttribute("closedby", "closerequest");
      syncPanelControls();
      if (docked) dialog.show();
      else dialog.showModal();
    }
    elements.nodeListToggle.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => elements.nodeListSearch.focus({ preventScroll: true }));
  }

  elements.nodeListToggle.setAttribute("aria-haspopup", "dialog");
  elements.nodeListToggle.setAttribute("aria-controls", "node-list-dialog");
  elements.nodeListToggle.setAttribute("aria-expanded", "false");
  elements.nodeListToggle.addEventListener("click", () => {
    if (dialog.open && dialog.dataset.docked === "true") dialog.close();
    else openNodeList();
  });
  elements.nodeListClose.addEventListener("click", () => elements.nodeListDialog.close());
  elements.nodeListDialog.addEventListener("close", () => {
    elements.nodeListToggle.setAttribute("aria-expanded", "false");
  });
  elements.nodeListDialog.addEventListener("click", (event) => {
    if (event.target === elements.nodeListDialog) elements.nodeListDialog.close();
  });
  elements.nodeListSearch.addEventListener("input", () => changeNodeListPage());
  elements.nodeListRole.addEventListener("change", () => changeNodeListPage());
  nodeListData.addEventListener("change", () => changeNodeListPage());
  const markNodeListRegionSeen = registerFeatureNotice(
    "meshcoreNodeListRegionSeen",
    document.querySelector("#node-list-toggle-new-dot"),
    document.querySelector("#node-list-region-new-dot"),
  );
  nodeListRegion.addEventListener("change", () => {
    markNodeListRegionSeen();
    changeNodeListPage();
  });
  nodeListBattery.addEventListener("change", () => changeNodeListPage());
  nodeListRangeMetric.addEventListener("change", () => {
    for (const input of [nodeListRangeMin, nodeListRangeMax]) {
      input.value = "";
      input.closest("label").hidden = nodeListRangeMetric.value === "all";
    }
    changeNodeListPage();
  });
  for (const input of [nodeListRangeMin, nodeListRangeMax]) {
    input.addEventListener("input", () => changeNodeListPage());
  }
  nodeListPrev.addEventListener("click", () => changeNodeListPage(nodeListPage - 1));
  nodeListNext.addEventListener("click", () => changeNodeListPage(nodeListPage + 1));
  elements.nodeListInactiveToggle.addEventListener("click", () => {
    nodeListIncludeInactive = !nodeListIncludeInactive;
    changeNodeListPage();
  });
  for (const button of elements.nodeListSortButtons) {
    button.addEventListener("click", () => {
      const next = button.dataset.sort;
      if (next === nodeListSortBy) {
        nodeListSortDirection = nodeListSortDirection === "asc" ? "desc" : "asc";
      } else {
        nodeListSortBy = next;
        nodeListSortDirection = ["id", "name", "role", "hardware", "position"].includes(next) ? "asc" : "desc";
      }
      changeNodeListPage();
    });
  }
  elements.nodeListRows.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest(".node-list-open") : null;
    if (!button) return;
    const node = nodeByKey.get(String(button.dataset.nodeKey || "").toUpperCase());
    if (!node) return;
    if (dialog.dataset.docked !== "true") dialog.close();
    openNodeDetail(node);
  });
  return { refresh: renderNodeList };
}
