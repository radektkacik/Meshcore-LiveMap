import { escapeHtml } from "../html.mjs";
import { buildAttentionOverview } from "./node-attention.js";
import { formatDecimal, formatNumber, roleLabel, t } from "./i18n.js";

const MAX_ATTENTION_ROWS = 100;

function shortPrefix(node) {
  const size = Math.max(Number(node?.multi_byte_max_hash_size) || 0, Number(node?.hash_size) || 0) || 2;
  return String(node?.public_key || "").slice(0, size * 2).toUpperCase();
}

function reasonText(reason, formatNodeDate) {
  if (reason.code === "battery_critical") {
    return t("attention.reason.batteryCritical", {
      voltage: reason.battery == null ? "—" : `${formatDecimal(reason.battery / 1000, 2)} V`,
    });
  }
  if (reason.code === "battery_warn") {
    return t("attention.reason.batteryWarn", {
      voltage: reason.battery == null ? "—" : `${formatDecimal(reason.battery / 1000, 2)} V`,
    });
  }
  if (reason.code === "telemetry_stale") {
    return reason.observedAt
      ? t("attention.reason.telemetryStale", { time: formatNodeDate(reason.observedAt) })
      : t("attention.reason.telemetryStaleNoTime");
  }
  if (reason.code === "power_loss") {
    return t(reason.reason === "low_voltage" ? "attention.reason.lowVoltage" : "attention.reason.brownout");
  }
  if (reason.code === "unexpected_restart") {
    return t(reason.reason === "crash" ? "attention.reason.crash" : "attention.reason.watchdog");
  }
  if (reason.code === "activity_drop") {
    return t("attention.reason.activityDrop", {
      current: `${formatDecimal(Math.max(0, Number(reason.current) || 0) * 100, 0)} %`,
      baseline: `${formatDecimal(Math.max(0, Number(reason.baseline) || 0) * 100, 0)} %`,
    });
  }
  if (reason.code === "inactivity") {
    return t("attention.reason.inactivity", { time: formatNodeDate(reason.lastActivity) });
  }
  if (reason.code === "firmware_changed") {
    return t("attention.reason.firmwareChanged", { from: reason.from, to: reason.to });
  }
  return t("attention.reason.watchedOk");
}

function entryHtml(entry, formatNodeDate) {
  const node = entry.node || {};
  const meta = [
    roleLabel(node.role),
    shortPrefix(node),
    entry.lastActivity ? t("attention.lastActivity", { time: formatNodeDate(entry.lastActivity) }) : null,
  ].filter(Boolean).join(" · ");
  const reasons = entry.reasons.length
    ? entry.reasons.map((reason) => `<span class="attention-reason ${escapeHtml(reason.severity)}">${escapeHtml(reasonText(reason, formatNodeDate))}</span>`).join("")
    : `<span class="attention-reason ok">${escapeHtml(t("attention.reason.watchedOk"))}</span>`;
  const watchedBadge = entry.watched
    ? `<span class="attention-watched-badge" title="${escapeHtml(t("watch.watched"))}" aria-label="${escapeHtml(t("watch.watched"))}">★</span>`
    : "";
  return `
    <li class="attention-item ${escapeHtml(entry.severity)}${entry.watched ? " watched" : ""}">
      <button type="button" class="attention-row" data-node-key="${escapeHtml(entry.key)}">
        <span class="attention-severity-dot ${escapeHtml(entry.severity)}" aria-hidden="true"></span>
        <span class="attention-main">
          <span class="attention-name">${escapeHtml(node.name || t("common.unknownNode"))}${watchedBadge}</span>
          <small class="attention-meta">${escapeHtml(meta)}</small>
          <span class="attention-reasons">${reasons}</span>
        </span>
        <span class="attention-chevron" aria-hidden="true">›</span>
      </button>
    </li>
  `;
}

export function createAttentionController({
  elements,
  state,
  now = () => Date.now(),
  formatNodeDate = (value) => String(value || ""),
  activityAt = undefined,
  onOpenNode = () => {},
  onOpen = () => {},
}) {
  let overview = buildAttentionOverview([], { now: now() });

  function computeOverview() {
    return buildAttentionOverview([...state.nodeByKey.values()], {
      now: now(),
      watched: state.watchedNodes,
      firmwareChanges: state.firmwareChanges,
      activityAt,
    });
  }

  function updateButton() {
    if (!elements.attentionToggle) return;
    // The persistent badge is only for nodes the user explicitly watches.
    // The full overview remains available after opening the dialog.
    const count = overview.watchedEntries.filter((entry) => entry.reasons.length).length;
    if (elements.attentionToggleLabel) elements.attentionToggleLabel.textContent = t("attention.button");
    if (elements.attentionCount) {
      elements.attentionCount.hidden = count === 0;
      elements.attentionCount.textContent = count > 99 ? "99+" : String(count);
    }
    const label = count
      ? t("attention.buttonAria", { count: formatNumber(count) })
      : t("attention.button");
    elements.attentionToggle.setAttribute("aria-label", label);
    elements.attentionToggle.title = label;
  }

  function renderDialog() {
    if (!elements.attentionDialog?.open) return;
    if (elements.attentionTitle) elements.attentionTitle.textContent = t("attention.title");
    if (elements.attentionClose) elements.attentionClose.setAttribute("aria-label", t("attention.close"));
    if (elements.attentionSummary) {
      elements.attentionSummary.textContent = t("attention.summary", {
        flagged: formatNumber(overview.counts.flagged),
        critical: formatNumber(overview.counts.critical),
        warning: formatNumber(overview.counts.warning),
        watched: formatNumber(overview.counts.watched),
      });
    }
    if (!elements.attentionList) return;
    const sections = [];
    if (overview.watchedEntries.length) {
      sections.push(`
        <section class="attention-section">
          <h3>${escapeHtml(t("attention.sectionWatched"))}</h3>
          <ul class="attention-list">${overview.watchedEntries.map((entry) => entryHtml(entry, formatNodeDate)).join("")}</ul>
        </section>
      `);
    }
    if (overview.attentionEntries.length) {
      const shown = overview.attentionEntries.slice(0, MAX_ATTENTION_ROWS);
      const note = overview.attentionEntries.length > shown.length
        ? `<p class="attention-note">${escapeHtml(t("attention.showing", {
          shown: formatNumber(shown),
          total: formatNumber(overview.attentionEntries.length),
        }))}</p>`
        : "";
      sections.push(`
        <section class="attention-section">
          <h3>${escapeHtml(t("attention.sectionAttention"))}</h3>
          <ul class="attention-list">${shown.map((entry) => entryHtml(entry, formatNodeDate)).join("")}</ul>
          ${note}
        </section>
      `);
    }
    const scrollTop = elements.attentionList.scrollTop;
    elements.attentionList.innerHTML = sections.length
      ? sections.join("")
      : `<p class="attention-empty">${escapeHtml(t("attention.empty"))}</p>`;
    elements.attentionList.scrollTop = scrollTop;
  }

  function refreshTelegramNote() {
    if (!elements.attentionTelegram) return;
    const visible = state.watchSyncAdmin === true;
    elements.attentionTelegram.hidden = !visible;
    elements.attentionTelegram.textContent = visible
      ? t(state.watchSyncEnabled ? "attention.telegramOn" : "attention.telegramOff")
      : "";
  }

  function render() {
    overview = computeOverview();
    updateButton();
    refreshTelegramNote();
    renderDialog();
  }

  function open() {
    if (!elements.attentionDialog || elements.attentionDialog.open) return;
    onOpen();
    elements.attentionDialog.showModal();
    elements.attentionToggle.setAttribute("aria-expanded", "true");
    render();
    elements.attentionClose?.focus({ preventScroll: true });
  }

  function close() {
    if (!elements.attentionDialog?.open) return;
    elements.attentionDialog.close();
    elements.attentionToggle.setAttribute("aria-expanded", "false");
  }

  function bind() {
    if (!elements.attentionToggle || !elements.attentionDialog) return;
    elements.attentionToggle.addEventListener("click", () => {
      if (elements.attentionDialog.open) close();
      else open();
    });
    elements.attentionClose?.addEventListener("click", close);
    elements.attentionDialog.addEventListener("click", (event) => {
      if (event.target === elements.attentionDialog) close();
    });
    elements.attentionDialog.addEventListener("close", () => {
      elements.attentionToggle.setAttribute("aria-expanded", "false");
      elements.attentionToggle.focus({ preventScroll: true });
    });
    elements.attentionList?.addEventListener("click", (event) => {
      const row = event.target instanceof Element ? event.target.closest(".attention-row") : null;
      if (!row) return;
      const node = state.nodeByKey.get(String(row.dataset.nodeKey || "").toUpperCase());
      if (!node) return;
      close();
      onOpenNode(node);
    });
    render();
  }

  return { bind, render, open, close, refreshTelegramNote, get overview() { return overview; } };
}
