import { escapeHtml } from "../html.mjs";
import { registerFeatureNotice } from "./feature-notices.js";
import { formatDateTime, formatDecimal, formatNumber, t } from "./i18n.js";
import {
  PLAYBACK_DURATION_MS,
  PLAYBACK_SPEEDS,
  buildPlaybackChunks,
  metricDeltaPercent,
  overviewHours,
  overviewSummary,
  playbackAdvance,
  playbackBoundaries,
  playbackChunkIndex,
  playbackRange,
  previousComparisonRange,
} from "./history-playback.js";

const tickIntervalMs = 250;
const PLAY_ICON = '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M4 2.5 13 8l-9 5.5z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 16 16" width="12" height="12"><rect x="3.5" y="2.5" width="3" height="11" rx="0.5" fill="currentColor"/><rect x="9.5" y="2.5" width="3" height="11" rx="0.5" fill="currentColor"/></svg>';

export function createHistoryPlaybackController({
  getJson,
  now = () => Date.now(),
  loadChunk = async () => ({ routes: [], truncated: false }),
  onBegin = () => {},
  onApplyChunk = () => {},
  onRender = () => {},
  onDeactivate = () => {},
  onExit = () => {},
  setTimer = (fn, ms) => setInterval(fn, ms),
  clearTimer = (id) => clearInterval(id),
} = {}) {
  const root = document.querySelector("#preview-playback");
  if (!root) return { sync() {}, stop() {}, isActive: () => false };
  const toggleButton = root.querySelector("#preview-playback-toggle");
  const toggleIcon = root.querySelector("#preview-playback-icon");
  const prevButton = root.querySelector("#preview-playback-prev");
  const nextButton = root.querySelector("#preview-playback-next");
  const speedSelect = root.querySelector("#preview-playback-speed");
  const speedLabel = root.querySelector("#preview-playback-speed-label");
  const slider = root.querySelector("#preview-playback-range");
  const timeOutput = root.querySelector("#preview-playback-time");
  const resetButton = root.querySelector("#preview-playback-reset");
  const compareButton = root.querySelector("#preview-playback-compare");
  const status = root.querySelector("#preview-playback-status");
  const note = root.querySelector("#preview-playback-note");
  const comparePanel = root.querySelector("#preview-playback-compare-panel");
  const dot = root.querySelector("#preview-playback-dot");
  const markPlaybackSeen = registerFeatureNotice("meshcorePreviewPlaybackSeen", dot, document.querySelector("#hud-feature-dot"));

  let range = null;
  let chunks = [];
  let loaded = new Map();
  let loading = new Map();
  let session = 0;
  let cursor = 0;
  let engaged = false;
  let playing = false;
  let speed = 2;
  let timer = null;
  let lastTick = 0;
  let loadError = false;
  let truncated = false;
  let compareOpen = false;
  let compareRequest = 0;
  let destroyed = false;

  function clampCursor(value) {
    if (!range) return 0;
    return Math.max(range.from, Math.min(range.to, Number(value) || range.from));
  }

  function chunkIndexAtCurrentCursor() {
    return playbackChunkIndex(chunks, cursor);
  }

  function stopTimer() {
    if (timer != null) clearTimer(timer);
    timer = null;
  }

  function pause() {
    stopTimer();
    playing = false;
  }

  function renderTime() {
    if (!range) {
      if (timeOutput) timeOutput.textContent = "";
      return;
    }
    if (timeOutput) timeOutput.textContent = formatDateTime(cursor);
    if (slider) {
      const span = range.to - range.from;
      const ratio = span > 0 ? (cursor - range.from) / span : 0;
      slider.value = String(Math.round(Math.max(0, Math.min(1, ratio)) * 1000));
    }
  }

  function renderStatus() {
    if (!status) return;
    if (!range) {
      status.textContent = "";
      return;
    }
    if (loadError) {
      status.textContent = t("playback.failed");
      return;
    }
    if (!engaged) {
      status.textContent = t("playback.ready", { count: formatNumber(chunks.length) });
      return;
    }
    const index = chunkIndexAtCurrentCursor();
    if (index < 0) {
      status.textContent = t("playback.progress", {
        time: formatDateTime(cursor),
        current: "0",
        total: formatNumber(chunks.length),
        routes: "0",
      });
      return;
    }
    if (!loaded.has(index)) {
      status.textContent = t("playback.loading");
      return;
    }
    const entry = loaded.get(index);
    let text = entry.routes > 0
      ? t("playback.progress", {
        time: formatDateTime(cursor),
        current: formatNumber(index + 1),
        total: formatNumber(chunks.length),
        routes: formatNumber(entry.routes),
      })
      : t("playback.progress", {
        time: formatDateTime(cursor),
        current: formatNumber(index + 1),
        total: formatNumber(chunks.length),
        routes: "0",
      });
    if (entry.routes === 0) text += ` · ${t("playback.missingChunk")}`;
    if (truncated) text += ` · ${t("playback.truncated")}`;
    status.textContent = text;
  }

  function updateUI() {
    if (destroyed) return;
    if (note) note.textContent = t("playback.note");
    if (toggleButton) {
      if (toggleIcon) toggleIcon.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
      const label = playing ? t("playback.pause") : t("playback.play");
      toggleButton.setAttribute("aria-label", label);
      toggleButton.title = label;
      toggleButton.setAttribute("aria-pressed", String(playing));
      toggleButton.disabled = !range || chunks.length === 0;
    }
    if (prevButton) {
      prevButton.setAttribute("aria-label", t("playback.prev"));
      prevButton.title = t("playback.prev");
      prevButton.disabled = !range || cursor <= range.from;
    }
    if (nextButton) {
      nextButton.setAttribute("aria-label", t("playback.next"));
      nextButton.title = t("playback.next");
      nextButton.disabled = !range || !engaged || cursor >= range.to;
    }
    if (speedSelect) {
      speedSelect.value = String(speed);
      speedSelect.setAttribute("aria-label", t("playback.speed"));
      speedSelect.title = t("playback.speed");
    }
    if (speedLabel) speedLabel.textContent = t("playback.speed");
    if (slider) {
      slider.setAttribute("aria-label", t("playback.range"));
      slider.disabled = !range || chunks.length === 0;
    }
    if (resetButton) {
      resetButton.textContent = t("playback.reset");
      resetButton.title = t("playback.reset");
      resetButton.disabled = !engaged;
    }
    if (compareButton) {
      compareButton.textContent = t("playback.compare");
      compareButton.title = t("playback.compare");
      compareButton.setAttribute("aria-pressed", String(compareOpen));
    }
    root.hidden = !range;
    renderTime();
    renderStatus();
  }

  function renderCompare(currentData, previousData, previousRange) {
    if (!comparePanel || !range) return;
    const current = overviewSummary(currentData);
    const previous = overviewSummary(previousData);
    const incomplete = [currentData, previousData].some(data =>
      "oldest" in data && (data.oldest == null || data.oldest > data.since));
    const rows = [
      ["playback.comparePackets", current.total, previous.total, true],
      ["playback.compareUnique", current.unique, previous.unique, true],
      ["playback.compareObservers", current.observers, previous.observers, true],
      ["playback.compareSnr", current.snr, previous.snr, false],
      ["playback.compareHops", current.hops, previous.hops, false],
    ];
    const valueText = (value, withDelta) => {
      if (value == null) return "—";
      return withDelta ? formatNumber(value) : formatDecimal(value, 1);
    };
    const deltaText = (currentValue, previousValue) => {
      if (incomplete) return "";
      const delta = metricDeltaPercent(currentValue, previousValue);
      if (delta == null) return "";
      return `<small>${delta > 0 ? "+" : ""}${formatNumber(delta)} %</small>`;
    };
    comparePanel.innerHTML = `
      ${incomplete ? `<p class="source-note">${escapeHtml(t("archive.partial"))}</p>` : ""}
      <div class="preview-playback-compare-title">${escapeHtml(t("playback.compareTitle"))}</div>
      <div class="preview-playback-compare-row preview-playback-compare-head">
        <span></span>
        <strong>${escapeHtml(t("playback.compareCurrent"))}</strong>
        <strong>${escapeHtml(t("playback.comparePrevious"))}</strong>
      </div>
      ${rows.map(([key, currentValue, previousValue, withDelta]) => `
        <div class="preview-playback-compare-row">
          <span>${escapeHtml(t(key))}</span>
          <b>${escapeHtml(valueText(currentValue, withDelta))}${withDelta ? deltaText(currentValue, previousValue) : ""}</b>
          <b>${escapeHtml(valueText(previousValue, withDelta))}</b>
        </div>
      `).join("")}
      <p class="source-note">${escapeHtml(`${formatDateTime(range.from)} – ${formatDateTime(range.to)}`)}<br>${escapeHtml(`${formatDateTime(previousRange.from)} – ${formatDateTime(previousRange.to)}`)}</p>
    `;
  }

  async function toggleCompare() {
    if (!range || !comparePanel || !compareButton) return;
    if (compareOpen) {
      compareOpen = false;
      compareRequest += 1;
      comparePanel.hidden = true;
      compareButton.setAttribute("aria-pressed", "false");
      return;
    }
    const previousRange = previousComparisonRange(range);
    if (!previousRange) return;
    compareOpen = true;
    compareButton.setAttribute("aria-pressed", "true");
    comparePanel.hidden = false;
    comparePanel.innerHTML = `<p class="source-note">${escapeHtml(t("playback.compareLoading"))}</p>`;
    const token = ++compareRequest;
    const hours = overviewHours(range);
    if (hours > 744) {
      comparePanel.textContent = t("export.rangeInvalid");
      return;
    }
    try {
      const [currentData, previousData] = await Promise.all([
        getJson(`/api/network-overview?hours=${hours}&until=${range.to}`),
        getJson(`/api/network-overview?hours=${hours}&until=${previousRange.to}`),
      ]);
      if (token !== compareRequest || !compareOpen) return;
      renderCompare(currentData, previousData, previousRange);
    } catch (error) {
      console.error("Porovnání časových oken se nepodařilo načíst", error);
      if (token !== compareRequest || !compareOpen) return;
      comparePanel.innerHTML = `<p class="source-note">${escapeHtml(t("playback.compareFailed"))}</p>`;
    }
  }

  function loadIndex(index) {
    if (!chunks[index]) return Promise.resolve(null);
    if (loaded.has(index)) return Promise.resolve(loaded.get(index));
    if (loading.has(index)) return loading.get(index);
    const token = session;
    const chunk = chunks[index];
    const promise = Promise.resolve()
      .then(() => loadChunk({ ...chunk }))
      .then((result) => {
        if (token !== session) return null;
        const routes = Array.isArray(result?.routes) ? result.routes : [];
        const entry = { routes: routes.length, truncated: Boolean(result?.truncated) };
        loaded.set(index, entry);
        if (entry.truncated) truncated = true;
        loadError = false;
        onApplyChunk(routes, entry.truncated);
        if (engaged && token === session) onRender(cursor);
        return entry;
      })
      .catch((error) => {
        if (token === session) {
          loadError = true;
          console.error("Přehrávání historie: úsek se nepodařilo načíst", error);
        }
        return null;
      })
      .finally(() => {
        if (token !== session) return;
        loading.delete(index);
        updateUI();
      });
    loading.set(index, promise);
    return promise;
  }

  async function ensureUpTo(index) {
    if (index < 0) return;
    const promises = [];
    for (let current = 0; current <= index; current += 1) {
      if (!loaded.has(current) || loading.has(current)) promises.push(loadIndex(current));
    }
    if (promises.length) await Promise.all(promises);
  }

  function tick() {
    if (!playing || !range) return;
    const timestamp = now();
    const delta = Math.max(0, timestamp - lastTick);
    lastTick = timestamp;
    const span = range.to - range.from;
    const next = clampCursor(playbackAdvance(cursor, delta, {
      rangeMs: span,
      speed,
      durationMs: PLAYBACK_DURATION_MS,
    }));
    cursor = next;
    const index = chunkIndexAtCurrentCursor();
    if (index >= 0) void ensureUpTo(index);
    if (engaged) onRender(cursor);
    if (cursor >= range.to) {
      pause();
      const lastIndex = chunks.length - 1;
      if (lastIndex >= 0) {
        void ensureUpTo(lastIndex).then(() => {
          if (engaged) onRender(range.to);
          updateUI();
        });
      }
    }
    updateUI();
  }

  function startTimer() {
    if (!range || timer != null) return;
    playing = true;
    lastTick = now();
    timer = setTimer(tick, tickIntervalMs);
    updateUI();
  }

  async function moveTo(targetCursor, { play = false } = {}) {
    if (!range || !chunks.length) return;
    const token = session;
    stopTimer();
    playing = false;
    if (!engaged) {
      engaged = true;
      loadError = false;
      truncated = false;
      loaded.clear();
      loading.clear();
      markPlaybackSeen?.();
      onBegin();
    }
    cursor = clampCursor(targetCursor);
    updateUI();
    const index = chunkIndexAtCurrentCursor();
    if (index >= 0) await ensureUpTo(index);
    if (token !== session || !engaged) return;
    onRender(cursor);
    updateUI();
    if (play && token === session && engaged) startTimer();
  }

  async function step(direction) {
    if (!range || !chunks.length) return;
    const boundaries = playbackBoundaries(range, chunks);
    pause();
    if (!engaged) {
      if (direction > 0) return;
      let target = range.from;
      for (let index = boundaries.length - 1; index >= 0; index -= 1) {
        if (boundaries[index] < cursor) {
          target = boundaries[index];
          break;
        }
      }
      await moveTo(target);
      return;
    }
    let target = null;
    if (direction < 0) {
      for (let index = boundaries.length - 1; index >= 0; index -= 1) {
        if (boundaries[index] < cursor) {
          target = boundaries[index];
          break;
        }
      }
    } else {
      for (const boundary of boundaries) {
        if (boundary > cursor) {
          target = boundary;
          break;
        }
      }
    }
    if (target == null) return;
    await moveTo(target);
  }

  async function togglePlay() {
    if (!range || !chunks.length) return;
    if (playing) {
      pause();
      updateUI();
      return;
    }
    if (!engaged) {
      const firstChunk = chunks[0];
      await moveTo(firstChunk.to, { play: true });
      return;
    }
    if (cursor >= range.to) {
      cursor = chunks[0].to;
      await moveTo(cursor);
      if (!engaged) return;
      startTimer();
      return;
    }
    startTimer();
  }

  function refresh(windowMs, end) {
    if (engaged || !range) return;
    const reopen = compareOpen;
    sync(windowMs, { from: end - windowMs, to: end });
    if (reopen) void toggleCompare();
  }

  function sync(windowMs, customRange = null) {
    stopTimer();
    session += 1;
    playing = false;
    engaged = false;
    loaded.clear();
    loading.clear();
    loadError = false;
    truncated = false;
    compareOpen = false;
    compareRequest += 1;
    range = playbackRange({ windowMs, customRange, now: now() });
    chunks = buildPlaybackChunks(range);
    cursor = range ? range.to : 0;
    onDeactivate();
    if (comparePanel) comparePanel.hidden = true;
    if (compareButton) compareButton.setAttribute("aria-pressed", "false");
    if (comparePanel) comparePanel.replaceChildren();
    updateUI();
  }

  toggleButton?.addEventListener("click", () => void togglePlay());
  prevButton?.addEventListener("click", () => void step(-1));
  nextButton?.addEventListener("click", () => void step(1));
  speedSelect?.addEventListener("change", () => {
    const value = Number(speedSelect.value);
    speed = PLAYBACK_SPEEDS.includes(value) ? value : 1;
    if (playing) lastTick = now();
    updateUI();
  });
  slider?.addEventListener("input", () => {
    if (!range) return;
    const value = Number(slider.value) / 1000;
    if (!engaged && value >= 1) return;
    pause();
    const target = range.from + Math.round((range.to - range.from) * Math.max(0, Math.min(1, value)));
    void moveTo(target);
  });
  resetButton?.addEventListener("click", () => {
    pause();
    onExit();
  });
  compareButton?.addEventListener("click", () => void toggleCompare());

  return {
    sync,
    refresh,
    stop() {
      pause();
      updateUI();
    },
    isActive: () => engaged,
    destroy() {
      destroyed = true;
      stopTimer();
    },
  };
}
