import { escapeHtml } from "../html.mjs";
import { roleLabel, t } from "./i18n.js";

export function createNodeDetailController({
  elements, state, map, mapPath, initialDetailKey, nodeDetailPath, nodeDetailPathKey,
  nodeHealthBadge, nodeIsActive, nodeNewBadge, nodePopupContent, setupNodePopup, loadDetailComments,
}) {
  function scrollNodeHealthHistory(root) {
    const section = root?.querySelector(".node-health-history");
    if (!section) return false;
    const shell = section.closest(".node-detail-shell");
    const overviewTab = shell?.querySelector('[data-node-detail-tab="overview"]');
    if (overviewTab && !overviewTab.classList.contains("active")) overviewTab.click();
    section.scrollIntoView({ behavior: "smooth", block: "center" });
    section.classList.add("node-health-history-highlight");
    setTimeout(() => section.classList.remove("node-health-history-highlight"), 1_200);
    return true;
  }

  function revealNodeHealthTrend(root, keyValue) {
    const detailPage = root?.closest?.(".node-detail-page");
    if (detailPage?.open && scrollNodeHealthHistory(detailPage)) return true;
    const key = String(keyValue || "").toUpperCase();
    const node = key ? state.nodeByKey.get(key) : null;
    if (!node) return false;
    openNodeDetail(node);
    setTimeout(() => scrollNodeHealthHistory(elements.nodeDetailPage), 80);
    return true;
  }

  function nodeDetailShell(node, active) {
    const tabs = [
      ["overview", t("nodeDetail.overview")],
      ["photos", t("nodeDetail.photos")],
      ["comments", t("nodeDetail.comments")],
      ["network", t("nodeDetail.network")],
    ];
    return `
      <header class="node-detail-header">
        <div>
          <small>${escapeHtml(roleLabel(node.role))}</small>${nodeNewBadge(node)}
          <h2 id="node-detail-title">${escapeHtml(node.name || t("common.unknownNode"))}</h2>
          <span class="${active ? "active" : "inactive"}">${active ? t("common.active") : t("common.inactive")}</span>
          ${nodeHealthBadge(node)}
        </div>
        <button class="node-detail-close" type="button" aria-label="${t("nodeDetail.close")}">×</button>
      </header>
      <nav class="node-detail-tabs" aria-label="${t("nodeDetail.tabs")}">
        ${tabs.map(([key, label], index) => `<button type="button" data-node-detail-tab="${key}" class="${index === 0 ? "active" : ""}">${label}</button>`).join("")}
      </nav>
      <div class="node-detail-panels">
        ${tabs.map(([key]) => `<section class="node-detail-panel" data-node-detail-panel="${key}"${key === "overview" ? "" : " hidden"}></section>`).join("")}
      </div>
    `;
  }

  function renderNodeDetail(node, active, initialTab = "overview") {
    const temp = document.createElement("div");
    temp.innerHTML = nodePopupContent(node, active);
    temp.querySelector("header")?.remove();
    elements.nodeDetailPage.replaceChildren();
    const shell = document.createElement("section");
    shell.className = "node-detail-shell";
    shell.innerHTML = nodeDetailShell(node, active);
    elements.nodeDetailPage.appendChild(shell);
    const panels = new Map([...shell.querySelectorAll("[data-node-detail-panel]")]
      .map((panel) => [panel.dataset.nodeDetailPanel, panel]));
    const move = (selector, panelName, all = false) => {
      const source = all ? temp.querySelectorAll(selector) : [temp.querySelector(selector)].filter(Boolean);
      for (const element of source) panels.get(panelName)?.appendChild(element);
    };
    move(".node-user-info", "overview");
    move(".node-photos", "photos");
    move(".node-comments", "comments");
    move(".node-basic-details", "overview");
    move(".node-traffic-details", "overview", true);
    move(".node-health-summary", "overview", true);
    move(".node-health-config", "overview", true);
    move(".node-health-history", "overview", true);
    move(".node-network-details", "overview", true);
    move(".node-analytics", "network", true);
    move(".node-last-route", "overview", true);
    move(".node-neighbors", "overview", true);
    move(".node-history", "overview", true);
    move(".node-public-key", "overview", true);
    move(".node-popup-actions", "overview", true);
    shell.querySelector(".node-popup-close")?.remove();
    const selectTab = (tab) => {
      const next = panels.has(tab) ? tab : "overview";
      for (const button of shell.querySelectorAll("[data-node-detail-tab]")) {
        button.classList.toggle("active", button.dataset.nodeDetailTab === next);
      }
      for (const [key, panel] of panels) panel.hidden = key !== next;
    };
    for (const button of shell.querySelectorAll("[data-node-detail-tab]")) {
      button.addEventListener("click", () => selectTab(button.dataset.nodeDetailTab));
    }
    selectTab(initialTab);
    const detailTabs = [...shell.querySelectorAll("[data-node-detail-tab]")].map((button) => button.dataset.nodeDetailTab);
    let tabSwipeStart = null;
    shell.addEventListener("touchstart", (event) => {
      if (event.touches.length !== 1) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, select, button, a, img, .node-photos, .node-health-history, .node-history")) {
        tabSwipeStart = null;
        return;
      }
      const touch = event.touches[0];
      tabSwipeStart = { x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    shell.addEventListener("touchend", (event) => {
      if (!tabSwipeStart || !event.changedTouches.length) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - tabSwipeStart.x;
      const dy = touch.clientY - tabSwipeStart.y;
      tabSwipeStart = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      const active = detailTabs.findIndex((tab) => shell.querySelector(`[data-node-detail-tab="${tab}"]`)?.classList.contains("active"));
      const next = detailTabs[Math.max(0, Math.min(detailTabs.length - 1, active + (dx < 0 ? 1 : -1)))];
      if (next) selectTab(next);
    }, { passive: true });
    shell.querySelector(".node-detail-close")?.addEventListener("click", (event) => {
      event.preventDefault();
      closeNodeDetail();
    });
    setupNodePopup({ getElement: () => shell, close: closeNodeDetail }, node);
    void loadDetailComments(shell, node);
    if (!elements.nodeDetailPage.open) elements.nodeDetailPage.showModal();
  }

  function closeNodeDetail({ fromHistory = false } = {}) {
    if (elements.nodeDetailPage.open) elements.nodeDetailPage.close();
    state.nodeDetailKey = null;
    if (fromHistory || !state.nodeDetailPushed) {
      if (!fromHistory && nodeDetailPathKey()) history.replaceState({}, "", mapPath);
      state.nodeDetailPushed = false;
      return;
    }
    state.nodeDetailPushed = false;
    history.back();
  }

  function openNodeDetail(node, tab = "overview") {
    const key = String(node.public_key || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return;
    const onDetailPath = Boolean(nodeDetailPathKey());
    map.closePopup();
    state.nodeDetailKey = key;
    if (!onDetailPath) {
      history.pushState({ nodeDetail: key }, "", nodeDetailPath(key));
      state.nodeDetailPushed = true;
    } else {
      state.nodeDetailPushed = false;
    }
    renderNodeDetail(node, nodeIsActive(node), tab);
  }

  function applyInitialDetail() {
    if (!initialDetailKey || state.initialDetailApplied) return;
    const node = state.nodeByKey.get(initialDetailKey.toUpperCase());
    if (!node) return;
    state.initialDetailApplied = true;
    openNodeDetail(node);
  }

  elements.nodeDetailPage.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeNodeDetail();
  });
  elements.nodeDetailPage.addEventListener("click", (event) => {
    if (event.target === elements.nodeDetailPage) closeNodeDetail();
  });
  window.addEventListener("popstate", () => {
    if (!nodeDetailPathKey()) closeNodeDetail({ fromHistory: true });
  });

  return { applyInitialDetail, closeNodeDetail, openNodeDetail, revealNodeHealthTrend };
}
