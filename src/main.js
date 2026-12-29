import { createRouteRenderer, routeSegments } from "./route-renderer.js";
import { createPacketStream } from "./packet-stream.js";
import { createLivePackets } from "./live-packets.js";
import { createRouteAnimationController } from "./route-animation-controller.js";
import { createBasemapManager } from "./basemap-manager.js";
import { createMapLayers } from "./map-layers.js";
import {
  createObserverMapLayer,
  observerHealth,
  observerHealthColor,
  observerLayerVisible,
  observerPopupHtml,
  observerPosition as resolveObserverPosition,
} from "./observer-map-layer.js";
import { OBSERVER_APPROX_FILL_COLOR } from "./observer-colors.js";
import { createNodeLabelLayer } from "./node-label-layer.js";
import { createNodeMapLayer, nodeMarkerStyle, nodeStackRank } from "./node-map-layer.js";
import {
  PREVIEW_MODE_CLASSIC,
  PREVIEW_MODE_VERSION,
  resolvePreviewFontSize,
  resolvePreviewMode,
} from "./preview-mode.js";
import { createPreviewShell } from "./preview-shell.js";
import { createCommentsController } from "./comments-controller.js";
import { createNodeDetailController } from "./node-detail-controller.js";
import { createNodeHealthController } from "./node-health-controller.js";
import { createNodeHistoryController } from "./node-history-controller.js";
import { createHopResolver } from "./hop-resolver.js";
import L from "leaflet";
import QRCode from "qrcode";
import { createState, mapStatusKey } from "./app-state.js";
import { elements } from "./elements.js";
import { createExportController } from "./export-controller.js";
import { createFeedbackController } from "./feedback-controller.js";
import { createCompanionTraceController } from "./companion-trace-controller.js";
import { createApiClient } from "./api-client.js";
import { registerFeatureNotice } from "./feature-notices.js";
import { keys as settingKeys, settings } from "./settings.js";
import { escapeHtml } from "../html.mjs";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import {
  archivePacketLimit,
  archiveQuery,
  isRouteVisible,
  maxRouteHopKm,
  packetPathHashBytes,
  parsePath,
  resolveCandidateChain,
} from "./route-utils.js";
import { haversineKm } from "./los.js";
import { clampActivitySize } from "./activity-size.js";
import { routeHopSnr } from "./route-snr.js";
import { createPerfMonitor } from "./perf.js";
import {
  LIVE_ROUTE_DRAW_MS,
} from "./route-animation.js";
import { observerAnchor } from "./observer-locations.js";
import { createPhotoGalleryController } from "./photo-gallery-controller.js";
import { createPhotoLightboxController } from "./photo-lightbox-controller.js";
import { createPhotoManageController } from "./photo-manage-controller.js";
import { createPhotoTokenStore } from "./photo-token-store.js";
import { createNodeInfoTokenStore } from "./node-info-token-store.js";
import { applyAdvertPosition, mergeNodeSnapshot } from "./node-position.js";
import { createPhotoUploadController } from "./photo-upload-controller.js";
import { getPhotoJson, voteForPhoto } from "./photo-vote-client.js";
import { createSearchController } from "./search-controller.js";
import { createStatsController } from "./stats-controller.js";
import { bindNodeList } from "./node-list-controller.js";
import { bindPacketHistory } from "./packet-history-controller.js";
import { createLosController } from "./los-controller.js";
import { createCoverageController } from "./coverage-controller.js";
import { createActivityMapController } from "./activity-map-controller.js";
import { ACTIVITY_MAP_MODES } from "./activity-map-layer.js";
import { createAttentionController } from "./attention-controller.js";
import {
  normalizeNodeKey,
  parseAttentionAcknowledgements,
  parseFirmwareBaseline,
  parseFirmwareChanges,
  parseWatchedNodes,
  recordFirmwareChanges,
  serializeAttentionAcknowledgements,
  serializeFirmwareBaseline,
  serializeFirmwareChanges,
  serializeWatchedNodes,
} from "./node-attention.js";
import {
  buildViewParams,
  liveViewUrl,
  parseRouteWindowParam,
  parseViewParams,
} from "./url-state.js";
import { createHistoryPlaybackController } from "./history-playback-controller.js";
import {
  isNewNode,
  isNodeRoleAllowed,
  nodeCzHealthUrl,
  nodeLastActivity,
  nodeMetric,
  rankNodeTiers,
  validCoords,
} from "./node-model.js";
import {
  archivePacketCandidates,
  buildNeighborIndex,
  groupTraceObservations,
  mergePacketOccurrences,
  routeDetailSteps,
  RouteStore,
  RouteVersionState,
  routeTimestamp,
  summarizeArchiveLinks,
} from "./route-model.js";
import {
  applyStaticTranslations,
  formatDate,
  formatDateTime,
  formatDateTimeShort,
  formatDecimal,
  formatNumber,
  formatPercent,
  formatTime,
  getLocale,
  roleLabel,
  setLocale,
  t,
  tCount,
} from "./i18n.js";
import {
  batteryTypeName,
  countWithRank,
  formatHops,
  formatObservers,
  formatScore,
  rankSuffix,
  scoredWithRank,
  temperatureSourceName,
  usefulnessGrade,
  voltageSourceName,
} from "./format-utils.js";

applyStaticTranslations();
if (getLocale() === "en") document.querySelector("#telemetry-firmware-info").hash = "english";

const MAX_FEED_ITEMS = 8;
const FEED_SOURCE_LIMIT = MAX_FEED_ITEMS * 4;
const HISTORY_FEED_ITEMS = 300;
const HISTORY_SOURCE_LIMIT = 2000;
const FEED_RENDER_INTERVAL_MS = 2_000;
const FEED_AUTO_RESUME_MS = 2_500;
const FEED_SCROLL_RESUME_MS = 6_000;
const MAX_MAP_ZOOM = 19;
const MAX_LIVE_RENDERED = 350;
const MAX_LIVE_STORED = 3000;
const MAX_ROUTE_PATH_LENGTH = 32;
const DEFAULT_ROUTE_RETENTION_MS = 30_000;
const ROUTE_RETENTION_OPTIONS = [15_000, 30_000, 60_000, 120_000];
const ROUTE_HISTORY_LIMIT = 1200;
const NODE_ACTIVE_MS = 12 * 60 * 60 * 1000;
const NODE_RANKING_ACTIVE_MS = 24 * 60 * 60 * 1000;
const BASE_DATA_REFRESH_MS = 15 * 60 * 1000;
const OBSERVER_REFRESH_MS = 5 * 60 * 1000;
const BUILD_CHECK_MS = 60_000;
const BUILD_RELOAD_KEY = "meshcoreAutoReloadBuild";
const ARCHIVE_REFRESH_MS = 60_000;
const ARCHIVE_MAX_ROUTES = 6000;
const ROUTE_CACHE_KEY = "meshcoreLiveRouteCache";
const ROUTE_CACHE_VERSION = 1;
const ROUTE_CACHE_MAX = 200;
const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000;
const ROUTE_CACHE_SAVE_MS = 5_000;
const NODE_CULL_PAD = 0.25;
const NODE_REFRESH_DEBOUNCE_MS = 300;
const SNR_GOOD_DB = 5;
const SNR_FAIR_DB = 0;
const ROUTE_COLORS = {
  2: "#246fc4",
  4: "#2bbf88",
  5: "#246fc4",
  8: "#d87412",
  9: "#d61f8c",
  default: "#9547b7",
};
const TYPE_LABELS = {
  0: "REQ",
  1: "RESPONSE",
  2: "DIRECT",
  3: "ACK",
  4: "ADVERT",
  5: "CHANNEL",
  6: "DATA",
  7: "ANON REQ",
  8: "PATH",
  9: "TRACE",
  10: "MULTIPART",
  11: "CONTROL",
};
const APP_BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const IS_BETA = import.meta.env.VITE_BETA === "1";
if (IS_BETA) document.querySelector("#beta-footer-link")?.remove();
const MAP_PATH = APP_BASE ? `${APP_BASE}/` : "/";

function nodeDetailPathKey(pathname = location.pathname) {
  const rest = APP_BASE && pathname.startsWith(APP_BASE)
    ? pathname.slice(APP_BASE.length)
    : pathname;
  const match = rest.match(/^\/nod\/([0-9a-f]{64})\/?$/i);
  return match ? match[1].toLowerCase() : null;
}

const INITIAL_DETAIL_KEY = nodeDetailPathKey();
function nodeDetailPath(key) {
  return `${APP_BASE}/nod/${String(key || "").toLowerCase()}`;
}

function appPath(path) {
  return `${APP_BASE}${path}`;
}

const { getResponse, getJsonWithResponse, getJson, postJson } = createApiClient(appPath);

const INITIAL_PARAMS = new URLSearchParams(location.search);
const PREVIEW_MODE = resolvePreviewMode({
  params: INITIAL_PARAMS,
  beta: IS_BETA,
  stored: settings.get(settingKeys.previewMode),
});
let previewShell = null;
let historyPlayback = null;
let attentionController = null;
let nodeListController = null;
let liveUrlReady = false;
let applyingViewUrl = false;
const ALL_NODE_ROLES = ["repeater", "companion", "room", "sensor", "unknown"];
const ALL_HASH_SIZES = [1, 2, 3];
const ALL_HEALTH_STATUSES = ["full", "ok", "warn", "critical", "stale"];
const HEALTH_STATUS_FILTERS = [...ALL_HEALTH_STATUSES, "below-ok", "problem"];
const REDUCED_MOTION = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
const mobileSheetQuery = window.matchMedia("(max-width: 700px)");
const FORCE_MOBILE_SHEET = INITIAL_PARAMS.get("sheet") === "1";
const INITIAL_NODE_KEY = INITIAL_PARAMS.get("node")?.trim().toUpperCase() || null;
const INITIAL_PACKET_HASH = /^[0-9a-f]{4,64}$/i.test(INITIAL_PARAMS.get("packet") || "")
  ? INITIAL_PARAMS.get("packet").toLowerCase()
  : null;
const INITIAL_ZOOM = Number(INITIAL_PARAMS.get("z"));

const themeSelect = document.querySelector("#theme-select");
const storedTheme = settings.get(settingKeys.theme);
const storedLightTheme = settings.get(settingKeys.lightTheme);
themeSelect.value = (storedLightTheme ?? storedTheme) === "muted" ? "muted" : "light";
const FONT_SIZE_VALUES = ["xsmall", "small", "normal", "large", "xlarge", ...(PREVIEW_MODE ? ["xxlarge"] : [])];
const legacyFontSize = settings.get(settingKeys.fontSize);
const previewFontSize = settings.get(settingKeys.previewFontSize);
const storedFontSize = PREVIEW_MODE
  ? resolvePreviewFontSize({ preview: previewFontSize, legacy: legacyFontSize })
  : legacyFontSize;
if (PREVIEW_MODE && !previewFontSize && legacyFontSize) {
  settings.set(settingKeys.previewFontSize, storedFontSize);
}
const initialFontSize = PREVIEW_MODE
  ? storedFontSize
  : (FONT_SIZE_VALUES.includes(storedFontSize) ? storedFontSize : "small");
document.documentElement.dataset.theme = storedTheme === "dark" ? "dark" : themeSelect.value;
document.documentElement.dataset.fontSize = initialFontSize;

// Pinch over UI must not zoom the whole page; the map and photo lightbox handle their own gestures.
const pinchOwnedSelector = "#map, .photo-lightbox-stage";
function isPinchOwnedTarget(target) {
  return target instanceof Element && Boolean(target.closest(pinchOwnedSelector));
}
function preventPagePinch(event) {
  // The map handles its own pinch; the photo lightbox has a custom two-finger zoom.
  if (!(event.target instanceof Element && event.target.closest("#map"))) event.preventDefault();
}
document.addEventListener("gesturestart", preventPagePinch, { passive: false });
document.addEventListener("gesturechange", preventPagePinch, { passive: false });
document.addEventListener("touchmove", (event) => {
  if (event.touches.length > 1 && !isPinchOwnedTarget(event.target)) event.preventDefault();
}, { passive: false });


elements.otherTypesToggle.checked = settings.flag(settingKeys.otherTypes);
elements.buildStamp.textContent = `build ${typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev"}`;
if (IS_BETA) {
  elements.betaBadge.hidden = false;
  document.title = "MeshCore CZ · beta";
  elements.betaNotice.hidden = false;
  elements.betaNoticeTitle.textContent = t("lang.betaTitle");
  elements.betaNoticeText.textContent = t("lang.betaNotice");
  elements.betaNoticeLink.textContent = t("lang.betaCta");
  elements.betaNoticeLink.href = getLocale() === "en"
    ? "https://mapa.meshcore.cz/?lang=en"
    : "https://mapa.meshcore.cz/";
}
elements.exportToggle.hidden = !PREVIEW_MODE;

const previewModeBlock = document.querySelector("#preview-mode-block");
const previewModeSelect = document.querySelector("#preview-mode-select");
const previewExitButton = document.querySelector("#preview-exit-button");

function applyPreviewModePreference(value) {
  const next = value === PREVIEW_MODE_VERSION ? PREVIEW_MODE_VERSION : PREVIEW_MODE_CLASSIC;
  const current = PREVIEW_MODE === PREVIEW_MODE_VERSION ? PREVIEW_MODE_VERSION : PREVIEW_MODE_CLASSIC;
  if (next === current) return;
  settings.set(settingKeys.previewMode, next);
  const url = new URL(location.href);
  url.searchParams.delete("preview");
  url.searchParams.delete("from");
  url.searchParams.delete("to");
  location.replace(url.toString());
}

if (previewModeBlock && previewModeSelect) {
  previewModeBlock.hidden = false;
  previewModeBlock.dataset.settingsNew = "preview-mode-v2";
  previewModeSelect.value = PREVIEW_MODE === PREVIEW_MODE_VERSION ? PREVIEW_MODE_VERSION : PREVIEW_MODE_CLASSIC;
  if (previewExitButton) previewExitButton.hidden = PREVIEW_MODE !== PREVIEW_MODE_VERSION;
  previewModeSelect.addEventListener("change", () => {
    applyPreviewModePreference(previewModeSelect.value);
  });
  previewExitButton?.addEventListener("click", () => {
    applyPreviewModePreference(PREVIEW_MODE_CLASSIC);
  });
}

const nextLocale = getLocale() === "cs" ? "en" : "cs";
const langButton = document.createElement("button");
langButton.id = "lang-toggle";
langButton.className = "external-link lang-toggle";
langButton.type = "button";
langButton.textContent = nextLocale.toUpperCase();
const langLabel = t(nextLocale === "en" ? "lang.switchToEnglish" : "lang.switchToCzech");
langButton.title = langLabel;
langButton.setAttribute("aria-label", langLabel);
langButton.addEventListener("click", () => {
  const next = getLocale() === "cs" ? "en" : "cs";
  setLocale(next);
  const url = new URL(location.href);
  url.searchParams.set("lang", next);
  location.replace(url);
});
elements.themeToggle.after(langButton);
if (elements.fontSizeLabel) elements.fontSizeLabel.textContent = t("fontSize.label");
if (elements.fontSizeSelect) {
  if (PREVIEW_MODE) elements.fontSizeSelect.add(new Option(t("fontSize.xxlarge"), "xxlarge"));
  elements.fontSizeSelect.value = initialFontSize;
  for (const option of elements.fontSizeSelect.options) {
    option.textContent = t(`fontSize.${option.value}`);
  }
  elements.fontSizeSelect.addEventListener("change", () => {
    const next = FONT_SIZE_VALUES.includes(elements.fontSizeSelect.value)
      ? elements.fontSizeSelect.value
      : PREVIEW_MODE ? "normal" : "small";
    document.documentElement.dataset.fontSize = next;
    settings.set(PREVIEW_MODE ? settingKeys.previewFontSize : settingKeys.fontSize, next);
    scheduleNodeLabels();
  });
}
elements.animationToggle.checked = settings.flag(settingKeys.animateRoutes, true);
elements.routeEraseToggle.checked = settings.flag(settingKeys.eraseRoutes);

function initialRouteRetentionMs() {
  const fromUrl = Number(INITIAL_PARAMS.get("retention")) * 1000;
  if (ROUTE_RETENTION_OPTIONS.includes(fromUrl)) return fromUrl;
  const stored = Number(settings.get(settingKeys.retention));
  return ROUTE_RETENTION_OPTIONS.includes(stored) ? stored : DEFAULT_ROUTE_RETENTION_MS;
}

const initialRetentionMs = initialRouteRetentionMs();
elements.routeRetention.value = String(initialRetentionMs);

const state = createState({
  elements,
  initialRetentionMs,
  allowedRoles: ALL_NODE_ROLES,
});
state.watchedNodes = parseWatchedNodes(settings.get(settingKeys.watchedNodes));
state.attentionAcknowledged = parseAttentionAcknowledgements(settings.get(settingKeys.attentionAcknowledged));
state.firmwareBaseline = parseFirmwareBaseline(settings.get(settingKeys.firmwareBaseline));
state.firmwareChanges = parseFirmwareChanges(settings.get(settingKeys.firmwareChanges));
const markNodeWatchSeen = registerFeatureNotice(
  "meshcoreNodeWatchSeen",
  elements.watchedOnlyNewDot,
  document.querySelector("#hud-feature-dot"),
);
const markHealthRingsSeen = registerFeatureNotice(
  "meshcoreHealthRingsSeen",
  elements.healthOnlyNewDot,
  document.querySelector("#hud-feature-dot"),
);
const markAttentionSeen = registerFeatureNotice(
  "meshcoreNodeAttentionSeen",
  document.querySelector("#attention-new-dot"),
  document.querySelector("#hud-feature-dot"),
);

function applyInitialFilters() {
  const rolesParam = INITIAL_PARAMS.get("roles");
  if (rolesParam !== null) {
    const roles = rolesParam.split(",").map((role) => role.trim()).filter((role) => ALL_NODE_ROLES.includes(role));
    if (rolesParam.trim() === "" || roles.length) {
      state.allowedRoles = new Set(roles);
      for (const input of elements.roleToggles) {
        input.checked = roles.includes(input.id.replace("role-toggle-", ""));
      }
    }
  }
  const sizesParam = INITIAL_PARAMS.get("sizes");
  if (sizesParam !== null) {
    const sizes = sizesParam.split(",").map(Number).filter((size) => ALL_HASH_SIZES.includes(size));
    if (sizesParam.trim() === "" || sizes.length) {
      state.allowedHashBytes = new Set(sizes);
      for (const input of elements.sizeToggles) {
        input.checked = sizes.includes(Number(input.id.replace("size-toggle-", "")));
      }
    }
  }
  const readFlag = (name) => {
    const value = INITIAL_PARAMS.get(name);
    if (value === "1") return true;
    if (value === "0") return false;
    return null;
  };
  const otherTypes = readFlag("other");
  if (otherTypes !== null) {
    state.showOtherPacketTypes = otherTypes;
    elements.otherTypesToggle.checked = otherTypes;
  }
  const labels = readFlag("labels");
  if (labels !== null) {
    state.showNodeLabels = labels;
    elements.nodeLabelsToggle.checked = labels;
  }
  const hidden = readFlag("hide");
  if (hidden !== null) {
    state.hideRoutes = hidden;
    elements.hideRoutesToggle.checked = hidden;
  }
  const animate = readFlag("animate");
  if (animate !== null) {
    state.animationEnabled = animate;
    elements.animationToggle.checked = animate;
  }
  const erase = readFlag("erase");
  if (erase !== null) {
    state.routeEraseEnabled = erase;
    elements.routeEraseToggle.checked = erase;
  }
  elements.routeEraseToggle.disabled = !state.animationEnabled;
  const photos = readFlag("photos");
  if (photos !== null) {
    state.photosOnly = photos;
    elements.photosOnlyToggle.checked = photos;
  }
  const health = readFlag("health");
  if (health !== null) {
    state.healthOnly = health;
    elements.healthOnlyToggle.checked = health;
  }
  const healthStatus = INITIAL_PARAMS.get("healthStatus");
  if (HEALTH_STATUS_FILTERS.includes(healthStatus)) {
    state.healthStatus = healthStatus;
    elements.healthStatusSelect.value = healthStatus;
  }
  const healthValues = readFlag("healthValues");
  if (healthValues !== null) state.showHealthValues = healthValues;
  const healthValueMode = INITIAL_PARAMS.get("healthValue");
  if (healthValueMode === "temperature" || healthValueMode === "voltage") state.healthValueMode = healthValueMode;
  elements.healthValuesToggle.checked = state.showHealthValues;
  elements.healthValueMode.value = state.healthValueMode;
  elements.healthValueModeWrap.hidden = !state.showHealthValues;
  elements.healthStatusBlock.hidden = !state.healthOnly;
  updateHealthLegend();
  const inactive = readFlag("inactive");
  if (inactive !== null) {
    state.inactiveOnly = inactive;
    elements.inactiveOnlyToggle.checked = inactive;
  }
  const observers = readFlag("observers");
  if (observers !== null) state.showObservers = observers;
  const watched = readFlag("watched");
  if (watched !== null) {
    state.watchedOnly = watched;
    elements.watchedOnlyToggle.checked = watched;
  }
  const activity = INITIAL_PARAMS.get("activity");
  if (ACTIVITY_MAP_MODES.includes(activity)) state.activityMode = activity;
}

applyInitialFilters();
const routeStore = new RouteStore({
  retentionMs: initialRetentionMs,
  feedLimit: FEED_SOURCE_LIMIT,
  capacity: MAX_LIVE_STORED,
});
const routeVersions = new RouteVersionState();
const perf = createPerfMonitor(new URLSearchParams(location.search).has("perf"), { beta: IS_BETA });
const liveStarts = perf.routes ? new Map() : null;

const map = L.map("map", {
  center: [49.82, 15.45],
  zoom: 7,
  minZoom: 6,
  maxZoom: MAX_MAP_ZOOM,
  zoomControl: false,
  preferCanvas: true,
  zoomAnimation: !REDUCED_MOTION,
  fadeAnimation: !REDUCED_MOTION,
  markerZoomAnimation: !REDUCED_MOTION,
});

L.control.zoom({ position: "bottomleft" }).addTo(map);

const mapCredits = document.querySelector("#map .leaflet-control-attribution");
if (mapCredits) {
  const syncMapCreditsHeight = () => {
    document.documentElement.style.setProperty("--map-credits-height", `${mapCredits.offsetHeight}px`);
  };
  syncMapCreditsHeight();
  if (typeof ResizeObserver === "function") new ResizeObserver(syncMapCreditsHeight).observe(mapCredits);
}

const initialLatValue = INITIAL_PARAMS.get("lat");
const initialLonValue = INITIAL_PARAMS.get("lon");
const initialLat = initialLatValue == null ? NaN : Number(initialLatValue);
const initialLon = initialLonValue == null ? NaN : Number(initialLonValue);
if (Number.isFinite(initialLat) && Number.isFinite(initialLon)
  && initialLat >= -90 && initialLat <= 90 && initialLon >= -180 && initialLon <= 180) {
  const initialViewZoom = INITIAL_PARAMS.has("z") && Number.isFinite(INITIAL_ZOOM)
    ? Math.max(6, Math.min(MAX_MAP_ZOOM, INITIAL_ZOOM))
    : map.getZoom();
  map.setView([initialLat, initialLon], initialViewZoom);
}

const basemapManager = createBasemapManager({
  L,
  map,
  beta: IS_BETA,
  params: INITIAL_PARAMS,
  getTheme: () => document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  onActiveKeyChange: () => syncBaseLayerUi(),
  onLayerApplied: () => scheduleWebGLMarkers(),
});
let mapLibreMarkerPreview = null;
let webglMarkerTimer = null;
let markWinterLayersSeen = null;
let markWinterContourLabelsSeen = null;

function syncWinterLayerOptions() {
  if (!elements.winterLayerOptions) return;
  const options = basemapManager.getWinterOptions();
  elements.winterLayerOptions.hidden = basemapManager.getActiveKey() !== "winter";
  elements.winterReliefToggle.checked = options.relief;
  elements.winterContoursToggle.checked = options.contours;
}

function syncBaseLayerUi() {
  const activeKey = basemapManager.getActiveKey();
  const buttonKey = activeKey === "dark" ? "osm" : activeKey;
  for (const button of elements.baseLayerButtons) {
    button.classList.toggle("active", button.dataset.layer === buttonKey);
  }
  syncWinterLayerOptions();
}

syncBaseLayerUi();

async function updateWinterLayerOptions(nextRelief, nextContours) {
  try {
    await basemapManager.updateWinterOptions({
      relief: Boolean(nextRelief),
      contours: Boolean(nextContours),
    });
    syncWinterLayerOptions();
    markWinterLayersSeen?.();
    markWinterContourLabelsSeen?.();
    scheduleLiveUrlSync();
  } catch (error) {
    syncWinterLayerOptions();
    console.error("Vrstvy Zimní mapy se nepodařilo přepnout", error);
  }
}

const {
  nodeLayer,
  routeLayer,
  companionTraceLayer,
  observerLayer,
  selectedRouteLayer,
  neighborLayer,
  snrLabelLayer,
  nodeLabelLayer,
  healthLayer,
  routeRenderer,
  routeSvgRenderer,
  setRouteLayerVisible,
  setSelectedRouteLayerVisible,
  setObserverLayerVisible,
  setNeighborLayerVisible,
} = createMapLayers({ L, map, perf });
function syncObserverLayerVisibility() {
  setObserverLayerVisible(observerLayerVisible(state));
  scheduleWebGLMarkers();
}
elements.observersToggle.checked = state.showObservers;
syncObserverLayerVisibility();
const activityMapLayer = createActivityMapController({
  L, map, state, observerPosition, observerHealth, nowMs, getJson,
  onModeChange: () => scheduleLiveUrlSync(),
});
const nodeLabelLayerController = createNodeLabelLayer({
  L,
  map,
  state,
  layer: nodeLabelLayer,
  passesFilters: nodePassesFilters,
  healthSnapshot: nodeHealthSnapshot,
  healthStatus: nodeHealthStatusCode,
  healthValueMode: () => state.healthValueMode,
  locale: getLocale,
});
const scheduleNodeLabels = nodeLabelLayerController.schedule;
const rebuildNodeLabels = nodeLabelLayerController.rebuild;
const nodeMapLayer = createNodeMapLayer({
  L,
  map,
  state,
  layer: nodeLayer,
  healthLayer,
  now: nowMs,
  isActive: (node, now) => nodeIsActive(node, now, NODE_ACTIVE_MS),
  passesFilters: nodePassesFilters,
  tooltipContent: nodeTooltip,
  popupContent: (entry) => nodePopup(entry.node, nodeIsActive(entry.node, nowMs(), NODE_ACTIVE_MS)),
  onPopupOpen: (event, entry) => setupNodePopup(event.popup, entry.node),
  onClick: handleNodeMarkerClick,
  afterRefresh: scheduleOpenNodePopupRefresh,
  healthSnapshot: nodeHealthSnapshot,
  healthStatus: nodeHealthStatusCode,
  healthSampleText: nodeHealthSampleText,
  locale: getLocale,
});
const {
  add: addNodeMarker,
  applyMembership: applyNodeMembership,
  applyStackOrder: applyNodeStackOrder,
  applyStyle: applyNodeStyle,
  refreshPresentation: refreshNodePresentation,
  remove: removeNodeMarker,
  reveal: revealNodeMarker,
  syncHealthBadges,
} = nodeMapLayer;
let snrLabelTimer = null;
let snrLabelSignature = "";
if (routesSuppressed()) {
  setRouteLayerVisible(false);
  setSelectedRouteLayerVisible(false);
}
elements.hideRoutesToggle.checked = state.hideRoutes;

const { liveRouteErasureEnabled, updateRouteErasure, updateRouteAnimation } =
  createRouteAnimationController({ state, map, routeLayer, routeRenderer, perf });

function nodeHealthStatusCode(node) {
  const status = String(node?.health?.batteryStatus || "").toLowerCase();
  return ALL_HEALTH_STATUSES.includes(status) ? status : (node?.health ? "unknown" : "none");
}

function nodeHealthStatusText(node) {
  const status = nodeHealthStatusCode(node);
  return status === "unknown" || status === "none" ? null : t(`node.healthBattery.${status}`);
}

function nodeHealthSnapshot(node) {
  const health = node?.health && typeof node.health === "object" ? node.health : null;
  const battery = health?.batteryMv != null && Number.isFinite(Number(health.batteryMv))
    ? Number(health.batteryMv)
    : null;
  const temperature = health?.temperatureC != null && Number.isFinite(Number(health.temperatureC))
    ? Number(health.temperatureC)
    : null;
  const humidity = health?.humidityPct != null && Number.isFinite(Number(health.humidityPct))
    ? Number(health.humidityPct)
    : null;
  const current = health?.currentMa != null && Number.isFinite(Number(health.currentMa))
    ? Number(health.currentMa)
    : null;
  return { battery, current, health, humidity, temperature };
}

function nodeHealthSampleText(node) {
  const observedAt = node?.health?.sampleAt || node?.health?.observedAt;
  return observedAt ? t("node.healthSampleTime", { time: formatDateTimeShort(observedAt) }) : "";
}

function nodeHealthMatchesFilter(node, filter) {
  if (filter === "all") return true;
  const status = nodeHealthStatusCode(node);
  if (filter === "below-ok") return status === "warn" || status === "critical";
  if (filter === "problem") return status === "warn" || status === "critical" || status === "stale";
  return status === filter;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

function formatNodeDate(value) {
  if (!value) return t("common.unknown");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t("common.unknown");
  const diff = nowMs() - date.getTime();
  if (diff >= 0 && diff < 60_000) return t("common.justNow");
  if (diff >= 0 && diff < 60 * 60_000) return tCount("units.minutesAgo", Math.floor(diff / 60_000));
  if (diff >= 0 && diff < 24 * 60 * 60_000) return tCount("units.hoursAgo", Math.floor(diff / (60 * 60_000)));
  if (diff >= 0 && diff < 7 * 24 * 60 * 60_000) return tCount("units.daysAgo", Math.floor(diff / (24 * 60 * 60_000)));
  const time = formatTime(date);
  const now = new Date();
  const isToday = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  return isToday ? time : `${formatDate(date)} ${time}`;
}

function renderNodeDetails(title, rows, help = "", className = "") {
  const details = rows
    .filter(([, value]) => value != null)
    .map(([label, value, description, rowClass, extraHtml]) => `
      <div${rowClass ? ` class="${escapeHtml(rowClass)}"` : ""}>
        <dt>${escapeHtml(label)}${description ? ` <span class="node-metric-info" title="${escapeHtml(description)}" aria-label="${escapeHtml(description)}">i</span>` : ""}${extraHtml || ""}</dt>
        <dd>${escapeHtml(value)}</dd>
      </div>
    `)
    .join("");
  return details ? `
    <section class="node-popup-details${className ? ` ${className}` : ""}">
      <div class="node-popup-details-title"><h4>${escapeHtml(title)}</h4>${help}</div>
      <dl>${details}</dl>
    </section>
  ` : "";
}

function meshCoreContactType(role) {
  if (role === "repeater") return 2;
  if (role === "room") return 3;
  if (role === "sensor") return 4;
  return 1;
}

function meshCoreContactPayload(node) {
  const params = new URLSearchParams({
    name: String(node.name || node.public_key.slice(0, 8)).trim(),
    public_key: node.public_key.toLowerCase(),
    type: String(meshCoreContactType(node.role)),
  });
  return `meshcore://contact/add?${params}`;
}

function clearSelectedLayers() {
  selectedRouteLayer.clearLayers();
  clearTimeout(state.selectedRouteTimeout);
  state.selectedRouteHashBytes = 0;
  state.selectedRouteId = null;
  state.selectedRoutePacketType = null;
  state.selectedRouteTimeout = null;
}

function clearSelectedPacket(expectedHash = null) {
  if (!state.selectedPacketHash) return;
  if (expectedHash && state.selectedPacketHash.toLowerCase() !== String(expectedHash).toLowerCase()) return;
  if (state.packetFocus) return;
  state.selectedPacketHash = null;
  scheduleLiveUrlSync();
}

function exitPacketFocus() {
  if (!state.packetFocus) return;
  state.packetFocus = null;
  state.selectedPacketHash = null;
  clearSelectedLayers();
  applyRouteVisibility();
  elements.packetFocusBar.hidden = true;
  syncRoutePresentation();
  scheduleLiveUrlSync();
}

function previewContextActive() {
  return Boolean(PREVIEW_MODE && document.documentElement.dataset.preview === "2");
}

function closePreviewContext() {
  const panel = document.querySelector("#preview-context");
  if (!panel) return;
  panel.hidden = true;
  document.querySelector("#preview-context-content")?.replaceChildren();
  clearSelectedPacket();
  previewShell?.syncHudToggle();
}

function openPreviewContext(html) {
  const panel = document.querySelector("#preview-context");
  const content = document.querySelector("#preview-context-content");
  if (!panel || !content) return null;
  content.innerHTML = html;
  panel.hidden = false;
  previewShell?.syncHudToggle();
  return content;
}

function clearSelectedRoute() {
  closePreviewContext();
  if (state.packetFocus) {
    exitPacketFocus();
    return;
  }
  clearSelectedLayers();
}

function showRouteOnMap(route) {
  if (state.packetFocus) exitPacketFocus();
  else clearSelectedLayers();
  state.selectedRouteId = route.id;
  state.selectedRouteHashBytes = route.hashBytes;
  state.selectedRoutePacketType = route.packetType;
  const latLngs = route.points.map((point) => [point.lat, point.lon]);
  const segments = routeSegments(route.points);
  for (const segment of segments) {
    const line = L.polyline(segment, {
      renderer: routeRenderer,
      color: route.color,
      interactive: true,
      lineCap: "round",
      lineJoin: "round",
      opacity: 0.95,
      weight: 5,
    }).addTo(selectedRouteLayer);
    line.on("click", (event) => {
      L.DomEvent.stopPropagation(event);
      openRouteDetail(route, event.latlng);
    });
  }

  route.points.forEach((point, index) => {
    L.marker([point.lat, point.lon], {
      icon: L.divIcon({
        className: "route-step-marker",
        html: String(index + 1),
        iconAnchor: [9, 9],
        iconSize: [18, 18],
      }),
    })
      .bindTooltip(escapeHtml(point.name), { className: "node-tooltip", direction: "top" })
      .addTo(selectedRouteLayer);
  });

  map.closePopup();
  map.fitBounds(L.latLngBounds(latLngs), { maxZoom: 11, padding: [40, 40] });
  state.selectedRouteTimeout = setTimeout(clearSelectedRoute, state.retentionMs);
}

function routeDetailHtml(route) {
  const points = route.points || [];
  const analyzerUrl = analyzerPacketUrl(route.packetHash);
  let totalMeters = 0;
  const steps = routeDetailSteps(route);
  const incomplete = steps.some(({ missing, gap }) => missing || gap);
  let position = 0;
  const rows = steps.map(({ point, index, missing, gap }) => {
    if (gap) return `<li class="route-hop-missing"><i>…</i><span>${t("route.unresolved")}</span></li>`;
    position += 1;
    if (missing) {
      const snr = routeHopSnr(route, missing);
      const status = [t(`route.${missing.reason}`), snr == null ? null : `SNR ${formatDecimal(snr, 1)} dB`]
        .filter(Boolean).join(" · ");
      const name = missing.name && missing.prefix ? `${missing.name} (${missing.prefix})` : missing.name || missing.prefix;
      return `<li class="route-hop-missing"><i>${position}</i><span title="${escapeHtml(name)}">${escapeHtml(name)}</span><small>${escapeHtml(status)}</small></li>`;
    }
    const previous = points[index - 1];
    let distance = "—";
    if (previous && !point.breakBefore) {
      const meters = map.distance([previous.lat, previous.lon], [point.lat, point.lon]);
      totalMeters += meters;
      distance = `${formatDecimal(meters / 1000, 1)} km`;
    }
    const hopSnr = routeHopSnr(route, point, index);
    const detail = [distance, hopSnr != null ? `SNR ${formatDecimal(hopSnr, 1)} dB` : null]
      .filter(Boolean).map((value) => escapeHtml(value)).join(" · ");
    return `<li><i>${position}</i><span>${escapeHtml(point.name || t("common.unknownShort"))}</span><small>${detail}</small></li>`;
  }).join("");
  const snr = route.snrValues?.length
    ? `${t("route.snr")} ${route.snrValues.map((value) => value == null ? "—" : formatDecimal(value, 1)).join(" / ")} dB`
    : null;
  const meta = [
    formatHops(Math.max(1, position - 1)),
    formatObservers(route.observerCount),
    `${route.hashBytes}B`,
    route.scope?.trim(),
    snr,
  ].filter(Boolean).map((value) => escapeHtml(value)).join(" · ");
  const anomalies = routeAnomalies(route);
  return `
    <section class="route-popup-card">
      <header>
        <div><small>${t("route.detail")}</small><h3>${escapeHtml(route.typeLabel)} · ${route.hashBytes}B</h3></div>
        <time>${escapeHtml(formatDateTime(route.timestamp))}</time>
      </header>
      <div class="route-popup-summary">
        <p><strong>${escapeHtml(route.from)}</strong> <span>→</span> <strong>${escapeHtml(route.to)}</strong></p>
        <small>${meta}</small>
        <small>${t(incomplete ? "route.distanceKnown" : "route.distanceTotal", { distance: formatDecimal(totalMeters / 1000, 1) })}</small>
        ${anomalies.length ? `<small class="route-anomaly-line">⚠ ${anomalies.map((value) => escapeHtml(value)).join(" · ")}</small>` : ""}
      </div>
      <h4>${t("route.steps")}</h4>
      <ol class="route-hop-list">${rows}</ol>
      <div class="route-popup-actions">
        <button class="route-show-on-map" type="button">${t("route.showOnMap")}</button>
        ${analyzerUrl ? `<a class="packet-analyzer-link" href="${analyzerUrl}" target="_blank" rel="noreferrer">${t("packet.openAnalyzer")}</a>` : ""}
        <button class="route-popup-close popup-close-button" type="button">${t("common.close")}</button>
      </div>
    </section>
  `;
}

function packetObserverLabel(route) {
  if (route.observerName) return route.observerName;
  if (route.observerId) return route.observerId.slice(0, 8);
  return t("packet.unknownObserver");
}

function analyzerPacketUrl(hash) {
  const value = String(hash || "").trim().toLowerCase();
  return /^[0-9a-f]{8,64}$/.test(value) ? `https://analyzer.meshcore.cz/#/packets/${value}` : null;
}

function packetDetailHtml(occurrences) {
  const first = occurrences[0];
  const hash = first.packetHash || String(first.id).split(":")[0];
  const analyzerUrl = analyzerPacketUrl(hash);
  const observers = new Set(occurrences.map((route) => route.observerId || route.id));
  const rows = occurrences.map((route, index) => {
    const snr = Number.isFinite(route.snr) ? `SNR ${formatDecimal(route.snr, 1)} dB` : null;
    const hopSnr = Number(route.packetType) === 9
      ? t(route.snrValues?.length ? "packet.hopSnr" : "packet.hopSnrEmpty", {
        values: route.snrValues?.map((value) => value == null ? "—" : formatDecimal(value, 1)).join(" / "),
      })
      : null;
    const anomalies = routeAnomalies(route);
    const anomalyBadge = anomalies.length
      ? `<span class="packet-anomaly" title="${escapeHtml(anomalies.join(" · "))}">⚠ ${anomalies.length}</span>`
      : "";
    const meta = [
      formatTime(route.timestamp),
      formatHops(Math.max(1, route.points.length - 1)),
      snr,
    ].filter(Boolean).map((value) => escapeHtml(value)).join(" · ");
    return `
      <li>
        <button class="packet-occurrence" data-index="${index}" type="button">
          <span class="packet-observer">${escapeHtml(packetObserverLabel(route))}${anomalyBadge}</span>
          <small>${meta}</small>
          ${hopSnr ? `<small class="packet-hop-snr">${escapeHtml(hopSnr)}</small>` : ""}
          <small class="packet-path">${escapeHtml(route.from)} → ${escapeHtml(route.to)}</small>
        </button>
        <button class="packet-occurrence-detail" data-index="${index}" type="button" title="${escapeHtml(t("packet.showRoute"))}" aria-label="${escapeHtml(t("packet.showRoute"))}">↗</button>
      </li>
    `;
  }).join("");
  return `
    <section class="route-popup-card packet-popup-card">
      <header>
        <div><small>${t("packet.title")}</small><h3>${escapeHtml(first.typeLabel)} · ${first.hashBytes}B</h3></div>
        <time>${escapeHtml(formatDateTime(first.timestamp))}</time>
      </header>
      <div class="route-popup-summary">
        <code class="packet-hash" title="${escapeHtml(hash)}">${escapeHtml(hash.slice(0, 20))}${hash.length > 20 ? "…" : ""}</code>
        <small>${tCount("packet.occurrences", occurrences.length)} · ${tCount("units.observers", observers.size)}</small>
      </div>
      <div class="route-popup-actions packet-actions-top">
        <button class="route-show-on-map packet-show-all" type="button">${t("packet.showAll")}</button>
        ${analyzerUrl ? `<a class="packet-analyzer-link" href="${analyzerUrl}" target="_blank" rel="noreferrer">${t("packet.openAnalyzer")}</a>` : ""}
        <button class="packet-popup-close popup-close-button" type="button">${t("common.close")}</button>
      </div>
      <h4>${t("packet.observations")}</h4>
      <ol class="packet-occurrence-list">${rows}</ol>
    </section>
  `;
}

function bindPacketActions(root, occurrences, close) {
  for (const button of root.querySelectorAll(".packet-occurrence")) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const route = occurrences[Number(button.dataset.index)];
      if (!route) return;
      close();
      setTimeout(() => openRouteDetail(route, route.bounds?.isValid() ? route.bounds.getCenter() : null), 0);
    });
  }
  for (const button of root.querySelectorAll(".packet-occurrence-detail")) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const route = occurrences[Number(button.dataset.index)];
      if (!route) return;
      close();
      showPacketOnMap([route]);
    });
  }
  root.querySelector(".packet-show-all")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    close();
    showPacketOnMap(occurrences);
  });
  root.querySelector(".packet-popup-close")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    close();
  });
}

const observerLayerController = createObserverMapLayer({
  L,
  map,
  state,
  layer: observerLayer,
  scheduleMarkers: scheduleWebGLMarkers,
});
const observerGroups = observerLayerController.groups;
const renderObservers = observerLayerController.render;

function observerPosition(observer) {
  return resolveObserverPosition(observer, state.nodeByKey);
}

async function loadObservers(force = false) {
  if (state.observersLoading) return;
  if (!force && state.observersLoadedAt && Date.now() - state.observersLoadedAt < OBSERVER_REFRESH_MS) return;
  state.observersLoading = true;
  try {
    const data = await getJson("/api/observers");
    state.observers = Array.isArray(data.observers) ? data.observers : [];
    state.observerByKey = new Map();
    for (const observer of state.observers) {
      const key = String(observer.id || "").toUpperCase();
      if (key) state.observerByKey.set(key, observer);
    }
    state.observersLoadedAt = Date.now();
    if (state.showObservers) renderObservers();
    statsPanel.renderNetworkSummary();
    if (state.nodeMarkers.length) refreshNodeState();
  } catch (error) {
    console.error("Observery se nepodařilo načíst", error);
  } finally {
    state.observersLoading = false;
  }
}

async function setObserversVisible(on) {
  state.showObservers = Boolean(on);
  elements.observersToggle.checked = state.showObservers;
  scheduleLiveUrlSync();
  if (!state.showObservers) {
    syncObserverLayerVisibility();
    return;
  }
  await loadObservers();
  renderObservers();
  syncObserverLayerVisibility();
}

function buildNodeMarkerFeatures() {
  const features = [];
  for (const entry of state.nodeMarkers) {
    const node = entry.node;
    if (!validCoords(node.lat, node.lon) || !nodePassesFilters(node)) continue;
    const style = nodeMarkerStyle(node, entry.tier, nowMs());
    features.push({
      type: "Feature",
      properties: {
        fillColor: style.fillColor,
        strokeColor: style.color,
        radius: style.radius,
        strokeWidth: style.weight,
      },
      geometry: {
        type: "Point",
        coordinates: [Number(node.lon), Number(node.lat)],
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function buildObserverMarkerFeatures(groups) {
  const features = [];
  if (!observerLayerVisible(state)) return { type: "FeatureCollection", features };
  for (const { observers, position } of groups) {
    if (observers.length !== 1) continue;
    const health = observerHealth(observers[0]);
    features.push({
      type: "Feature",
      properties: {
        fillColor: position.approx ? OBSERVER_APPROX_FILL_COLOR : "#ffffff",
        strokeColor: observerHealthColor(health),
        radius: 5,
        strokeWidth: 2,
      },
      geometry: {
        type: "Point",
        coordinates: [position.lon, position.lat],
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function redrawLeafletHitMarkers() {
  const renderers = new Set();
  for (const entry of state.nodeMarkers) {
    if (entry.marker?._renderer) renderers.add(entry.marker._renderer);
  }
  observerLayer.eachLayer((layer) => {
    if (layer?._renderer) renderers.add(layer._renderer);
  });
  for (const renderer of renderers) renderer._redraw?.();
}

function setWebGLMarkersActive(active) {
  const container = map.getContainer();
  const next = Boolean(active);
  if (container.classList.contains("webgl-markers-active") === next) return;
  container.classList.toggle("webgl-markers-active", next);
  redrawLeafletHitMarkers();
}

function syncWebGLMarkers() {
  if (!mapLibreMarkerPreview) return;
  const gl = basemapManager.getMaplibreMap();
  if (!gl) {
    mapLibreMarkerPreview.update({ enabled: false });
    setWebGLMarkersActive(false);
    return;
  }
  const active = mapLibreMarkerPreview.update({
    enabled: true,
    nodes: buildNodeMarkerFeatures(),
    observers: buildObserverMarkerFeatures(observerGroups()),
  });
  setWebGLMarkersActive(active);
}

function refreshWebGLMarkers() {
  if (!mapLibreMarkerPreview) return;
  const active = mapLibreMarkerPreview.refresh();
  setWebGLMarkersActive(active);
}

function scheduleWebGLMarkers() {
  if (!mapLibreMarkerPreview) return;
  clearTimeout(webglMarkerTimer);
  webglMarkerTimer = setTimeout(() => {
    webglMarkerTimer = null;
    syncWebGLMarkers();
  }, 80);
}

function showPacketFocusBar(hash, count) {
  if (state.neighborFocusKey) clearNeighborFocus();
  elements.packetFocusHash.textContent = `${hash.slice(0, 12)}${hash.length > 12 ? "…" : ""}`;
  elements.packetFocusHash.title = hash;
  elements.packetFocusCount.textContent = `${tCount("packet.focusRoutes", count)} · ${t("packet.focusLiveHidden")}`;
  const analyzerUrl = analyzerPacketUrl(hash);
  elements.packetFocusAnalyzer.hidden = !analyzerUrl;
  if (analyzerUrl) elements.packetFocusAnalyzer.href = analyzerUrl;
  elements.packetFocusBar.hidden = false;
}

function showPacketOnMap(occurrences) {
  const newest = occurrences[0];
  const hash = newest?.packetHash || String(newest?.id || "").split(":")[0];
  clearSelectedLayers();
  setRouteLayerVisible(false);
  state.packetFocus = { hash, count: occurrences.length };
  state.selectedPacketHash = hash;
  state.selectedRouteId = newest?.id || null;
  state.selectedRouteHashBytes = newest?.hashBytes || 0;
  state.selectedRoutePacketType = newest?.packetType ?? null;
  const bounds = L.latLngBounds([]);
  for (const route of [...occurrences].reverse()) {
    const highlighted = route === newest;
    const openPacket = (event) => {
      L.DomEvent.stopPropagation(event);
      openPacketDetail(route);
    };
    for (const segment of routeSegments(route.points)) {
      const line = L.polyline(segment, {
        renderer: routeRenderer,
        color: route.color,
        interactive: true,
        lineCap: "round",
        lineJoin: "round",
        opacity: highlighted ? 0.9 : 0.45,
        weight: highlighted ? 5 : 3,
      }).addTo(selectedRouteLayer);
      line.on("click", openPacket);
    }
    const endpoint = route.points.at(-1);
    if (endpoint) {
      const marker = L.circleMarker([endpoint.lat, endpoint.lon], {
        radius: highlighted ? 5 : 4,
        color: route.color,
        weight: 2,
        fillColor: "#ffffff",
        fillOpacity: 0.95,
      })
        .bindTooltip(`${escapeHtml(packetObserverLabel(route))} · ${escapeHtml(formatTime(route.timestamp))}`, {
          className: "node-tooltip",
          direction: "top",
        })
        .addTo(selectedRouteLayer);
      marker.on("click", openPacket);
    }
    for (const point of route.points) bounds.extend([point.lat, point.lon]);
  }
  if (bounds.isValid()) map.fitBounds(bounds, { maxZoom: 11, padding: [40, 40] });
  map.closePopup();
  showPacketFocusBar(hash, occurrences.length);
  scheduleLiveUrlSync();
}

async function loadPacketOccurrences(hash) {
  const data = await getJson(`/api/packet-routes?hash=${encodeURIComponent(hash)}`);
  return historyRoutesFromPackets(data.packets || []);
}

async function openPacketByHash(hash, { showOnMap = false } = {}) {
  try {
    const routes = await loadPacketOccurrences(hash);
    if (routes.length) {
      if (showOnMap) showPacketOnMap(routes);
      await openPacketDetail(routes[0], routes);
    }
  } catch (error) {
    console.error("Paket se nepodařilo otevřít", error);
  }
}

async function openPacketDetail(route, archiveOccurrences) {
  if (!route) return;
  const hash = route.packetHash || String(route.id || "").split(":")[0];
  state.selectedPacketHash = hash;
  scheduleLiveUrlSync();
  let occurrences = Array.isArray(route.traceRoutes) && route.traceRoutes.length
    ? [...route.traceRoutes]
    : routeStore.packetOccurrences(hash, state, nowMs());
  if (!occurrences.length) occurrences = [route];
  try {
    const archived = archiveOccurrences ?? await loadPacketOccurrences(hash);
    occurrences = mergePacketOccurrences(occurrences, archived, state);
  } catch (error) {
    console.error("Výskyty paketu se nepodařilo načíst", error);
  }
  if (!occurrences.length) occurrences = [route];
  if (FORCE_MOBILE_SHEET || (isMobileSheet() && !previewContextActive())) {
    showMobileSheet(packetDetailHtml(occurrences));
    bindPacketActions(elements.mobileSheetContent, occurrences, () => {
      closeMobileSheet();
      clearSelectedPacket(hash);
    });
    return;
  }
  if (previewContextActive()) {
    const panelContent = openPreviewContext(packetDetailHtml(occurrences));
    if (panelContent) {
      bindPacketActions(panelContent, occurrences, () => {
        closePreviewContext();
        clearSelectedPacket(hash);
      });
      return;
    }
  }
  const content = document.createElement("div");
  content.className = "packet-popup-content";
  content.innerHTML = packetDetailHtml(occurrences);
  const popup = L.popup({
    className: "route-popup packet-popup",
    maxWidth: 460,
    minWidth: 320,
    autoPan: false,
  }).setLatLng(detailPopupAnchor()).setContent(content).openOn(map);
  L.DomEvent.disableClickPropagation(content);
  L.DomEvent.disableScrollPropagation(content);
  bindPacketActions(content, occurrences, () => {
    popup.close();
    clearSelectedPacket(hash);
  });
  popup.on("remove", () => clearSelectedPacket(hash));
}

function closeMobileSheet() {
  if (elements.mobileSheet.open) elements.mobileSheet.close();
  elements.mobileSheetContent.replaceChildren();
}

function showMobileSheet(html) {
  map.closePopup();
  elements.mobileSheetContent.innerHTML = html;
  if (!elements.mobileSheet.open) elements.mobileSheet.showModal();
}

function openNodeEntry(entry) {
  const key = normalizeNodeKey(entry.node.public_key);
  if (!isMobileSheet()) {
    entry.marker.openPopup();
    state.selectedNodeKey = key;
    scheduleLiveUrlSync();
    return;
  }
  showMobileSheet(nodePopup(entry.node, nodeIsActive(entry.node, nowMs(), NODE_ACTIVE_MS)));
  setupNodePopup({ getElement: () => elements.mobileSheetContent }, entry.node);
  state.selectedNodeKey = key;
  scheduleLiveUrlSync();
}

function openRouteSheet(route) {
  showMobileSheet(routeDetailHtml(route));
  elements.mobileSheetContent.querySelector(".route-popup-close")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeMobileSheet();
  });
  elements.mobileSheetContent.querySelector(".route-show-on-map")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeMobileSheet();
    showRouteOnMap(route);
  });
}

function isMobileSheet() {
  return FORCE_MOBILE_SHEET || mobileSheetQuery.matches;
}

function popupPanPadding() {
  const hud = document.querySelector("#hud");
  const rect = hud?.getBoundingClientRect();
  const collapsed = hud?.classList.contains("collapsed");
  const left = rect && rect.width > 0 && !collapsed
    ? Math.min(window.innerWidth * 0.42, rect.right + 16)
    : 24;
  return {
    topLeft: L.point(left, 24),
    bottomRight: L.point(24, 24),
  };
}

function detailPopupAnchor() {
  const size = map.getSize();
  const hud = document.querySelector("#hud");
  const rect = hud?.getBoundingClientRect();
  const collapsed = hud?.classList.contains("collapsed");
  const left = rect && rect.width > 0 && !collapsed
    ? Math.min(rect.right + 12, size.x * 0.5)
    : 12;
  return map.containerPointToLatLng(L.point(left + (size.x - left) / 2, size.y - 24));
}

function openRouteDetail(route, latlng = null) {
  if (!route?.points?.length) return;
  if (FORCE_MOBILE_SHEET || (isMobileSheet() && !previewContextActive())) {
    openRouteSheet(route);
    return;
  }
  if (previewContextActive()) {
    const panelContent = openPreviewContext(routeDetailHtml(route));
    if (panelContent) {
      panelContent.querySelector(".route-show-on-map")?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closePreviewContext();
        showRouteOnMap(route);
      });
      panelContent.querySelector(".route-popup-close")?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closePreviewContext();
      });
      return;
    }
  }
  const content = document.createElement("div");
  content.className = "route-popup-content";
  content.innerHTML = routeDetailHtml(route);
  const anchor = latlng || (route.bounds?.isValid() ? route.bounds.getCenter() : L.latLng(route.points[0].lat, route.points[0].lon));
  const padding = popupPanPadding();
  const popup = L.popup({
    className: "route-popup",
    maxWidth: 420,
    minWidth: 300,
    autoPan: true,
    autoPanPaddingTopLeft: padding.topLeft,
    autoPanPaddingBottomRight: padding.bottomRight,
  }).setLatLng(anchor).setContent(content).openOn(map);
  L.DomEvent.disableClickPropagation(content);
  L.DomEvent.disableScrollPropagation(content);
  content.querySelector(".route-show-on-map")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setTimeout(() => {
      popup.close();
      showRouteOnMap(route);
    }, 0);
  });
  content.querySelector(".route-popup-close")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    popup.close();
  });
}

map.on("click", (event) => {
  if (!state.coverageMode && !state.losMode && !state.archiveLinkMode) {
    if (mapLibreMarkerPreview?.clusterClick(event)) return;
    if (map.hasLayer(routeLayer) && mapLibreRoutePreview?.click(event)) return;
  }
  if (!state.packetFocus) clearSelectedRoute();
  if (state.neighborFocusKey) clearNeighborFocus();
  if (state.archiveNodeFilterKey) clearArchiveNodeFilter();
  if (state.coverageMode) void handleCoverageClick(event.latlng);
  else if (state.losMode) void handleLosClick(event.latlng);
});

map.on("popupclose", (event) => {
  const root = event.popup?.getElement?.();
  if (!root?.querySelector(".node-popup-card")) return;
  if (nodeDetailPathKey() || elements.mobileSheet.open) return;
  if (!state.selectedNodeKey) return;
  state.selectedNodeKey = null;
  scheduleLiveUrlSync();
});

function bindNodeRouteButton(button, node) {
  button?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const route = state.lastRouteByNodeKey.get(node.public_key?.toUpperCase());
    if (route) showRouteOnMap(route);
  });
}

function bindNodeNeighborButton(button) {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const entry = state.nodeMarkerByKey.get(button.dataset.neighborKey);
    if (!entry) return;
    revealNodeMarker(entry);
    map.flyTo(entry.marker.getLatLng(), 11, { duration: 0.7 });
    openNodeEntry(entry);
  });
}

function setupNodePopup(popup, node) {
  const root = popup.getElement();
  if (!root) return;
  const czHealthDots = [...root.querySelectorAll(".node-czhealth-dot, .node-czhealth-opener-dot")];
  if (czHealthDots.length) {
    const markCzHealthSeen = registerFeatureNotice("meshcoreNodeCzHealthSeen", ...czHealthDots);
    root.querySelector(".node-czhealth-link")?.addEventListener("click", markCzHealthSeen);
  }
  const watchButtons = [...root.querySelectorAll(".node-watch-toggle")];
  const watchDots = watchButtons.map((button) => button.querySelector(".node-watch-dot")).filter(Boolean);
  if (watchDots.length) registerFeatureNotice("meshcoreNodeWatchSeen", ...watchDots);
  for (const button of watchButtons) {
    if (button.dataset.watchBound === "1") continue;
    button.dataset.watchBound = "1";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleNodeWatch(node);
    });
  }
  const qrButton = root.querySelector(".node-qr-toggle");
  const profileQrButton = root.querySelector(".node-profile-qr-toggle");
  const routeButton = root.querySelector(".node-route-show");
  const copyButton = root.querySelector(".node-key-copy");
  const linkButton = root.querySelector(".node-link-copy");

  void loadNodeInfo(root, node);
  void loadCommentCount(root, node);
  root.querySelector(".node-user-info-edit")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void openNodeInfoDialog(node);
  });
  root.querySelector(".node-comments-open")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openCommentsDialog(node);
  });
  root.querySelector(".node-detail-open")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openNodeDetail(node);
  });
  bindArchiveFilterButton(root.querySelector(".node-archive-filter"), node);
  for (const button of root.querySelectorAll(".node-detail-tab-button")) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openNodeDetail(node, button.dataset.nodeDetailTab || "overview");
    });
  }

  qrButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    elements.qrTitle.textContent = node.name || t("common.unknownNode");
    elements.qrKey.textContent = node.public_key;
    if (!elements.qrDialog.open) elements.qrDialog.showModal();
    qrButton.disabled = true;
    try {
      await QRCode.toCanvas(elements.qrCanvas, meshCoreContactPayload(node), {
        errorCorrectionLevel: "M",
        margin: 3,
        width: 300,
        color: { dark: "#000000", light: "#ffffff" },
      });
    } catch (error) {
      console.error("QR kontakt se nepodařilo vytvořit", error);
      elements.qrDialog.close();
    } finally {
      qrButton.disabled = false;
    }
  });

  profileQrButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const key = String(node.public_key || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return;
    const profileUrl = new URL(nodeDetailPath(key), location.origin).toString();
    elements.profileQrTitle.textContent = t("node.profileQrTitle");
    elements.profileQrKey.textContent = node.name || key;
    elements.profileQrNote.textContent = t("node.profileQrNote");
    elements.profileQrUrl.href = profileUrl;
    elements.profileQrUrl.textContent = profileUrl;
    elements.profileQrDownload.textContent = t("node.profileQrDownload");
    elements.profileQrDownload.dataset.key = key;
    if (!elements.profileQrDialog.open) elements.profileQrDialog.showModal();
    profileQrButton.disabled = true;
    try {
      await QRCode.toCanvas(elements.profileQrCanvas, profileUrl, {
        errorCorrectionLevel: "H",
        margin: 4,
        width: 420,
        color: { dark: "#000000", light: "#ffffff" },
      });
    } catch (error) {
      console.error("QR profilu se nepodařilo vytvořit", error);
      elements.profileQrDialog.close();
    } finally {
      profileQrButton.disabled = false;
    }
  });

  bindNodeRouteButton(routeButton, node);
  root.querySelectorAll(".node-neighbor").forEach(bindNodeNeighborButton);
  if (root.querySelector(".node-neighbors")) void loadNodeNeighbors(root, node);
  root.querySelector(".node-photo-add")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    photoUpload.open(node);
  });
  root.querySelector(".node-popup-close")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isMobileSheet()) closeMobileSheet();
    else popup.close();
  });

  copyButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const copied = await copyText(node.public_key);
    if (copied) {
      copyButton.textContent = t("common.copied");
      setTimeout(() => { copyButton.textContent = t("common.copy"); }, 1_500);
    } else {
      console.error("Veřejný klíč se nepodařilo zkopírovat");
      copyButton.textContent = t("common.copyFailed");
    }
  });

  linkButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const copied = await copyText(shareUrlForNode(node));
    if (copied) {
      linkButton.textContent = t("node.linkCopied");
      setTimeout(() => { linkButton.textContent = t("node.copyLink"); }, 1_500);
    } else {
      console.error("Odkaz se nepodařilo zkopírovat");
      linkButton.textContent = t("common.copyFailed");
    }
  });

  for (const button of root.querySelectorAll(".node-health-windows button")) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void loadNodeHealthHistory(root, node, Number(button.dataset.healthDays) || 1);
    });
  }
  const healthSection = root.querySelector(".node-health-history");
  healthSection?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest("[data-health-expand], .node-health-chart-plot")) return;
    event.stopPropagation();
    const days = Number(healthSection.querySelector("[data-health-days].active")?.dataset.healthDays) || 1;
    openNodeHealthChart(node, days);
  });
  for (const button of root.querySelectorAll("[data-node-activity-days]")) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void loadNodeActivity(root, node, Number(button.dataset.nodeActivityDays) || 1);
    });
  }
  void loadNodeHistory(root, node);
  void loadNodeHealthHistory(root, node);
  void loadNodePhotos(root, node);
  void loadNodeAnalytics(root, node);
  void loadNodeActivity(root, node);
}

function nodeLastRoute(node) {
  const route = state.lastRouteByNodeKey.get(node.public_key?.toUpperCase());
  if (!route) {
    return `<div class="node-last-route"><span>${t("node.lastRouteTitle")}</span><p>${t("node.noRoute")}</p></div>`;
  }
  const path = route.points
    .map((point, index) => `
      <li class="${index + 1 === route.position ? "current" : ""}">
        <i>${index + 1}</i><span>${escapeHtml(point.name)}</span>
      </li>
    `)
    .join("");

  return `
    <div class="node-last-route">
      <span>${t("node.lastRouteTitle")}</span>
      <div><strong>${escapeHtml(route.typeLabel)} · ${route.hashBytes}B</strong><time>${escapeHtml(formatNodeDate(route.timestamp))}</time></div>
      <ol class="node-route-path">${path}</ol>
      <button class="node-route-show" type="button">${t("node.showRoute")}</button>
    </div>
  `;
}

const neighbors24h = new Map();

async function loadNodeNeighbors(root, node) {
  const key = String(node.public_key || "").toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(key)) return;
  let entry = neighbors24h.get(key);
  if (!entry || (!entry.pending && Date.now() - entry.at > 60_000)) {
    entry = { pending: true, at: Date.now() };
    neighbors24h.set(key, entry);
    if (neighbors24h.size > 100) neighbors24h.delete(neighbors24h.keys().next().value);
    entry.promise = getJson(`/api/node-neighbors?key=${key}`).then((data) => {
      entry.neighbors = new Map(data.neighbors.map((item) => [item.key.toUpperCase(), item]));
    }).catch(() => { entry.failed = true; }).finally(() => { entry.pending = false; });
  }
  await entry.promise;
  const section = root.querySelector(".node-neighbors");
  if (!section?.isConnected || root.querySelector(".node-neighbors") !== section) return;
  section.outerHTML = nodeNeighbors(node);
  root.querySelectorAll(".node-neighbor").forEach(bindNodeNeighborButton);
}

function nodeNeighbors(node) {
  const key = node.public_key?.toUpperCase();
  const entry = key ? neighbors24h.get(key) : null;
  const title = `${t("node.neighborsTitle")} · 24 h`;
  const neighbors = entry?.neighbors;
  if (!neighbors || !neighbors.size) {
    return `<div class="node-neighbors"><span>${title}</span><p>${t(!entry || entry.pending ? "node.healthHistoryLoading" : entry.failed ? "node.healthHistoryUnavailable" : "node.noNeighbors")}</p></div>`;
  }
  const items = [...neighbors.entries()]
    .sort((a, b) => b[1].count - a[1].count || (b[1].lastAt || 0) - (a[1].lastAt || 0))
    .slice(0, 10)
    .map(([neighborKey, info]) => {
      const neighborNode = state.nodeByKey.get(neighborKey);
      const role = neighborNode?.role || null;
      const distanceKm = neighborNode
        && validCoords(node.lat, node.lon)
        && validCoords(neighborNode.lat, neighborNode.lon)
        ? haversineKm(node, neighborNode)
        : null;
      const meta = [
        role ? roleLabel(role) : "",
        distanceKm == null ? "" : `${formatDecimal(distanceKm, 1)} km`,
        info.lastAt ? t("node.neighborLastSeen", { time: formatNodeDate(info.lastAt) }) : "",
      ].filter(Boolean).join(" · ");
      const neighborName = neighborNode?.name || neighborKey.slice(0, 8);
      return `
        <li class="node-neighbor-item">
          <button class="node-neighbor" type="button" data-neighbor-key="${escapeHtml(neighborKey)}">
            <span class="node-neighbor-main">
              <b>${escapeHtml(neighborName)}</b>
              ${meta ? `<em>${escapeHtml(meta)}</em>` : ""}
            </span>
            <small>${info.count}×</small>
          </button>
        </li>
      `;
    })
    .join("");
  const connections = [...neighbors.values()].reduce((sum, info) => sum + info.count, 0);
  return `
    <div class="node-neighbors">
      <span>${title}</span>
      <ul class="node-neighbor-list">${items}</ul>
      <small>${t("node.neighborsTotal", {
        neighbors: tCount("units.neighbors", neighbors.size),
        connections: tCount("units.links", connections),
      })}</small>
      <button class="node-neighbors-map" type="button" data-node-key="${escapeHtml(key)}">${t("node.showNeighborsMap")}</button>
    </div>
  `;
}

function nodePhotos(node) {
  if (!/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
  return `
    <div class="node-photos" data-node-key="${escapeHtml(node.public_key.toLowerCase())}">
      <div class="node-photos-head">
        <span>${t("photos.title")} <b class="node-photos-count">…</b></span>
        <button class="node-photo-add" type="button">${t("photos.add")}</button>
      </div>
      <div class="node-photos-list"><p class="node-photos-empty">${t("photos.loading")}</p></div>
    </div>
  `;
}

function nodeBasicDetails(node) {
  const lastActivity = nodeActivityAt(node);
  const hashSize = (() => {
    const maxBytes = Number(node.multi_byte_max_hash_size) || 0;
    const baseBytes = Number(node.hash_size) || 0;
    return Math.max(maxBytes, baseBytes) || null;
  })();
  const prefix = hashSize && node.public_key
    ? node.public_key.slice(0, hashSize * 2).toUpperCase()
    : null;
  const region = node.region_placement || {};
  const regionNames = Array.isArray(region.regions) ? region.regions.join(", ") : "";
  const regionBasis = region.basis ? t(`node.regionBasis.${region.basis}`) : "";
  const regionText = [regionNames, regionBasis].filter(Boolean).join(" · ") || null;
  return renderNodeDetails(t("node.basicDetails"), [
    [t("node.lastActivity"), formatNodeDate(lastActivity), t("node.lastActivityHelp")],
    [t("node.lastAdvert"), formatNodeDate(node.last_seen || node.last_heard)],
    [t("node.firstSeen"), node.first_seen ? formatNodeDate(node.first_seen) : null, t("node.firstSeenHelp")],
    [t("node.coordinates"), validCoords(node.lat, node.lon) ? `${Number(node.lat).toFixed(6)}, ${Number(node.lon).toFixed(6)}` : t("node.noLocation")],
    [t("node.region"), regionText, t("node.regionHelp")],
    [t("node.prefix"), prefix, t("node.prefixHelp")],
    [t("node.hashMode"), hashSize ? (hashSize >= 2 ? "2B+" : "1B") : null, t("node.hashModeHelp")],
    [t("node.inconsistentHash"), node.hash_size_inconsistent ? t("common.yes") : null, t("node.inconsistentHashHelp")],
  ]);
}

function nodeUserInfo(node) {
  if (!/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
  return `
    <section class="node-user-info" data-node-key="${escapeHtml(node.public_key.toLowerCase())}">
      <div class="node-user-info-head">
        <span>${t("nodeInfo.title")}</span>
        <button class="node-user-info-edit" type="button">${t("nodeInfo.edit")}</button>
      </div>
      <div class="node-user-info-body"><p class="node-user-info-empty">${t("nodeInfo.loading")}</p></div>
    </section>
  `;
}

function renderNodeInfoPreview(root, info) {
  const preview = root.querySelector(".node-compact-info-text");
  if (!preview) return;
  const text = String(info?.text || "").replace(/\s+/g, " ").trim();
  preview.textContent = text
    ? (text.length > 190 ? `${text.slice(0, 190).replace(/\s+\S*$/, "")}…` : text)
    : t("nodeInfo.compactEmpty");
}

function renderNodeInfoSection(root, info) {
  const body = root.querySelector(".node-user-info-body");
  if (!body) return;
  body.replaceChildren();
  if (!info?.text) {
    const empty = document.createElement("p");
    empty.className = "node-user-info-empty";
    empty.textContent = t("nodeInfo.empty");
    body.appendChild(empty);
    return;
  }
  const fullText = String(info.text);
  const lines = fullText.split("\n");
  const hasMore = lines.length > 5;
  const collapseTo = () => `${lines.slice(0, 5).join("\n")}\n…`;
  const text = document.createElement("p");
  text.className = "node-user-info-text";
  text.textContent = hasMore ? collapseTo() : fullText;
  body.appendChild(text);
  let expanded = false;
  const toggleButton = hasMore ? document.createElement("button") : null;
  if (toggleButton) {
    toggleButton.type = "button";
    toggleButton.className = "node-user-info-toggle";
    toggleButton.textContent = t("nodeInfo.showAll");
    toggleButton.addEventListener("click", () => {
      expanded = !expanded;
      text.textContent = expanded ? fullText : collapseTo();
      toggleButton.textContent = expanded ? t("nodeInfo.showLess") : t("nodeInfo.showAll");
    });
    body.appendChild(toggleButton);
  }
  const meta = document.createElement("small");
  meta.className = "node-user-info-meta";
  meta.textContent = [info.author, info.updatedAt ? formatNodeDate(info.updatedAt) : null]
    .filter(Boolean)
    .join(" · ");
  body.appendChild(meta);
  if (info.sourceUrl) {
    const source = document.createElement("a");
    source.className = "node-user-info-source";
    source.href = info.sourceUrl;
    source.target = "_blank";
    source.rel = "noreferrer";
    source.textContent = `${t("nodeInfo.source")}: ${info.sourceTitle || "meshcore.cz"}`;
    body.appendChild(source);
  }
}

async function loadNodeInfo(root, node) {
  const key = String(node.public_key || "").toLowerCase();
  const body = root.querySelector(".node-user-info-body");
  const preview = root.querySelector(".node-compact-info-text");
  if (!/^[0-9a-f]{64}$/.test(key) || (!body && !preview)) return;
  const render = (info) => {
    if (body) renderNodeInfoSection(root, info);
    renderNodeInfoPreview(root, info);
  };
  const cached = state.nodeInfoCache.get(key);
  if (cached && Date.now() - cached.at < 60_000) {
    render(cached.info);
    return;
  }
  try {
    const data = await getJson(`/api/node-info?key=${encodeURIComponent(key)}`);
    const info = data.info || null;
    state.nodeInfoCache.set(key, { at: Date.now(), info });
    if (!root.isConnected) return;
    render(info);
  } catch (error) {
    console.error("Uživatelské info nodu se nepodařilo načíst", error);
    if (!root.isConnected) return;
    if (body) body.textContent = t("nodeInfo.failed");
    if (preview) preview.textContent = t("nodeInfo.failed");
  }
}

function setNodeInfoStatus(text, isError = false) {
  elements.nodeInfoStatus.textContent = text;
  elements.nodeInfoStatus.classList.toggle("error", Boolean(isError));
}

function renderNodeInfoDialog() {
  elements.nodeInfoTitle.textContent = t("nodeInfo.dialogTitle");
  elements.nodeInfoClose.setAttribute("aria-label", t("nodeInfo.cancel"));
  elements.nodeInfoTextLabel.textContent = t("nodeInfo.textLabel");
  elements.nodeInfoText.placeholder = t("nodeInfo.textPlaceholder");
  const currentInfo = state.nodeInfoTarget ? state.nodeInfoCache.get(state.nodeInfoTarget.key)?.info : null;
  const hasCurrent = Boolean(currentInfo?.text);
  const protectedInfo = Boolean(currentInfo?.protected);
  elements.nodeInfoPassword.required = false;
  elements.nodeInfoPasswordLabel.textContent = protectedInfo
    ? t("nodeInfo.passwordLabelEdit")
    : t("nodeInfo.passwordLabelOptional");
  elements.nodeInfoPassword.placeholder = protectedInfo
    ? t("nodeInfo.passwordPlaceholderEdit")
    : t("nodeInfo.passwordPlaceholderOptional");
  elements.nodeInfoPassword.autocomplete = protectedInfo ? "current-password" : "new-password";
  elements.nodeInfoAuthorLabel.textContent = t("nodeInfo.authorLabel");
  elements.nodeInfoAuthor.placeholder = t("nodeInfo.authorPlaceholder");
  elements.nodeInfoNote.textContent = protectedInfo
    ? t("nodeInfo.noteEdit")
    : (hasCurrent ? t("nodeInfo.noteUnprotected") : t("nodeInfo.noteNew"));
  elements.nodeInfoSubmit.textContent = t("nodeInfo.submit");
  elements.nodeInfoCancel.textContent = t("nodeInfo.cancel");
  elements.nodeInfoDelete.textContent = t("nodeInfo.delete");
  elements.nodeInfoDelete.hidden = !hasCurrent;
  const target = state.nodeInfoTarget;
  const hasToken = Boolean(target && nodeInfoTokens.get(target.key));
  elements.nodeInfoRequest.textContent = t("nodeInfo.requestAdmin");
  elements.nodeInfoRequest.hidden = !hasCurrent || hasToken;
  elements.nodeInfoRequestLabel.textContent = t("nodeInfo.requestAdminReasonLabel");
  elements.nodeInfoRequestReason.placeholder = t("nodeInfo.requestAdminReasonPlaceholder");
  if (!hasCurrent) elements.nodeInfoRequestWrap.hidden = true;
  elements.nodeInfoNode.textContent = target
    ? `${target.name || t("common.unknownNode")} · ${target.key.slice(0, 8).toUpperCase()}`
    : "";
}

async function openNodeInfoDialog(node) {
  const key = String(node.public_key || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(key)) return;
  const target = { key, name: node.name || t("common.unknownNode") };
  state.nodeInfoTarget = target;
  const cached = state.nodeInfoCache.get(key);
  elements.nodeInfoForm.reset();
  elements.nodeInfoRequest.disabled = false;
  elements.nodeInfoRequestReason.value = "";
  elements.nodeInfoRequestWrap.hidden = true;
  setNodeInfoStatus("");
  elements.nodeInfoText.value = cached?.info?.text || "";
  elements.nodeInfoAuthor.value = cached?.info?.author || "";
  elements.nodeInfoPassword.value = "";
  renderNodeInfoDialog();
  if (!elements.nodeInfoDialog.open) elements.nodeInfoDialog.showModal();
  if (!cached) {
    try {
      const data = await getJson(`/api/node-info?key=${encodeURIComponent(key)}`);
      if (state.nodeInfoTarget !== target || !elements.nodeInfoDialog.open) return;
      state.nodeInfoCache.set(key, { at: Date.now(), info: data.info || null });
      // Do not replace a draft typed while the uncached read was in flight.
      elements.nodeInfoText.value ||= data.info?.text || "";
      elements.nodeInfoAuthor.value ||= data.info?.author || "";
      renderNodeInfoDialog();
    } catch (error) {
      console.error("Uživatelské info nodu se nepodařilo načíst", error);
    }
  }
}

function clearNeighborFocus() {
  neighborLayer.clearLayers();
  setNeighborLayerVisible(false);
  state.neighborFocusKey = null;
  elements.neighborFocusBar.hidden = true;
}

function showNodeNeighborsOnMap(node) {
  const key = String(node.public_key || "").toUpperCase();
  if (!key || !validCoords(node.lat, node.lon)) return;
  const neighbors = neighbors24h.get(key)?.neighbors;
  if (!neighbors?.size) return;
  const entries = [];
  for (const [neighborKey, info] of neighbors) {
    const neighbor = state.nodeByKey.get(neighborKey);
    if (!neighbor || !validCoords(neighbor.lat, neighbor.lon)) continue;
    entries.push({ info, key: neighborKey, neighbor });
  }
  if (!entries.length) return;
  clearNeighborFocus();
  if (state.packetFocus) exitPacketFocus();
  const maxCount = Math.max(1, ...entries.map(({ info }) => Number(info.count) || 1));
  const bounds = L.latLngBounds(L.latLng(node.lat, node.lon));
  let connections = 0;
  for (const { info, key: neighborKey, neighbor } of entries) {
    const count = Number(info.count) || 0;
    connections += count;
    const line = L.polyline([[node.lat, node.lon], [neighbor.lat, neighbor.lon]], {
      className: "neighbor-link",
      color: "#078e62",
      opacity: 0.6,
      weight: 1.5 + 4 * Math.sqrt(count / maxCount),
    }).addTo(neighborLayer);
    line.bindTooltip(`${escapeHtml(neighbor.name || t("common.unknownShort"))} · ${count}×`, {
      className: "node-tooltip",
      sticky: true,
    });
    line.on("click", (event) => {
      L.DomEvent.stopPropagation(event);
      const entry = state.nodeMarkerByKey.get(neighborKey);
      if (entry) {
        revealNodeMarker(entry);
        openNodeEntry(entry);
      }
    });
    L.marker(
      [node.lat + (neighbor.lat - node.lat) * 0.55, node.lon + (neighbor.lon - node.lon) * 0.55],
      {
        icon: L.divIcon({ className: "neighbor-count", html: `${count}×`, iconSize: [34, 18], iconAnchor: [17, 9] }),
        interactive: false,
        keyboard: false,
      },
    ).addTo(neighborLayer);
    bounds.extend([neighbor.lat, neighbor.lon]);
  }
  setNeighborLayerVisible(true);
  map.fitBounds(bounds, { maxZoom: 11, padding: [40, 40] });
  state.neighborFocusKey = key;
  elements.neighborFocusTitle.textContent = t("node.neighborsTitle");
  elements.neighborFocusName.textContent = node.name || t("common.unknownNode");
  elements.neighborFocusCount.textContent = `${tCount("units.neighbors", entries.length)} · ${tCount("units.links", connections)}`;
  elements.neighborFocusClose.textContent = t("node.hideNeighbors");
  elements.neighborFocusBar.hidden = false;
}

function nodeAnalytics(node) {
  if (!/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
  return `
    <section class="node-analytics" data-node-key="${escapeHtml(node.public_key.toLowerCase())}">
      <div class="node-analytics-head">
        <h4>${t("analytics.title")}</h4>
        <small>${t("analytics.loading")}</small>
      </div>
      <div class="node-analytics-body"></div>
      <div class="node-activity">
        <div class="node-activity-head">
          <span class="filter-title">${t("analytics.activityTitle")}</span>
          <div class="node-activity-windows" role="group" aria-label="${t("analytics.activityTitle")}">
            <button type="button" data-node-activity-days="1" class="active" aria-pressed="true">${t("analytics.window24h")}</button>
            <button type="button" data-node-activity-days="7" aria-pressed="false">${t("analytics.window7d")}</button>
            <button type="button" data-node-activity-days="30" aria-pressed="false">${t("analytics.window30d")}</button>
          </div>
        </div>
        <div class="node-activity-body"></div>
      </div>
    </section>
  `;
}

function archiveFilterButtonHtml(node) {
  const key = String(node.public_key || "").toUpperCase();
  if (!state.routeWindowMs || !key) return "";
  const count = archiveRouteCountForNode(key);
  const active = state.archiveNodeFilterKey === key;
  if (!count && !active && state.archiveRoutes.size) return "";
  return `<button class="node-archive-filter${active ? " active" : ""}" type="button">${active ? t("archive.clearFilter") : t("archive.showNodeRoutes")}</button>`;
}

function nodeWatchButton(node, { className = "" } = {}) {
  const key = normalizeNodeKey(node?.public_key);
  if (!key) return "";
  const watched = state.watchedNodes.has(key);
  const label = t(watched ? "watch.watched" : "watch.watch");
  return `<button class="node-watch-toggle${watched ? " active" : ""}${className ? ` ${className}` : ""}" type="button" data-node-key="${key}" aria-pressed="${String(watched)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"><span class="node-watch-icon" aria-hidden="true">${watched ? "★" : "☆"}</span><span class="node-watch-label">${escapeHtml(label)}</span><span class="node-watch-dot settings-new-dot settings-new-dot-corner" aria-hidden="true" hidden></span></button>`;
}

function syncNodeWatchButtons(keyValue) {
  const key = normalizeNodeKey(keyValue);
  if (!key) return;
  const watched = state.watchedNodes.has(key);
  const label = t(watched ? "watch.watched" : "watch.watch");
  for (const button of document.querySelectorAll(".node-watch-toggle")) {
    if (button.dataset.nodeKey !== key) continue;
    button.classList.toggle("active", watched);
    button.setAttribute("aria-pressed", String(watched));
    button.setAttribute("aria-label", label);
    button.title = label;
    const icon = button.querySelector(".node-watch-icon");
    if (icon) icon.textContent = watched ? "★" : "☆";
    const text = button.querySelector(".node-watch-label");
    if (text) text.textContent = label;
  }
}

function toggleNodeWatch(node) {
  const key = normalizeNodeKey(node?.public_key);
  if (!key) return;
  const next = new Set(state.watchedNodes);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  state.watchedNodes = next;
  settings.set(settingKeys.watchedNodes, serializeWatchedNodes(next));
  markNodeWatchSeen();
  syncNodeWatchButtons(key);
  attentionController?.render();
  nodeListController?.refresh?.();
  if (state.watchedOnly) refreshNodeState();
}

function nodeActionButtons(node, { close = false, showCzHealth = false } = {}) {
  if (!node.public_key) return "";
  const czHealthUrl = showCzHealth ? nodeCzHealthUrl(node) : null;
  return `
    <div class="node-popup-actions">
      <button class="node-link-copy" type="button">${t("node.copyLink")}</button>
      ${archiveFilterButtonHtml(node)}
      ${/^[0-9a-f]{64}$/i.test(node.public_key) ? `<button class="node-qr-toggle" type="button">${t("node.showQr")}</button>` : ""}
      ${/^[0-9a-f]{64}$/i.test(node.public_key) ? `<button class="node-profile-qr-toggle" type="button">${t("node.showProfileQr")}</button>` : ""}
      ${/^[0-9a-f]{64}$/i.test(node.public_key) ? `<a class="node-analyzer-link" href="https://analyzer.meshcore.cz/#/nodes/${encodeURIComponent(node.public_key.toLowerCase())}" target="_blank" rel="noreferrer">${t("node.openAnalyzer")}</a>` : ""}
      ${czHealthUrl ? `<a class="node-analyzer-link node-czhealth-link settings-new-dot-anchor" href="${escapeHtml(czHealthUrl)}" target="_blank" rel="noreferrer">${t("node.openCzHealth")}<span class="node-czhealth-dot settings-new-dot settings-new-dot-corner" aria-hidden="true" hidden></span></a>` : ""}
      ${close ? `<button class="node-popup-close popup-close-button" type="button">${t("common.close")}</button>` : ""}
    </div>
  `;
}

function bindArchiveFilterButton(button, node) {
  button?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    toggleArchiveNodeFilter(node);
  });
}

function refreshOpenNodePopupActions() {
  for (const entry of state.nodeMarkers) {
    if (!entry.marker.isPopupOpen()) continue;
    const root = entry.marker.getPopup().getElement();
    const actions = root?.querySelector(".node-popup-actions");
    if (!actions) continue;
    const current = actions.querySelector(".node-archive-filter");
    const html = archiveFilterButtonHtml(entry.node);
    if (!html) {
      current?.remove();
      continue;
    }
    const holder = document.createElement("div");
    holder.innerHTML = html;
    const next = holder.firstElementChild;
    if (current) current.replaceWith(next);
    else actions.insertBefore(next, actions.children[1] || null);
    bindArchiveFilterButton(next, entry.node);
  }
}

function nodePopupContent(node, active) {
  const lastActivity = nodeActivityAt(node);
  const hashSize = (() => {
    const maxBytes = Number(node.multi_byte_max_hash_size) || 0;
    const baseBytes = Number(node.hash_size) || 0;
    return Math.max(maxBytes, baseBytes) || null;
  })();
  const prefix = hashSize && node.public_key
    ? node.public_key.slice(0, hashSize * 2).toUpperCase()
    : null;
  const region = node.region_placement || {};
  const regionNames = Array.isArray(region.regions) ? region.regions.join(", ") : "";
  const regionBasis = region.basis ? t(`node.regionBasis.${region.basis}`) : "";
  const regionText = [regionNames, regionBasis].filter(Boolean).join(" · ") || null;
  const basicDetails = renderNodeDetails(t("node.basicDetails"), [
    [t("node.lastActivity"), formatNodeDate(lastActivity), t("node.lastActivityHelp")],
    [t("node.lastAdvert"), formatNodeDate(node.last_seen || node.last_heard)],
    [t("node.lastRelay"), formatNodeDate(node.last_relayed)],
    [t("node.firstSeen"), node.first_seen ? formatNodeDate(node.first_seen) : null, t("node.firstSeenHelp")],
    [t("node.coordinates"), validCoords(node.lat, node.lon) ? `${Number(node.lat).toFixed(6)}, ${Number(node.lon).toFixed(6)}` : t("node.noLocation")],
    [t("node.region"), regionText, t("node.regionHelp")],
    [t("node.prefix"), prefix, t("node.prefixHelp")],
    [t("node.hashMode"), hashSize ? (hashSize >= 2 ? "2B+" : "1B") : null, t("node.hashModeHelp")],
    [t("node.inconsistentHash"), node.hash_size_inconsistent ? t("common.yes") : null, t("node.inconsistentHashHelp")],
  ], "", "node-basic-details");
  return `
    <header>
      <div><small>${escapeHtml(roleLabel(node.role))}</small>${nodeNewBadge(node)}<h3>${escapeHtml(node.name || t("common.unknownNode"))}</h3></div>
      <span class="${active ? "active" : "inactive"}">${active ? t("common.active") : t("common.inactive")}</span>
    </header>
    ${nodePhotos(node)}
    ${nodeUserInfo(node)}
    ${nodeComments(node, true)}
    ${basicDetails}
    ${nodeTrafficDetails(node)}
    ${nodeHealthSummary(node)}
    ${nodeHealthConfig(node)}
    ${nodeHealthStats(node)}
    ${nodeHealthHistory(node)}
    ${nodeNetworkDetails(node)}
    ${nodeAnalytics(node)}
    ${nodeLastRoute(node)}
    ${nodeNeighbors(node)}
    ${nodeHistory(node)}
    ${node.public_key ? `<div class="node-public-key"><div><span>${t("node.publicKey")}</span><button class="node-key-copy" type="button">${t("common.copy")}</button></div><code>${escapeHtml(node.public_key)}</code></div>` : ""}
    ${nodeActionButtons(node, { close: true, showCzHealth: true })}
  `;
}

function nodeTrendButton(node) {
  if (!node.health) return "";
  const key = String(node.public_key || "").toUpperCase();
  if (!/^[0-9a-f]{64}$/i.test(key)) return "";
  return `<button type="button" class="node-trend-button" data-health-node-key="${escapeHtml(key)}" title="${t("node.showTrend")}" aria-label="${t("node.showTrend")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg></button>`;
}

function nodeTrafficDetails(node, { compact = false } = {}) {
  const rankNodes = [...state.nodeByKey.values()];
  const health = node.health && typeof node.health === "object" ? node.health : null;
  const battery = health?.batteryMv ?? node.battery_mv;
  const temperature = health?.temperatureC ?? node.temperature_c;
  const batteryStatus = nodeHealthStatusText(node);
  const trend = nodeTrendButton(node);
  const advert24h = node.advert_count_24h;
  const advert24hText = advert24h == null
    ? null
    : (Number(advert24h) > 0
      ? countWithRank(advert24h, rankNodes, node, "advert_count_24h")
      : formatNumber(Number(advert24h) || 0));
  const batterySpec = compact ? null : ([
    health?.batteryType ? batteryTypeName(health.batteryType) : null,
    health?.batteryCells ? `${health.batteryCells}S` : null,
    health?.voltageSource ? voltageSourceName(health.voltageSource) : null,
  ].filter(Boolean).join(" · ") || null);
  return renderNodeDetails(t("node.trafficDetails"), [
    [t("node.advertPackets24h"), advert24hText, t("node.advertHelp")],
    [t("node.battery"), battery == null ? null : `${formatDecimal(battery / 1000, 2)} V${batteryStatus ? ` · ${batteryStatus}` : ""}`, t("node.batteryHelp"), "", trend],
    [t("node.batterySpec"), batterySpec, t("node.batterySpecHelp")],
    [t("node.temperature"), temperature == null ? null : `${formatDecimal(temperature, 1)} °C`, null, "", trend],
    [t("node.czTempSource"), !compact && health?.temperatureSource ? temperatureSourceName(health.temperatureSource) : null],
    [t("node.czFirmware"), health?.firmware || null],
    [t("node.czBoard"), health?.boardName || null],
    [t("node.current"), health?.currentMa != null && Number.isFinite(Number(health.currentMa)) ? `${formatNumber(health.currentMa)} mA` : null],
    [t("node.humidity"), !compact && health?.humidityPct != null && Number.isFinite(Number(health.humidityPct)) ? `${formatNumber(health.humidityPct)} %` : null],
    [t("node.charging"), compact || !health ? null : (health.charging ? t("common.yes") : t("common.no"))],
    [t("node.externalPower"), compact || !health ? null : (health.externalPower ? t("common.yes") : t("common.no"))],
    [t("node.healthObserved"), health?.observedAt ? formatNodeDate(health.observedAt) : null],
    ...(compact ? [] : [
      [t("node.healthSample"), (health?.sampleAt || health?.observedAt) ? formatDateTimeShort(health.sampleAt || health.observedAt) : null],
      [t("node.czUptime"), health?.uptimeS != null ? `${Math.floor(health.uptimeS / 86400)} d ${Math.floor((health.uptimeS % 86400) / 3600)} h` : null],
      [t("node.czBoot"), health?.bootAt ? formatDateTime(health.bootAt) : null],
      [t("node.czReset"), health?.resetReason || null],
      [t("node.czShutdown"), health?.shutdownReason || null],
    ]),
  ], "", "node-traffic-details");
}

function nodeHealthStats(node) {
  const stats = node.health?.stats;
  if (!stats) return "";
  const number = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
  const period = number(stats.period_min);
  const airtime = (value) => {
    const seconds = number(value);
    if (seconds == null) return null;
    const ratio = period > 0 ? ` · ${formatDecimal(seconds / (period * 60) * 100, 1)} %` : "";
    return `${formatNumber(seconds)} s${ratio}`;
  };
  const noise = stats.noise_floor_dbm;
  const noiseText = noise && [noise.min, noise.avg, noise.max].some((value) => number(value) != null)
    ? `${[noise.min, noise.avg, noise.max].map((value) => number(value) == null ? "—" : formatNumber(value)).join(" / ")} dBm` : null;
  return renderNodeDetails(t("node.czStats"), [
    [t("node.czPeriod"), period == null ? null : `${formatDecimal(period / 60, 1)} h`],
    [t("node.czNoise"), noiseText],
    [t("node.czTx"), airtime(stats.tx_airtime_s)],
    [t("node.czRx"), airtime(stats.rx_airtime_s)],
    [t("node.czReceived"), number(stats.packets_received) == null ? null : formatNumber(stats.packets_received)],
    [t("node.czSent"), number(stats.packets_sent) == null ? null : formatNumber(stats.packets_sent)],
    [t("node.czDuplicates"), number(stats.flood_duplicates) == null ? null : formatNumber(stats.flood_duplicates)],
  ]);
}

// Icons: Tabler Icons (MIT), battery-vertical-1/2/4/off + temperature.
const BATTERY_VERTICAL_BODY = "M7 18v-11a2 2 0 0 1 2 -2h.5a.5 .5 0 0 0 .5 -.5a.5 .5 0 0 1 .5 -.5h3a.5 .5 0 0 1 .5 .5a.5 .5 0 0 0 .5 .5h.5a2 2 0 0 1 2 2v11a2 2 0 0 1 -2 2h-6a2 2 0 0 1 -2 -2";
const BATTERY_VERTICAL_BARS = ["M10 17h4", "M10 14h4", "M10 11h4", "M10 8h4"];
const BATTERY_VERTICAL_OFF = '<path d="M3 3l18 18" /><path d="M17 13v-6a2 2 0 0 0 -2 -2h-.5a.5 .5 0 0 1 -.5 -.5a.5 .5 0 0 0 -.5 -.5h-3a.5 .5 0 0 0 -.5 .5a.5 .5 0 0 1 -.5 .5h-.5m-2 2v11a2 2 0 0 0 2 2h6a2 2 0 0 0 2 -2v-1" />';
const THERMOMETER_ICON = '<svg class="node-health-thermometer" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0 -4 0v8.5" /><path d="M10 9l4 0" /></svg>';
const HUMIDITY_ICON = '<svg class="node-health-humidity-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.7c3.2 4.1 6 7.6 6 11.1a6 6 0 0 1 -12 0c0 -3.5 2.8 -7 6 -11.1z" /></svg>';

function batteryStatusIcon(status) {
  const paths = status === "stale"
    ? BATTERY_VERTICAL_OFF
    : status === "unknown"
      ? `<path d="${BATTERY_VERTICAL_BODY}" />`
      : `<path d="${BATTERY_VERTICAL_BODY}" />${BATTERY_VERTICAL_BARS
        .slice(0, status === "full" || status === "ok" ? 4 : status === "warn" ? 2 : 1)
        .map((path) => `<path d="${path}" />`)
        .join("")}`;
  return `<svg class="node-health-battery" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function nodeCompactPublicKey(node) {
  if (!/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
  return `
    <div class="node-compact-key">
      <span>${t("node.publicKey")}</span>
      <code title="${escapeHtml(node.public_key)}">${escapeHtml(node.public_key.slice(0, 10))}…${escapeHtml(node.public_key.slice(-6))}</code>
      <button class="node-key-copy" type="button">${t("common.copy")}</button>
    </div>
  `;
}

function nodeNewBadge(node) {
  return isNewNode(node, nowMs()) ? `<span class="node-new-badge">${t("node.newBadge")}</span>` : "";
}

function nodeHealthBadge(node) {
  const { battery, temperature, humidity } = nodeHealthSnapshot(node);
  if (battery == null && temperature == null && humidity == null) return "";
  const status = nodeHealthStatusCode(node);
  const statusText = nodeHealthStatusText(node);
  const voltageText = battery == null ? null : `${formatDecimal(battery / 1000, 2)} V`;
  const temperatureText = temperature == null ? null : `${formatDecimal(temperature, 1)} °C`;
  const humidityText = humidity == null ? null : `${formatNumber(humidity)} %`;
  const title = [
    voltageText ? `${t("node.battery")}: ${voltageText}` : null,
    statusText,
    temperatureText ? `${t("node.temperature")}: ${temperatureText}` : null,
    humidityText ? `${t("node.humidity")}: ${humidityText}` : null,
    nodeHealthSampleText(node),
  ].filter(Boolean).join(" · ");
  return `<button type="button" class="node-health-badge ${status}" data-health-node-key="${escapeHtml(node.public_key.toUpperCase())}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">
    ${battery == null ? "" : batteryStatusIcon(status)}
    ${voltageText ? `<span class="node-health-voltage">${escapeHtml(voltageText)}</span>` : ""}
    ${temperatureText ? `${THERMOMETER_ICON}<span class="node-health-temperature">${escapeHtml(temperatureText)}</span>` : ""}
    ${humidityText ? `${HUMIDITY_ICON}<span class="node-health-humidity">${escapeHtml(humidityText)}</span>` : ""}
  </button>`;
}

function nodeNetworkDetails(node) {
  const rankNodes = [...state.nodeByKey.values()];
  const usefulnessScore = nodeMetric(node, "usefulness_score");
  const usefulness = usefulnessScore == null
    ? null
    : `${usefulnessGrade(usefulnessScore)} · ${formatScore(usefulnessScore)}${rankSuffix(rankNodes, node, "usefulness_score")}`;
  const scoreWindow = node.long_term_sample_count
    ? t("node.scoreSamples", { count: formatNumber(node.long_term_sample_count) })
    : t("node.scoreCurrent");
  const scoreHelp = `
    <details class="node-score-help">
      <summary aria-label="${t("node.usefulnessHow")}" title="${t("node.usefulnessHow")}">i</summary>
      <div class="node-score-help-panel">
        <strong>${t("node.usefulnessHow")}</strong>
        <p>${t("node.usefulnessFormula")}</p>
        <dl>
          <div><dt>Bridge</dt><dd>${t("node.bridgeMeaning")}</dd></div>
          <div><dt>${t("node.coverage")}</dt><dd>${t("node.coverageMeaning")}</dd></div>
          <div><dt>${t("node.criticality")}</dt><dd>${t("node.criticalityMeaning")}</dd></div>
          <div><dt>${t("node.trafficShare")}</dt><dd>${t("node.trafficShareMeaning")}</dd></div>
        </dl>
        <small>${t("node.usefulnessGradeNote")}</small>
      </div>
    </details>
  `;
  return renderNodeDetails(t("node.networkDetails"), [
    [t("node.usefulness7d"), usefulness, t("node.usefulnessHelp", { window: scoreWindow })],
    [t("node.coverage7d"), scoredWithRank(nodeMetric(node, "coverage_score"), rankNodes, node, "coverage_score"), t("node.coverageHelp")],
    [t("node.trafficShare7d"), scoredWithRank(nodeMetric(node, "traffic_share_score"), rankNodes, node, "traffic_share_score"), t("node.trafficShareHelp")],
    [t("node.bridge7d"), scoredWithRank(nodeMetric(node, "bridge_score"), rankNodes, node, "bridge_score"), t("node.bridgeHelp")],
    [t("node.criticality7d"), scoredWithRank(nodeMetric(node, "redundancy_score"), rankNodes, node, "redundancy_score"), t("node.criticalityHelp")],
    [t("node.defaultScope"), node.default_scope, t("node.defaultScopeHelp")],
    [t("node.configuredScope"), node.configured_scope, t("node.configuredScopeHelp")],
    [t("node.transportedScopes"), Array.isArray(node.transported_scopes) && node.transported_scopes.length
      ? node.transported_scopes.join(", ") : null, t("node.transportedScopesHelp")],
    [t("node.foreign"), node.foreign ? t("common.yes") : null, t("node.foreignHelp")],
  ], scoreHelp, "node-network-details");
}

function compactNodePopupContent(node, active) {
  const hasCzHealth = Boolean(nodeCzHealthUrl(node));
  return `
    <header>
      <div class="node-header-main">
        <small>${escapeHtml(roleLabel(node.role))}</small>${nodeNewBadge(node)}<h3>${escapeHtml(node.name || t("common.unknownNode"))}</h3>
        ${nodeHealthBadge(node)}
      </div>
      ${nodeWatchButton(node, { className: "node-popup-watch" })}
      <span class="${active ? "active" : "inactive"}">${active ? t("common.active") : t("common.inactive")}</span>
    </header>
    ${nodePhotos(node)}
    ${nodeBasicDetails(node)}
    ${nodeTrafficDetails(node, { compact: true })}
    ${nodeNetworkDetails(node)}
    ${nodeUserInfo(node)}
    ${nodeComments(node)}
    ${nodeLastRoute(node)}
    ${nodeNeighbors(node)}
    ${nodeHistory(node)}
    ${nodeCompactPublicKey(node)}
    ${nodeActionButtons(node)}
    <div class="node-compact-actions">
      <button class="node-detail-open${hasCzHealth ? " settings-new-dot-anchor" : ""}" type="button">${t("nodeDetail.open")}${hasCzHealth ? `<span class="node-czhealth-opener-dot settings-new-dot settings-new-dot-corner" aria-hidden="true" hidden></span>` : ""}</button>
    </div>
  `;
}

function nodePopup(node, active) {
  return `<section class="node-popup-card compact">${compactNodePopupContent(node, active)}</section>`;
}

async function loadPhotoNodes(force = false) {
  if (!force && state.photoNodesLoadedAt && Date.now() - state.photoNodesLoadedAt < 60_000) return;
  if (state.photoNodesLoading) return;
  state.photoNodesLoading = true;
  try {
    const data = await getJson("/api/photos/nodes");
    state.photoNodeKeys = new Set();
    state.photoCoverCache = new Map();
    state.photoCountCache = new Map();
    for (const item of data.nodes || []) {
      const key = String(item.nodeKey || "").toUpperCase();
      if (!key) continue;
      state.photoNodeKeys.add(key);
      state.photoCountCache.set(key.toLowerCase(), Math.max(0, Number(item.count) || 0));
      if (item.coverId) state.photoCoverCache.set(key, String(item.coverId));
    }
    state.photoNodesLoadedAt = Date.now();
  } catch (error) {
    console.error("Nody s fotkami se nepodařilo načíst", error);
    state.photosOnly = false;
    elements.photosOnlyToggle.checked = false;
  } finally {
    state.photoNodesLoading = false;
  }
}

function routesSuppressed() {
  return state.hideRoutes || state.photosOnly || state.healthOnly;
}

function applyRouteVisibility() {
  const hidden = routesSuppressed();
  if (hidden) {
    setRouteLayerVisible(false);
    setSelectedRouteLayerVisible(false);
    snrLabelLayer.clearLayers();
    snrLabelSignature = "";
  } else {
    if (!state.packetFocus) setRouteLayerVisible(true);
    setSelectedRouteLayerVisible(true);
    scheduleSnrLabels(150);
  }
  updateRouteAnimation();
}

function applyNodeFilterRouteVisibility() {
  if (routesSuppressed() && state.packetFocus) exitPacketFocus();
  else applyRouteVisibility();
}

async function setPhotosOnly(on) {
  state.photosOnly = Boolean(on);
  if (state.photosOnly) await loadPhotoNodes();
  applyNodeFilterRouteVisibility();
  refreshNodeState();
  scheduleLiveUrlSync();
}

function setRoutesHidden(hidden) {
  state.hideRoutes = Boolean(hidden);
  elements.hideRoutesToggle.checked = state.hideRoutes;
  settings.set(settingKeys.hideRoutes, state.hideRoutes);
  if (state.hideRoutes && state.packetFocus) exitPacketFocus();
  else applyRouteVisibility();
  scheduleLiveUrlSync();
}

async function loadNodePhotos(root, node) {
  const list = root.querySelector(".node-photos-list");
  if (!list) return;
  const key = String(node.public_key || "").toLowerCase();
  const cached = state.photoCache.get(key);
  if (cached && Date.now() - cached.at < 60_000) {
    renderNodePhotos(list, cached.photos, node);
    return;
  }
  try {
    const data = await getPhotoJson(appPath, `/api/photos?key=${encodeURIComponent(key)}`);
    const photos = (Array.isArray(data.photos) ? data.photos : []).map((photo) => ({
      ...photo,
      nodeKey: key,
      nodeName: node.name || t("common.unknownNode"),
    }));
    state.photoCache.set(key, { at: Date.now(), photos });
    if (list.isConnected) renderNodePhotos(list, photos, node);
  } catch (error) {
    console.error("Fotky nodu se nepodařilo načíst", error);
    if (list.isConnected) list.textContent = t("photos.loadFailed");
  }
}

function renderNodePhotos(list, photos, node) {
  const section = list.closest(".node-photos");
  const count = section?.querySelector(".node-photos-count");
  if (count) count.textContent = String(photos.length);
  list.replaceChildren();
  if (!photos.length) {
    const empty = document.createElement("p");
    empty.className = "node-photos-empty";
    empty.textContent = t("photos.empty");
    list.appendChild(empty);
    return;
  }
  photos.forEach((photo, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "node-photo";
    button.dataset.photoId = photo.id;
    button.title = photo.caption || t("photos.openAria");
    button.setAttribute("aria-label", t("photos.openAria"));
    const image = document.createElement("img");
    image.src = appPath(`/api/photos/${encodeURIComponent(photo.id)}`);
    image.alt = t("photos.alt", { name: node.name || t("common.unknownNode") });
    button.appendChild(image);
    const likes = Number(photo.likes) || 0;
    if (likes > 0) {
      const like = document.createElement("span");
      like.className = "node-photo-like";
      like.title = t("photos.like");
      like.textContent = `👍 ${likes}`;
      button.appendChild(like);
    }
    if (photo.caption) {
      const caption = document.createElement("small");
      caption.textContent = photo.caption;
      button.appendChild(caption);
    }
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      photoLightbox.open(photo, node, photos, index);
    });
    list.appendChild(button);
  });
}

const photoGallery = createPhotoGalleryController({
  appPath,
  elements,
  formatDateTimeShort,
  getJson: (path) => getPhotoJson(appPath, path),
  getLocale,
  nowMs,
  nodeLinksEnabled: true,
  onOpenNode: (photo) => revealPhotoNode(photo, null),
  onOpenPhoto: (photo, photos, index) => photoLightbox.open(photo, null, photos, index),
  onShareNode: shareNodeGallery,
  state,
  t,
  tCount,
  votingEnabled: true,
});
photoGallery.bind();

const photoLightbox = createPhotoLightboxController({
  getJson,
  appPath,
  elements,
  formatDateTime,
  onManage: (photo, node) => photoManage.open(photo, node),
  onOpenNode: (photo, node) => revealPhotoNode(photo, node),
  onVote: votePhoto,
  postJson,
  resolveNode: (key) => state.nodeByKey.get(key.toUpperCase()) || null,
  t,
  votingEnabled: true,
});
photoLightbox.bind();

const photoTokenStore = createPhotoTokenStore();
const nodeInfoTokens = createNodeInfoTokenStore();
const photoManage = createPhotoManageController({
  appPath,
  elements,
  getCurrentPhoto: () => photoLightbox.current(),
  onPhotoDeleted: (photo) => {
    photoGallery.removePhoto(photo.id);
    photoLightbox.removePhoto(photo.id);
  },
  onPhotoUpdated: (photo) => {
    photoGallery.updatePhoto(photo);
    photoLightbox.updatePhoto(photo.id, photo);
  },
  postJson,
  refreshNodePhotoList,
  t,
  tokenStore: photoTokenStore,
});
photoManage.bind();
photoManage.renderUploads();

const photoUpload = createPhotoUploadController({
  appPath,
  elements,
  getJson,
  manage: photoManage,
  onPublished: (target) => {
    state.photoCache.delete(target.key);
    const section = document.querySelector(`.node-photos[data-node-key="${target.key}"]`);
    if (section) {
      void loadNodePhotos(section, { name: target.name, public_key: target.key });
    }
    void loadPhotoNodes(true).then(() => {
      if (state.photosOnly) refreshNodeState();
    }).catch(() => {});
  },
  onUploaded: () => photoGallery.refresh(),
  t,
  tCount,
});
photoUpload.bind();

async function votePhoto(photo, value) {
  if (!photo?.id || ![0, 1, -1].includes(Number(value))) return null;
  try {
    const summary = await voteForPhoto(appPath, photo.id, Number(value));
    photoGallery.updatePhoto({ id: photo.id, ...summary });
    const cached = state.photoCache.get(String(photo.nodeKey || "").toLowerCase());
    const cachedPhoto = cached?.photos?.find((entry) => entry.id === photo.id);
    if (cachedPhoto) Object.assign(cachedPhoto, summary);
    refreshNodePhotoList(photo.nodeKey);
    return summary;
  } catch (error) {
    console.error(t("photos.voteFailed"), error);
    return null;
  }
}

function galleryShareUrl(nodeKey = "") {
  const url = new URL(location.href);
  url.pathname = MAP_PATH;
  url.search = "";
  url.searchParams.set("gallery", "1");
  if (nodeKey) url.searchParams.set("galleryNode", nodeKey);
  return url.toString();
}

async function shareNodeGallery(photo) {
  const key = String(photo?.nodeKey || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(key)) return;
  const ok = await copyText(galleryShareUrl(key));
  const message = t(ok ? "photos.galleryNodeLinkCopied" : "common.copyFailed");
  elements.photoGalleryStatus.hidden = false;
  elements.photoGalleryStatus.classList.toggle("error", !ok);
  elements.photoGalleryStatus.textContent = message;
  setTimeout(() => {
    if (elements.photoGalleryStatus.textContent !== message) return;
    elements.photoGalleryStatus.hidden = true;
    elements.photoGalleryStatus.textContent = "";
  }, 3_000);
}

function revealPhotoNode(photo, nodeValue) {
  const key = String(photo?.nodeKey || nodeValue?.public_key || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(key)) return;
  const node = state.nodeByKey.get(key.toUpperCase())
    || nodeValue
    || { name: photo?.nodeName || t("common.unknownNode"), public_key: key };
  photoLightbox.close();
  if (elements.photoGalleryDialog.open) elements.photoGalleryDialog.close();
  if (elements.nodeDetailPage.open) closeNodeDetail();
  revealSearchNode(node);
}

function refreshNodePhotoList(nodeKey) {
  const key = String(nodeKey || "").toLowerCase();
  if (!key) return;
  state.photoCache.delete(key);
  const node = state.nodeByKey.get(key.toUpperCase()) || { public_key: key };
  for (const section of document.querySelectorAll(".node-photos[data-node-key]")) {
    if (section.dataset.nodeKey === key) void loadNodePhotos(section, node);
  }
}


function nowMs() {
  return Date.now() + state.serverSkewMs;
}

function setConnection(connected, label) {
  elements.connectionDot.classList.toggle("online", connected);
  elements.connectionLabel.textContent = label;
}

function setDataFreshness(stale) {
  elements.dataStale.hidden = !stale;
  elements.dataStale.textContent = stale ? t("data.stale") : "";
  elements.dataStale.title = stale ? t("data.staleTitle") : "";
}

function reloadForServerBuild(serverBuild) {
  const target = String(serverBuild || "").trim();
  const current = typeof __BUILD_ID__ === "string" ? __BUILD_ID__.trim() : "";
  if (!target || !current || current === "dev") return;
  if (target === current) {
    try {
      sessionStorage.removeItem(BUILD_RELOAD_KEY);
    } catch {}
    return;
  }
  let attempted = "";
  try {
    attempted = sessionStorage.getItem(BUILD_RELOAD_KEY) || "";
  } catch {}
  if (attempted === target) return;
  try {
    sessionStorage.setItem(BUILD_RELOAD_KEY, target);
  } catch {}
  console.info(`Nová verze ${target}, obnovuji stránku (aktuální ${current}).`);
  window.location.reload();
}

let buildCheckPending = false;
async function checkServerBuild() {
  if (buildCheckPending) return;
  buildCheckPending = true;
  try {
    const data = await getJson("/api/version");
    reloadForServerBuild(data.build);
  } catch (error) {
    console.warn("Kontrola verze serveru selhala", error);
  } finally {
    buildCheckPending = false;
  }
}

function nodeHealthTooltip(node) {
  const { battery, temperature, humidity } = nodeHealthSnapshot(node);
  if (battery == null && temperature == null && humidity == null) return "";
  const status = nodeHealthStatusCode(node);
  const sample = nodeHealthSampleText(node);
  return `<span class="node-tooltip-health ${status}">
    ${battery == null ? "" : batteryStatusIcon(status)}
    ${battery == null ? "" : `<span>${escapeHtml(formatDecimal(battery / 1000, 2))} V</span>`}
    ${temperature == null ? "" : `${THERMOMETER_ICON}<span>${escapeHtml(formatDecimal(temperature, 1))} °C</span>`}
    ${humidity == null ? "" : `${HUMIDITY_ICON}<span>${escapeHtml(formatNumber(humidity))} %</span>`}
    ${sample ? `<span class="node-tooltip-sample">${escapeHtml(sample)}</span>` : ""}
  </span>`;
}

function nodeTooltip(node) {
  const key = String(node.public_key || "").toUpperCase();
  const coverId = state.photoCoverCache.get(key);
  const photo = coverId
    ? `<img class="node-tooltip-photo" src="${appPath(`/api/photos/${encodeURIComponent(coverId)}`)}" alt="" loading="lazy" decoding="async" />`
    : "";
  const prefix = shortNodePrefix(node);
  const identity = [escapeHtml(roleLabel(node.role)), prefix ? `<span class="node-tooltip-prefix">${escapeHtml(prefix)}</span>` : ""]
    .filter(Boolean)
    .join(" · ");
  const archiveHint = state.routeWindowMs
    ? `<small class="node-tooltip-hint">${escapeHtml(t("archive.nodeHint"))}</small>`
    : "";
  return `<span class="node-tooltip-body">${photo}<span><strong>${escapeHtml(node.name || t("common.unknownNode"))}</strong><br>${identity}${nodeNewBadge(node)}${nodeHealthTooltip(node)}${archiveHint}</span></span>`;
}

function refreshOpenNodePopup(entry) {
  const { marker, node } = entry;
  if (!marker.isPopupOpen()) return;
  const root = marker.getPopup().getElement();
  if (!root) return;
  const status = root.querySelector(".node-popup-card header > span");
  if (status) {
    const active = nodeIsActive(node, nowMs(), NODE_ACTIVE_MS);
    status.className = active ? "active" : "inactive";
    status.textContent = active ? t("common.active") : t("common.inactive");
  }
  updateNodeActivityDisplay(root, node);
  const lastRoute = root.querySelector(".node-last-route");
  if (lastRoute) lastRoute.outerHTML = nodeLastRoute(node);
  const neighbors = root.querySelector(".node-neighbors");
  if (neighbors) neighbors.outerHTML = nodeNeighbors(node);
  bindNodeRouteButton(root.querySelector(".node-route-show"), node);
  root.querySelectorAll(".node-neighbor").forEach(bindNodeNeighborButton);
}

function refreshOpenNodeDetailStatus() {
  if (!elements.nodeDetailPage.open || !state.nodeDetailKey) return;
  const node = state.nodeByKey.get(String(state.nodeDetailKey).toUpperCase());
  const status = elements.nodeDetailPage.querySelector(".node-detail-header > div > span");
  if (!node || !status) return;
  const active = nodeIsActive(node, nowMs(), NODE_ACTIVE_MS);
  status.className = active ? "active" : "inactive";
  status.textContent = active ? t("common.active") : t("common.inactive");
  updateNodeActivityDisplay(elements.nodeDetailPage, node);
  const lastRoute = elements.nodeDetailPage.querySelector(".node-last-route");
  if (lastRoute) {
    const next = nodeLastRoute(node);
    if (lastRoute.outerHTML !== next) {
      lastRoute.outerHTML = next;
      bindNodeRouteButton(elements.nodeDetailPage.querySelector(".node-route-show"), node);
    }
  }
}

let popupRefreshTimer = null;

function scheduleOpenNodePopupRefresh(entry) {
  if (!entry.marker.isPopupOpen() || popupRefreshTimer != null) return;
  popupRefreshTimer = setTimeout(() => {
    popupRefreshTimer = null;
    refreshOpenNodePopup(entry);
  }, 400);
}

const NODE_STACK_PX = 10;

function nodeStackEntries(entry) {
  const origin = map.latLngToContainerPoint(entry.marker.getLatLng());
  return state.nodeMarkers
    .filter((candidate) => candidate.shown && nodeLayer.hasLayer(candidate.marker))
    .filter((candidate) => origin.distanceTo(map.latLngToContainerPoint(candidate.marker.getLatLng())) <= NODE_STACK_PX)
    .sort((a, b) => nodeStackRank(a) - nodeStackRank(b)
      || String(a.node.name || "").localeCompare(String(b.node.name || ""), getLocale()));
}

function openNodeStack(entries, latlng) {
  const container = document.createElement("div");
  container.className = "node-stack";
  const heading = document.createElement("div");
  heading.className = "node-stack-title";
  heading.textContent = `${t("node.stackTitle")} · ${entries.length}`;
  const list = document.createElement("div");
  list.className = "node-stack-list";
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.innerHTML = `
      <span>${escapeHtml(entry.node.name || t("common.unknownNode"))}</span>
      <small>${escapeHtml(roleLabel(entry.node.role))} · ${entry.active ? t("common.active") : t("common.inactive")}</small>
    `;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setTimeout(() => {
        map.closePopup();
        openNodeFromMap(entry);
      }, 0);
    });
    list.appendChild(button);
  }
  container.append(heading, list);
  L.DomEvent.disableClickPropagation(container);
  L.DomEvent.disableScrollPropagation(container);
  L.popup({ className: "node-stack-popup", maxWidth: 320, minWidth: 240, autoPan: true })
    .setLatLng(latlng)
    .setContent(container)
    .openOn(map);
}

function nodeObserverLastSeen(node) {
  const key = String(node.public_key || "").toUpperCase();
  const observer = state.observerByKey.get(key);
  const timestamp = Date.parse(observer?.last_seen || "");
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function nodeActivityAt(node) {
  return Math.max(nodeLastActivity(node), nodeObserverLastSeen(node));
}

function updateNodeActivityDisplay(root, node) {
  for (const row of root.querySelectorAll(".node-popup-details dl div")) {
    const label = row.querySelector("dt")?.firstChild?.textContent?.trim();
    if (label !== t("node.lastActivity")) continue;
    const value = row.querySelector("dd");
    if (value) value.textContent = formatNodeDate(nodeActivityAt(node));
    break;
  }
}

function nodeIsActive(node, now = nowMs(), activeMs = NODE_ACTIVE_MS) {
  return now - nodeActivityAt(node) < activeMs;
}

function nodePassesFilters(node) {
  const key = String(node.public_key || "").toUpperCase();
  if (!isNodeRoleAllowed(node, state.allowedRoles)) return false;
  if (state.photosOnly && !state.photoNodeKeys.has(key)) return false;
  if (state.healthOnly) {
    if (!node.health) return false;
    if (!nodeHealthMatchesFilter(node, state.healthStatus)) return false;
  }
  if (state.inactiveOnly && nodeIsActive(node)) return false;
  if (state.watchedOnly && !state.watchedNodes.has(key)) return false;
  return true;
}

let companionTraceController = null;

function renderCompanionTrace(pathKeys, outcome = null) {
  companionTraceLayer.clearLayers();
  const points = [];
  const labels = new Map();
  pathKeys.forEach((key, index) => {
    const node = state.nodeByKey.get(String(key).toUpperCase());
    if (!node || !validCoords(node.lat, node.lon)) return;
    const point = [node.lat, node.lon];
    points.push(point);
    const coordinate = `${node.lat},${node.lon}`;
    if (!labels.has(coordinate)) labels.set(coordinate, { point, positions: [] });
    labels.get(coordinate).positions.push(index + 1);
  });
  if (!points.length) return;
  const color = outcome?.success === true ? "#078e62"
    : outcome?.success === false ? "#c63e32" : "#efa438";
  if (points.length > 1) {
    L.polyline(points, { color, dashArray: "8 7", opacity: 0.95, weight: 5, interactive: false }).addTo(companionTraceLayer);
  }
  if (outcome?.focus && points.length > 1) {
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 12 });
  }
  for (const { point, positions } of labels.values()) {
    L.marker(point, {
      interactive: false,
      icon: L.divIcon({
        className: "companion-trace-order-icon",
        html: `<span style="background:${color}">${positions.join(" · ")}</span>`,
        iconSize: null,
        iconAnchor: [-8, 12],
      }),
    }).addTo(companionTraceLayer);
  }
}

function handleNodeMarkerClick(_event, entry) {
  const { marker, node } = entry;
  if (companionTraceController?.isSelecting()) {
    companionTraceController.addHop(node);
    return;
  }
  if (state.coverageMode) {
    marker.closePopup();
    void handleCoverageClick(marker.getLatLng());
    return;
  }
  if (state.losMode) {
    marker.closePopup();
    void handleLosClick(marker.getLatLng(), node);
    return;
  }
  const stack = nodeStackEntries(entry);
  if (stack.length > 1) openNodeStack(stack, marker.getLatLng());
  else openNodeFromMap(entry);
}

function findNodeEntry(key) {
  const query = String(key || "").toUpperCase();
  if (!query) return null;
  const exact = state.nodeMarkerByKey.get(query);
  if (exact) return exact;
  if (query.length < 6) return null;
  const matches = [...state.nodeMarkerByKey.entries()].filter(([candidate]) => candidate.startsWith(query));
  return matches.length === 1 ? matches[0][1] : null;
}

function applyInitialNode() {
  if (!INITIAL_NODE_KEY || state.initialNodeApplied) return;
  const entry = findNodeEntry(INITIAL_NODE_KEY);
  if (!entry) return;
  state.initialNodeApplied = true;
  const role = entry.node.role || "unknown";
  if (!state.allowedRoles.has(role)) {
    state.allowedRoles.add(role);
    const input = elements.roleToggles.find((candidate) => candidate.id === `role-toggle-${role}`);
    if (input) input.checked = true;
  }
  revealNodeMarker(entry);
  const zoom = INITIAL_PARAMS.has("z") && Number.isFinite(INITIAL_ZOOM)
    ? Math.max(6, Math.min(MAX_MAP_ZOOM, INITIAL_ZOOM))
    : 11;
  map.setView(entry.marker.getLatLng(), zoom);
  openNodeEntry(entry);
}

function currentViewParams({ node = undefined } = {}) {
  const center = map.getCenter();
  const base = basemapManager.getActiveKey();
  const winter = base === "winter" ? basemapManager.getWinterOptions() : {};
  let selectedNode = null;
  if (node !== undefined) {
    selectedNode = typeof node === "string"
      ? node
      : node?.public_key || null;
  } else if (!nodeDetailPathKey()) {
    selectedNode = state.selectedNodeKey;
  }
  return buildViewParams({
    lat: center.lat,
    lon: center.lng,
    zoom: map.getZoom(),
    roles: [...state.allowedRoles],
    sizes: [...state.allowedHashBytes],
    lang: getLocale(),
    base,
    winterRelief: base === "winter" ? winter.relief : null,
    winterContours: base === "winter" ? winter.contours : null,
    preview: PREVIEW_MODE === PREVIEW_MODE_VERSION ? "2" : "0",
    retention: Math.round(state.retentionMs / 1000),
    other: state.showOtherPacketTypes,
    labels: state.showNodeLabels,
    hide: state.hideRoutes,
    animate: state.animationEnabled,
    erase: state.routeEraseEnabled,
    photos: state.photosOnly,
    health: state.healthOnly,
    healthStatus: state.healthStatus,
    healthValues: state.showHealthValues,
    healthValue: state.healthValueMode,
    inactive: state.inactiveOnly,
    observers: state.showObservers,
    watched: state.watchedOnly,
    anim: state.animationMode,
    windowMs: state.routeWindowMs,
    activity: state.activityMode,
    query: elements.nodeSearch?.value || "",
    packet: state.packetFocus?.hash || state.selectedPacketHash || null,
    node: selectedNode,
  });
}

function scheduleLiveUrlSync() {
  if (!liveUrlReady || applyingViewUrl) return;
  try {
    const url = liveViewUrl(location.href, currentViewParams());
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (next !== `${location.pathname}${location.search}${location.hash}`) {
      history.replaceState(history.state, "", next);
    }
  } catch (error) {
    console.error("Aktuální pohled se nepodařilo zapsat do adresy", error);
  }
}

function buildShareUrl(node = null) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  const params = currentViewParams({ node: node || undefined });
  for (const [key, value] of params) url.searchParams.set(key, value);
  if (IS_BETA && INITIAL_PARAMS.get("routeRenderer") === "maplibre") {
    url.searchParams.set("routeRenderer", "maplibre");
  }
  return url.toString();
}

function shareUrlForNode(node) {
  return buildShareUrl(node);
}

function updateHealthLegend() {
  for (const element of document.querySelectorAll(".legend-health")) {
    element.hidden = !state.healthOnly;
  }
}

function applyNodeTiers() {
  const tiers = rankNodeTiers(state.nodeMarkers.map(({ node }) => node), nowMs(), NODE_RANKING_ACTIVE_MS);
  let top = 0;
  let second = 0;
  for (const tier of tiers.values()) {
    if (tier === "top") top += 1;
    else if (tier === "second") second += 1;
  }
  if (elements.legendTop) elements.legendTop.textContent = tCount("legend.top", top);
  if (elements.legendSecond) elements.legendSecond.textContent = tCount("legend.second", second);
  for (const entry of state.nodeMarkers) applyNodeStyle(entry, tiers.get(entry.node));
  applyNodeStackOrder();
}

function refreshNodeState() {
  const now = nowMs();
  for (const entry of state.nodeMarkers) {
    const active = nodeIsActive(entry.node, now, NODE_ACTIVE_MS);
    if (entry.active !== active) {
      entry.active = active;
      scheduleOpenNodePopupRefresh(entry);
    }
  }
  applyNodeTiers();
  updateHealthLegend();
  refreshOpenNodeDetailStatus();
  setObserverLayerVisible(observerLayerVisible(state));
  applyNodeMembership();
  syncHealthBadges();
  activityMapLayer?.refresh();
  statsPanel.renderStats();
  attentionController?.render();
  scheduleNodeLabels();
  scheduleWebGLMarkers();
}

let nodeRefreshTimer = null;

function scheduleNodeRefresh() {
  if (nodeRefreshTimer != null) return;
  nodeRefreshTimer = setTimeout(() => {
    nodeRefreshTimer = null;
    refreshNodeState();
  }, NODE_REFRESH_DEBOUNCE_MS);
}

const LABEL_MIN_ZOOM = 9;
function syncNodes(nodes) {
  const moved = new Set();
  for (const incoming of nodes) {
    const key = incoming.public_key?.toUpperCase();
    if (!key) continue;
    let node = state.nodeByKey.get(key);
    if (node) {
      const hadPosition = validCoords(node.lat, node.lon);
      const previousLat = Number(node.lat);
      const previousLon = Number(node.lon);
      Object.assign(node, mergeNodeSnapshot(node, incoming));
      if (hadPosition && validCoords(node.lat, node.lon)
        && (Math.abs(Number(node.lat) - previousLat) > 1e-7
          || Math.abs(Number(node.lon) - previousLon) > 1e-7)) moved.add(key);
    } else {
      node = { ...incoming, livePositionAt: 0, positionPacketAt: 0 };
      state.nodeByKey.set(key, node);
    }

    const entry = state.nodeMarkerByKey.get(key);
    if (validCoords(node.lat, node.lon)) {
      if (entry) refreshNodePresentation(entry);
      else addNodeMarker(node);
    } else if (entry) {
      removeNodeMarker(entry);
    }
  }
  if (moved.size) scheduleRoutePositionRefresh(moved);
  // Restored route cache may still contain positions from before this load.
  if (state.cachedRoutes.length) scheduleRoutePositionRefresh(state.nodeByKey.keys());
  if (state.showObservers && state.observers.length) renderObservers();
  scheduleNodeRefresh();
}

let nodeRefreshPromise = null;
async function loadNodes() {
  if (nodeRefreshPromise) return nodeRefreshPromise;
  nodeRefreshPromise = (async () => {
    try {
      const { data, response } = await getJsonWithResponse("/api/nodes?limit=2000");
      setDataFreshness(response.headers.get("X-Data-Stale") === "1");
      const nodes = data.nodes || [];
      const firmwareUpdate = recordFirmwareChanges(nodes, state.firmwareBaseline, state.firmwareChanges, nowMs());
      if (firmwareUpdate.baselineChanged) {
        state.firmwareBaseline = firmwareUpdate.baseline;
        settings.set(settingKeys.firmwareBaseline, serializeFirmwareBaseline(firmwareUpdate.baseline));
      }
      if (firmwareUpdate.changesChanged) {
        state.firmwareChanges = firmwareUpdate.changes;
        settings.set(settingKeys.firmwareChanges, serializeFirmwareChanges(firmwareUpdate.changes));
      }
      syncNodes(nodes);
      if (elements.healthOnlyCount) {
        const catalog = new Map(nodes.filter((node) => node.public_key)
          .map((node) => [node.public_key.toUpperCase(), node]));
        const withTelemetry = [...catalog.values()].filter((node) => node.health).length;
        elements.healthOnlyCount.textContent = `${formatNumber(withTelemetry)} / ${formatNumber(catalog.size)}`;
        elements.healthOnlyCount.hidden = false;
      }
      applyInitialNode();
      applyInitialDetail();
      if (!state.routeHistoryLoaded && packetsReady()) void loadRouteHistory();
      return true;
    } catch (error) {
      console.error("Nody se nepodařilo načíst", error);
      return false;
    }
  })();
  try {
    return await nodeRefreshPromise;
  } finally {
    nodeRefreshPromise = null;
  }
}

let statsRefreshActive = false;
let statsRetryTimer = null;
async function loadStats() {
  if (statsRefreshActive) return;
  statsRefreshActive = true;
  try {
    const { data, response } = await getJsonWithResponse("/api/stats");
    elements.packetRate.textContent = formatNumber(Number(data.packetsLastHour || 0));
    const stale = response.headers.get("X-Data-Stale") === "1";
    const partial = data.partial === true;
    elements.packetRate.classList.toggle("metric-stale", stale || partial);
    elements.packetRate.title = partial
      ? t("stats.localValue")
      : stale ? t("stats.staleValue") : "";
    if (statsRetryTimer != null) {
      clearTimeout(statsRetryTimer);
      statsRetryTimer = null;
    }
    if ((partial || stale) && statsRetryTimer == null) {
      statsRetryTimer = setTimeout(() => {
        statsRetryTimer = null;
        void loadStats();
      }, 60_000);
    }
    if (!partial) statsPanel.setNetworkStats(data);
  } catch (error) {
    console.error("Statistiky se nepodařilo načíst", error);
    if (statsRetryTimer == null) {
      statsRetryTimer = setTimeout(() => {
        statsRetryTimer = null;
        void loadStats();
      }, 60_000);
    }
  } finally {
    statsRefreshActive = false;
  }
}

async function loadBaseData() {
  await Promise.all([loadNodes(), loadStats()]);
}

function parseDecoded(packet) {
  try {
    return JSON.parse(packet.decoded_json || "{}");
  } catch {
    return {};
  }
}

function updateAdvertNode(packet, { live = false } = {}) {
  if (Number(packet.payload_type) !== 4) return;
  const decoded = parseDecoded(packet);
  if (!validCoords(decoded.lat, decoded.lon)) return;

  const key = String(decoded.pubKey || decoded.public_key || packet.origin_id || "").toUpperCase();
  if (!key) return;
  const heardAt = packet.latest || packet.first_seen || null;
  const packetAt = Date.parse(heardAt || 0) || 0;
  const now = Date.now();
  let node = state.nodeByKey.get(key);
  if (node) {
    const moved = applyAdvertPosition(node, {
      lat: decoded.lat, lon: decoded.lon, packetAt, live, now,
    });
    if (moved) scheduleRoutePositionRefresh([key]);
    if (moved && live && decoded.name) node.name = decoded.name;
    if (heardAt) {
      if (packetAt >= (Date.parse(node.last_heard || 0) || 0)) node.last_heard = heardAt;
      if (packetAt >= (Date.parse(node.last_seen || 0) || 0)) node.last_seen = heardAt;
    }
  } else {
    node = {
      lat: decoded.lat,
      lon: decoded.lon,
      name: decoded.name || t("common.unknownNode"),
      public_key: key,
      role: "unknown",
      last_heard: heardAt,
      last_seen: heardAt,
      livePositionAt: live ? now : 0,
      positionPacketAt: packetAt || (live ? now : 0),
    };
    state.nodeByKey.set(key, node);
  }

  const entry = state.nodeMarkerByKey.get(key);
  if (entry) {
    refreshNodePresentation(entry);
    scheduleNodeRefresh();
    return;
  }
  addNodeMarker(node);
  scheduleNodeRefresh();
}

const resolvePrefixes = createHopResolver(state, getResponse, perf);

function packetPoints(packet, path, hashBytes = packetPathHashBytes(packet, path)) {
  const maxHopKm = maxRouteHopKm(hashBytes);
  const decoded = parseDecoded(packet);
  const points = [];
  let breakNext = false;
  const pushPoint = (lat, lon, name, publicKey, pathIndex = null, endpoint = null) => {
    points.push({ lat, lon, name, publicKey, pathIndex, endpoint, breakBefore: breakNext && points.length > 0 });
    breakNext = false;
  };

  if (packet.payload_type === 4 && validCoords(decoded.lat, decoded.lon)) {
    pushPoint(decoded.lat, decoded.lon, decoded.name || "Advert", decoded.pubKey || decoded.public_key);
  } else if (packet.origin_id) {
    const originKey = packet.origin_id.toUpperCase();
    if (originKey.length >= 4) {
      const originNode = state.nodeByKey.get(originKey);
      if (originNode && validCoords(originNode.lat, originNode.lon)) {
        pushPoint(originNode.lat, originNode.lon, originNode.name || "Origin", originNode.public_key);
      }
    }
  }

  const observerKey = (packet.observer_id || "").toUpperCase();
  const observerNode = state.nodeByKey.get(observerKey);
  const isDirectRoute = [2, 3].includes(Number(packet.route_type));
  const observerPoint = observerNode && validCoords(observerNode.lat, observerNode.lon)
    ? { lat: observerNode.lat, lon: observerNode.lon }
    : observerAnchor(packet.observer_iata);
  const end = observerPoint;

  let block = null;
  const blocks = [];
  for (let pathIndex = 0; pathIndex < path.length; pathIndex += 1) {
    const prefix = path[pathIndex];
    const resolved = state.prefixCache.get(prefix);
    const candidates = (resolved?.candidates || [])
      .map((candidate) => {
        const key = String(candidate.pubkey || candidate.public_key || "").toUpperCase();
        const node = key ? state.nodeByKey.get(key) : null;
        return node && validCoords(node.lat, node.lon)
          ? { ...candidate, lat: node.lat, lon: node.lon, name: node.name || candidate.name }
          : candidate;
      })
      .filter((candidate) => (
        validCoords(candidate.lat, candidate.lon)
      ));
    if (!candidates.length) {
      block = null;
      continue;
    }
    if (!block) {
      block = { startIndex: pathIndex, candidateSets: [] };
      blocks.push(block);
    }
    block.candidateSets.push(candidates);
  }

  let nextPathIndex = 0;
  for (const { startIndex, candidateSets } of blocks) {
    breakNext ||= startIndex !== nextPathIndex;
    nextPathIndex = startIndex + candidateSets.length;
    const last = points.at(-1);
    const start = last && !breakNext ? { lat: last.lat, lon: last.lon } : null;
    const blockEnd = nextPathIndex === path.length ? end : null;
    let chain = resolveCandidateChain(candidateSets, { maxHopKm, start, end: blockEnd });
    if (!chain && blockEnd) chain = resolveCandidateChain(candidateSets, { maxHopKm, start });
    if (!chain) {
      breakNext = true;
      continue;
    }
    for (const [offset, candidate] of chain.entries()) {
      pushPoint(
        candidate.lat,
        candidate.lon,
        candidate.name || candidate.pubkey || t("common.unknownShort"),
        candidate.pubkey || candidate.public_key,
        startIndex + offset,
      );
    }
  }
  breakNext ||= nextPathIndex !== path.length;

  if (!isDirectRoute && observerKey.length >= 4 && observerNode && validCoords(observerNode.lat, observerNode.lon)) {
    const last = points.at(-1);
    const plausibleDistance = !last
      || haversineKm(last, observerNode) <= maxHopKm;
    const distinct = !last || last.lat !== observerNode.lat || last.lon !== observerNode.lon || breakNext;
    if (plausibleDistance && distinct) {
      pushPoint(observerNode.lat, observerNode.lon, observerNode.name || packet.observer_name || "Observer", observerNode.public_key, null, "observer");
    }
  }

  return points;
}

function routeAnomalies(route) {
  const points = route?.points || [];
  const anomalies = [];
  let longest = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const point = points[index];
    if (point.breakBefore) continue;
    longest = Math.max(longest, haversineKm(previous, point));
  }
  if (longest > 140) anomalies.push(t("anomaly.longHop", { distance: formatDecimal(longest, 0) }));
  const seen = new Set();
  for (const point of points) {
    const key = String(point.publicKey || `${point.name}|${point.lat}|${point.lon}`).toUpperCase();
    if (seen.has(key)) {
      anomalies.push(t("anomaly.loop", { name: point.name || t("common.unknownShort") }));
      break;
    }
    seen.add(key);
  }
  if (points.length - 1 > 20) anomalies.push(t("anomaly.manyHops", { count: points.length - 1 }));
  return anomalies;
}

function routeColor(packetType) {
  return ROUTE_COLORS[packetType] || ROUTE_COLORS.default;
}

function historyRoutePoints(packet, hashBytes = packetPathHashBytes(packet)) {
  const maxHopKm = maxRouteHopKm(hashBytes);
  const resolved = packet.resolved_path || packet._resolvedPath || [];
  const points = [];
  let breakNext = false;
  for (let pathIndex = 0; pathIndex < resolved.length; pathIndex += 1) {
    const hop = resolved[pathIndex];
    const key = String(hop || "").toUpperCase();
    if (!key || key.length < 4) {
      breakNext = true;
      continue;
    }
    const node = state.nodeByKey.get(key);
    if (!node || !validCoords(node.lat, node.lon)) {
      breakNext = true;
      continue;
    }
    const previous = points.at(-1);
    if (previous && !breakNext && haversineKm(previous, node) > maxHopKm) {
      breakNext = true;
      continue;
    }
    points.push({
      lat: node.lat,
      lon: node.lon,
      name: node.name || key.slice(0, 2),
      publicKey: key,
      pathIndex,
      breakBefore: breakNext && points.length > 0,
    });
    breakNext = false;
  }
  return points;
}

function packetSnrValues(packet) {
  if (Number(packet.payload_type) !== 9) return [];
  const decoded = parseDecoded(packet);
  if (!Array.isArray(decoded.snrValues)) return [];
  const values = decoded.snrValues.map((value) => value != null && Number.isFinite(Number(value)) ? Number(value) : null);
  return values.some((value) => value != null) ? values : [];
}

function missingRouteHops(packet, path, points) {
  const present = new Set(points.map((point) => point.pathIndex));
  const archived = packet.resolved_path || packet._resolvedPath || [];
  return path.flatMap((prefix, pathIndex) => {
    if (present.has(pathIndex)) return [];
    const resolved = state.prefixCache.get(prefix);
    const key = String(archived[pathIndex] || "").toUpperCase();
    const archivedKey = key.startsWith(prefix) ? key : "";
    const candidate = archivedKey
      ? resolved?.candidates?.find((entry) => (entry.pubkey || entry.public_key)?.toUpperCase() === archivedKey)
      : resolved?.candidates?.length === 1 ? resolved.candidates[0] : null;
    const known = state.nodeByKey.get(archivedKey) || candidate;
    return [{
      pathIndex,
      prefix,
      name: known?.name,
      reason: known && validCoords(known.lat, known.lon) ? "unresolved" : known || archivedKey ? "hopNoCoordinates" : "hopUnknown",
    }];
  });
}

function routeRecord(packet, path, points, hashBytes, id, versionId, createdAt, timestamp = createdAt) {
  const typeLabel = TYPE_LABELS[packet.payload_type] || `TYPE ${packet.payload_type}`;
  const color = routeColor(packet.payload_type);
  const snr = Number(packet.snr);
  const rssi = Number(packet.rssi);
  const decoded = parseDecoded(packet);
  const traceTag = Number(packet.payload_type) === 9 && decoded.tag != null ? String(decoded.tag) : null;
  return {
    bounds: L.latLngBounds(points.map((point) => [point.lat, point.lon])),
    color,
    createdAt,
    from: points[0].name || t("common.unknownShort"),
    hashBytes,
    id,
    missingHops: missingRouteHops(packet, path, points),
    nodeCount: points.length,
    observerCount: Number(packet.observer_count || 1),
    observerId: String(packet.observer_id || "").toUpperCase(),
    observerName: String(packet.observer_name || "").trim() || null,
    packetHash: String(packet.hash || "").toUpperCase(),
    packetType: packet.payload_type,
    points: points.map(({ lat, lon, name, publicKey, pathIndex, breakBefore, endpoint }) => ({
      lat,
      lon,
      name,
      publicKey,
      pathIndex: Number.isInteger(pathIndex) ? pathIndex : null,
      breakBefore: Boolean(breakBefore),
      ...(endpoint ? { endpoint } : {}),
    })),
    rssi: Number.isFinite(rssi) ? rssi : null,
    scope: String(packet.scope_name || "").trim() || null,
    snr: Number.isFinite(snr) ? snr : null,
    snrValues: packetSnrValues(packet),
    timestamp,
    to: points.at(-1).name || t("common.unknownShort"),
    traceTag,
    typeLabel,
    versionId,
  };
}

function archivedRoutePoints(packet, path, hashBytes, resolved) {
  const stored = resolved ? historyRoutePoints(packet, hashBytes) : [];
  if (routeSegments(stored).length) return stored;
  const inferred = packetPoints(packet, path, hashBytes);
  return routeSegments(inferred).length ? inferred : null;
}

async function historyRoutesFromPackets(packets) {
  const pendingPrefixes = new Set();
  for (const packet of packets) {
    const resolved = Array.isArray(packet.resolved_path) ? packet.resolved_path : [];
    if (resolved.some(Boolean)) continue;
    for (const prefix of parsePath(packet)) pendingPrefixes.add(prefix);
  }
  if (pendingPrefixes.size) await resolvePrefixes([...pendingPrefixes]);

  const routes = [];
  for (const packet of packets) {
    const path = parsePath(packet);
    const hashBytes = packetPathHashBytes(packet, path);
    if (!path.length) continue;
    const resolved = Array.isArray(packet.resolved_path) ? packet.resolved_path : [];
    const points = archivedRoutePoints(packet, path, hashBytes, resolved.some(Boolean));
    if (!points) continue;
    const id = `${packet.hash || packet.id}:${packet.observer_id || "history"}`;
    routes.push(routeRecord(
      packet,
      path,
      points,
      hashBytes,
      id,
      `history:${packet.id || id}`,
      routeTimestamp(packet, 0),
    ));
  }
  return routes;
}

async function loadRouteHistory() {
  if (state.routeHistoryLoaded || state.routeHistoryLoading) return;
  state.routeHistoryLoading = true;
  try {
    const data = await getJson(`/api/packets?limit=${ROUTE_HISTORY_LIMIT}`);
    const packets = (data.packets || []).slice().sort((a, b) => Number(b.id) - Number(a.id));
    for (const route of await historyRoutesFromPackets(packets)) routeStore.addHistory(route);
    state.routeHistoryLoaded = true;
    rebuildNeighborIndex();
    syncRoutePresentation();
  } catch (error) {
    console.error("Historie tras se nepodařilo načíst", error);
  } finally {
    state.routeHistoryLoading = false;
  }
}

function snrColor(snr) {
  if (snr >= SNR_GOOD_DB) return "#2bbf88";
  if (snr >= SNR_FAIR_DB) return "#e3911c";
  return "#d1374d";
}

function scheduleSnrLabels(delay = 250) {
  // Continuous live traffic must not postpone an already scheduled redraw.
  if (snrLabelTimer != null) return;
  snrLabelTimer = setTimeout(() => {
    snrLabelTimer = null;
    rebuildSnrLabels();
  }, delay);
}

function rebuildSnrLabels() {
  if (routesSuppressed() || state.archiveLinkMode || map.getZoom() < LABEL_MIN_ZOOM) {
    snrLabelLayer.clearLayers();
    snrLabelSignature = "";
    return;
  }
  const viewport = map.getBounds().pad(0.05);
  const source = state.routeWindowMs === 0
    ? routeStore.visibleLive(state, nowMs())
    : archiveRoutesSorted();
  const routes = source
    .filter((route) => Number(route.packetType) === 9 && route.snrValues?.length >= 1)
    .filter((route) => routeVisibleIn(viewport, route));
  const signature = routes
    .map((route) => `${route.id}:${route.versionId}`)
    .sort()
    .join("|")
    + `|${state.routeWindowMs}|${map.getZoom()}|${map.getCenter().lat.toFixed(3)},${map.getCenter().lng.toFixed(3)}`;
  if (signature === snrLabelSignature) return;
  snrLabelSignature = signature;
  snrLabelLayer.clearLayers();
  let count = 0;
  for (const route of routes) {
    for (let index = 0; index < route.points.length; index += 1) {
      if (count >= 150) return;
      const point = route.points[index];
      const previous = route.points[index - 1];
      const snr = routeHopSnr(route, point, index);
      if (snr == null) continue;
      const tone = snr >= SNR_GOOD_DB ? "good" : snr >= SNR_FAIR_DB ? "fair" : "bad";
      const onSegment = index > 0 && !point.breakBefore && previous;
      const latlng = onSegment
        ? [previous.lat + (point.lat - previous.lat) * 0.55, previous.lon + (point.lon - previous.lon) * 0.55]
        : [point.lat, point.lon];
      L.marker(
        latlng,
        {
          icon: L.divIcon({
            className: `route-snr-label ${tone}`,
            html: `${formatDecimal(snr, 1)} dB`,
            iconAnchor: onSegment ? [32, 11] : [32, 32],
            iconSize: [64, 22],
          }),
          interactive: false,
          keyboard: false,
          pane: "snrLabelPane",
        },
      ).addTo(snrLabelLayer);
      count += 1;
    }
  }
}

const renderRoute = createRouteRenderer({
  L, state, routeLayer, routeRenderer, routeSvgRenderer, liveRouteErasureEnabled,
  updateRouteErasure, snrColor, openRouteDetail, formatHops, t,
});

let routeCacheSavedAt = 0;

function saveRouteCache(routes) {
  if (state.routeWindowMs !== 0 || !routes?.length) return;
  const now = Date.now();
  if (now - routeCacheSavedAt < ROUTE_CACHE_SAVE_MS) return;
  routeCacheSavedAt = now;
  const payload = {
    savedAt: now,
    v: ROUTE_CACHE_VERSION,
    routes: routes.slice(0, ROUTE_CACHE_MAX).map((route) => ({
      color: route.color,
      createdAt: route.createdAt,
      from: route.from,
      hashBytes: route.hashBytes,
      id: route.id,
      missingHops: route.missingHops,
      nodeCount: route.nodeCount,
      observerCount: route.observerCount,
      observerId: route.observerId,
      observerName: route.observerName,
      packetHash: route.packetHash,
      packetType: route.packetType,
      points: route.points,
      rssi: route.rssi,
      scope: route.scope,
      snr: route.snr,
      snrValues: route.snrValues,
      timestamp: route.timestamp,
      to: route.to,
      traceObserverCount: route.traceObserverCount,
      traceObservations: route.traceObservations,
      traceTag: route.traceTag,
      typeLabel: route.typeLabel,
      versionId: route.versionId,
    })),
  };
  try {
    localStorage.setItem(ROUTE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    try {
      localStorage.removeItem(ROUTE_CACHE_KEY);
    } catch {}
  }
}

function clearCachedRoutes() {
  if (!state.cachedRendered.length && !state.cachedRoutes.length) return;
  for (const rendered of state.cachedRendered) routeLayer.removeLayer(rendered.group);
  state.cachedRendered = [];
  state.cachedRoutes = [];
  elements.routeCacheBadge.hidden = true;
  updateRouteCount();
  updateMapStatus();
}

function restoreRouteCache() {
  if (state.routeWindowMs !== 0) return;
  let cache;
  try {
    cache = JSON.parse(localStorage.getItem(ROUTE_CACHE_KEY) || "null");
  } catch {
    return;
  }
  if (!cache || cache.v !== ROUTE_CACHE_VERSION || !Array.isArray(cache.routes) || !cache.routes.length) return;
  const savedAt = Number(cache.savedAt) || 0;
  const age = Date.now() - savedAt;
  if (!(age >= 0 && age <= ROUTE_CACHE_TTL_MS)) {
    try {
      localStorage.removeItem(ROUTE_CACHE_KEY);
    } catch {}
    return;
  }
  const routes = [];
  const rendered = [];
  for (const stored of cache.routes.slice(0, ROUTE_CACHE_MAX)) {
    if (!stored || !Array.isArray(stored.points) || stored.points.length < 2) continue;
    if (stored.points.some((point) => !validCoords(point.lat, point.lon))) continue;
    const route = {
      ...stored,
      bounds: L.latLngBounds(stored.points.map((point) => [point.lat, point.lon])),
    };
    const view = renderRoute(route, { archive: true });
    if (!view) continue;
    routes.push(route);
    rendered.push(view);
  }
  if (!routes.length) return;
  state.cachedRoutes = routes;
  state.cachedRendered = rendered;
  elements.routeCacheBadge.textContent = t("cache.routes", { age: formatNodeDate(savedAt) });
  elements.routeCacheBadge.hidden = false;
  updateRouteCount();
  updateMapStatus();
}

const feedState = {
  autoPaused: false,
  focused: false,
  hovered: false,
  lastRenderAt: 0,
  lastRenderedVersions: new Set(),
  lastSignature: "",
  latestEmptyText: t("feed.empty"),
  latestRoutes: [],
  manualPaused: false,
  mode: "live",
  historyLoadedAt: 0,
  historyLoading: false,
  historyRoutes: [],
  channelMessages: [],
  channelFilter: "",
  channelsFailedAt: 0,
  channelsLoadedAt: 0,
  channelsLoading: false,
  pendingVersions: new Set(),
  renderTimer: null,
  resumeTimer: null,
};

function setFeedBadge() {
  if (feedState.mode !== "live") {
    elements.activityNew.hidden = true;
    return;
  }
  const count = feedState.pendingVersions.size;
  elements.activityNew.hidden = count === 0;
  elements.activityNew.textContent = count === 0 ? "" : (count > 99 ? "99+" : tCount("activity.newItems", count));
}

function setFeedPauseButton() {
  const paused = feedState.manualPaused;
  elements.activityPause.textContent = paused ? t("activity.resume") : t("activity.pause");
  elements.activityPause.title = paused ? t("activity.resume") : t("activity.pause");
  elements.activityPause.setAttribute("aria-pressed", String(paused));
  elements.activityPause.classList.toggle("active", paused);
}

function updateFeedPending() {
  for (const route of feedState.latestRoutes) {
    const version = route.versionId || route.id;
    if (version && !feedState.lastRenderedVersions.has(version)) feedState.pendingVersions.add(version);
  }
  setFeedBadge();
}

function groupFeedRoutes(routes, limit = MAX_FEED_ITEMS) {
  const groups = new Map();
  for (const route of routes) {
    const key = route.packetHash || `${route.typeLabel}|${route.from}|${route.to}`;
    const existing = groups.get(key);
    if (existing) {
      existing.ids.add(route.id);
      existing.count = existing.ids.size;
      if (route.timestamp > existing.route.timestamp) existing.route = route;
    } else {
      groups.set(key, { ids: new Set([route.id]), route, count: 1 });
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.route.timestamp - a.route.timestamp)
    .slice(0, limit);
}

function renderFeedNow(groups, emptyText, { history = false } = {}) {
  if (!groups.length) {
    const empty = document.createElement("li");
    empty.className = "feed-empty";
    empty.textContent = emptyText;
    elements.feed.replaceChildren(empty);
    return;
  }
  elements.feed.replaceChildren(...groups.map(({ route, count }) => {
    const item = document.createElement("li");
    const observations = Math.max(count, Number(route.traceObservations) || 1);
    const observers = Math.max(count, Number(route.traceObserverCount) || 1);
    item.dataset.hashBytes = String(route.hashBytes);
    item.dataset.packetHash = route.packetHash || "";
    item.dataset.packetType = String(route.packetType);
    item.style.setProperty("--route-color", route.color);
    const when = history ? formatDateTimeShort(route.timestamp) : formatTime(route.timestamp);
    item.innerHTML = `
      <div>
        <b>${escapeHtml(route.typeLabel)}</b>
        ${observations > 1 ? `<span class="feed-count">×${observations}</span>` : ""}
        <time>${escapeHtml(when)}</time>
      </div>
      <p>${escapeHtml(route.from)} <span>→</span> ${escapeHtml(route.to)}</p>
      <small>${route.scope?.trim() ? `${escapeHtml(route.scope.trim())} · ` : ""}${formatHops(Math.max(1, route.points.length - 1))} · ${route.hashBytes}B · ${formatObservers(observers)}${observations > 1 ? ` · ${tCount("units.observations", observations)}` : ""}</small>
    `;
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.title = t("route.clickHint");
    const openDetail = (event) => {
      event?.preventDefault();
      event?.stopPropagation();
      openPacketDetail(route);
    };
    item.addEventListener("click", openDetail);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") openDetail(event);
    });
    return item;
  }));
}

function flushFeed(force = false) {
  if (feedState.mode !== "live") return;
  if (feedState.renderTimer != null) {
    clearTimeout(feedState.renderTimer);
    feedState.renderTimer = null;
  }
  if (!force && (feedState.manualPaused || feedState.autoPaused)) {
    updateFeedPending();
    return;
  }
  if (elements.activityPanel.hidden) return;
  const groups = groupFeedRoutes(feedState.latestRoutes);
  const signature = `${feedState.latestEmptyText}|${groups.map(({ route, count }) => `${route.versionId || route.id}:${count}:${route.traceObservations || 1}`).join("|")}`;
  feedState.lastRenderAt = Date.now();
  feedState.lastRenderedVersions = new Set(feedState.latestRoutes.map((route) => route.versionId || route.id));
  feedState.pendingVersions.clear();
  setFeedBadge();
  if (signature === feedState.lastSignature) return;
  feedState.lastSignature = signature;
  renderFeedNow(groups, feedState.latestEmptyText, { history: state.routeWindowMs !== 0 });
}

function updateFeed(routes, emptyText = t("feed.empty"), { immediate = false } = {}) {
  if (feedState.mode !== "live") return;
  feedState.latestRoutes = routes;
  feedState.latestEmptyText = emptyText;
  if (elements.activityPanel.hidden) return;
  if (feedState.manualPaused || feedState.autoPaused) {
    updateFeedPending();
    return;
  }
  if (immediate) {
    flushFeed(true);
    return;
  }
  const elapsed = Date.now() - feedState.lastRenderAt;
  if (elapsed >= FEED_RENDER_INTERVAL_MS) {
    flushFeed();
    return;
  }
  if (feedState.renderTimer != null) return;
  feedState.renderTimer = setTimeout(() => {
    feedState.renderTimer = null;
    flushFeed();
  }, FEED_RENDER_INTERVAL_MS - elapsed);
}

function filteredHistoryRoutes() {
  const query = elements.historySearch.value.trim().toLowerCase();
  const type = elements.historyType.value;
  const cutoff = Date.now() - Number(elements.historyWindow.value);
  return feedState.historyRoutes.filter((route) => {
    if (route.timestamp < cutoff) return false;
    if (elements.historyAnomalies.checked && !routeAnomalies(route).length) return false;
    if (type === "other") {
      if ([2, 4, 5, 9].includes(Number(route.packetType))) return false;
    } else if (type && Number(route.packetType) !== Number(type)) {
      return false;
    }
    if (!query) return true;
    const text = [
      route.packetHash,
      route.from,
      route.to,
      route.observerName,
      route.observerId,
      route.scope,
    ].filter(Boolean).join(" ").toLowerCase();
    return text.includes(query);
  });
}

function renderHistoryFeed() {
  const routes = filteredHistoryRoutes()
    .filter((route) => isRouteVisible(route.packetType, route.hashBytes, state));
  const groups = groupFeedRoutes(routes, HISTORY_FEED_ITEMS);
  elements.activityTitleText.textContent = `${t("activity.historyTitle")} (${formatNumber(groups.length)})`;
  renderFeedNow(groups, t("activity.historyEmpty"), { history: true });
}

async function loadHistoryFeed(force = false) {
  if (feedState.historyLoading) return;
  if (!force && feedState.historyLoadedAt && Date.now() - feedState.historyLoadedAt < 60_000) {
    renderHistoryFeed();
    return;
  }
  feedState.historyLoading = true;
  renderFeedNow([], t("activity.historyLoading"), { history: true });
  try {
    const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const data = await getJson(`/api/history?since=${since}&limit=${HISTORY_SOURCE_LIMIT}`);
    feedState.historyRoutes = await historyRoutesFromPackets(data.packets || []);
    feedState.historyLoadedAt = Date.now();
    if (feedState.mode === "history") renderHistoryFeed();
  } catch (error) {
    console.error("Historii paketů se nepodařilo načíst", error);
    if (feedState.mode === "history") renderFeedNow([], t("activity.historyFailed"), { history: true });
  } finally {
    feedState.historyLoading = false;
  }
}

function renderChannelFeed() {
  const allMessages = feedState.channelMessages;
  const counts = new Map();
  for (const message of allMessages) counts.set(message.channel, (counts.get(message.channel) || 0) + 1);
  if (feedState.channelFilter && !counts.has(feedState.channelFilter)) feedState.channelFilter = "";
  const messages = feedState.channelFilter
    ? allMessages.filter((message) => message.channel === feedState.channelFilter)
    : allMessages;

  elements.channelTabs.replaceChildren(...[
    { channel: "", label: t("activity.channelsAll"), count: allMessages.length },
    ...[...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([channel, count]) => ({ channel, label: channel, count })),
  ].map(({ channel, label, count }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${label} (${count})`;
    button.classList.toggle("active", feedState.channelFilter === channel);
    button.addEventListener("click", () => {
      feedState.channelFilter = channel;
      renderChannelFeed();
    });
    return button;
  }));

  elements.activityTitleText.textContent = `${t("activity.channelsTitle")} (${formatNumber(messages.length)})`;
  if (!messages.length) {
    renderFeedNow([], t("activity.channelsEmpty"), { history: true });
    return;
  }
  elements.feed.replaceChildren(...messages.slice(0, 200).map((message) => {
    const item = document.createElement("li");
    item.className = "channel-feed-item";
    item.dataset.packetHash = message.hash;
    item.innerHTML = `
      <div>
        <b>${escapeHtml(message.channel)}</b>
        <time>${escapeHtml(formatDateTimeShort(message.timestamp))}</time>
      </div>
      <p class="channel-text">${escapeHtml(message.sender && !message.text.startsWith(`${message.sender}:`) ? `${message.sender}: ${message.text}` : message.text)}</p>
      <small>${escapeHtml(packetObserverLabel(message))}${Number.isFinite(message.snr) ? ` · SNR ${formatDecimal(message.snr, 1)} dB` : ""}${message.observerCount > 1 ? ` · ${tCount("units.observers", message.observerCount)}` : ""}</small>
    `;
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    const open = (event) => {
      event?.preventDefault();
      event?.stopPropagation();
      void openPacketByHash(message.hash);
    };
    item.addEventListener("click", open);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") open(event);
    });
    return item;
  }));
}

async function fetchChannelMessages(force = false) {
  if (!force && feedState.channelsLoadedAt && Date.now() - feedState.channelsLoadedAt < 60_000) {
    return feedState.channelMessages;
  }
  if (feedState.channelsLoading) return null;
  feedState.channelsLoading = true;
  try {
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const data = await getJson(`/api/history?since=${since}&limit=4000`);
    const byHash = new Map();
    for (const packet of data.packets || []) {
      if (Number(packet.payload_type) !== 5) continue;
      const decoded = parseDecoded(packet);
      const channel = String(decoded.channel || "");
      const text = String(decoded.text || "").trim();
      if (decoded.decryptionStatus !== "decrypted" || !channel.startsWith("#") || !text) continue;
      const timestamp = routeTimestamp(packet, 0);
      const existing = byHash.get(packet.hash);
      const observerCount = (existing?.observerCount || 0) + 1;
      if (!existing || timestamp > existing.timestamp) {
        byHash.set(packet.hash, {
          channel,
          hash: packet.hash,
          observerCount,
          observerName: packet.observer_name,
          observerId: packet.observer_id,
          sender: String(decoded.sender || "").trim(),
          snr: Number(packet.snr),
          text,
          timestamp,
        });
      } else {
        existing.observerCount = observerCount;
      }
    }
    feedState.channelMessages = [...byHash.values()].sort((a, b) => b.timestamp - a.timestamp);
    feedState.channelsLoadedAt = Date.now();
    return feedState.channelMessages;
  } catch (error) {
    console.error("Kanály se nepodařilo načíst", error);
    feedState.channelsFailedAt = Date.now();
    return null;
  } finally {
    feedState.channelsLoading = false;
  }
}

async function loadChannels(force = false) {
  if (feedState.channelsLoading) return;
  renderFeedNow([], t("activity.channelsLoading"), { history: true });
  const messages = await fetchChannelMessages(force);
  if (feedState.mode !== "channels") return;
  if (messages) renderChannelFeed();
  else renderFeedNow([], t("activity.channelsFailed"), { history: true });
}

function syncFeedModeUi() {
  const history = feedState.mode === "history";
  const channels = feedState.mode === "channels";
  document.querySelector("#preview-activity-map").setAttribute("aria-pressed", String(!history && !channels));
  elements.activityHistory.classList.toggle("active", history);
  elements.activityHistory.setAttribute("aria-pressed", String(history));
  elements.activityChannels.classList.toggle("active", channels);
  elements.activityChannels.setAttribute("aria-pressed", String(channels));
  elements.activityHistory.textContent = t("activity.history");
  elements.activityChannels.textContent = t("activity.channels");
  elements.activityTitleText.textContent = t(history
    ? "activity.historyTitle"
    : channels ? "activity.channelsTitle"
    : previewContextActive() ? (state.routeWindowMs ? "preview.activityArchive" : "preview.activityLive") : "activity.liveTitle");
  elements.activityPause.hidden = history || channels;
  elements.historyFilters.hidden = !history;
  elements.channelTabs.hidden = !channels;
}

function setFeedMode(mode) {
  feedState.mode = mode;
  syncFeedModeUi();
  if (mode === "history") {
    setFeedBadge();
    void loadHistoryFeed();
  } else if (mode === "channels") {
    setFeedBadge();
    void loadChannels();
  } else {
    feedState.lastSignature = "";
    if (state.routeWindowMs !== 0) renderArchive();
    else syncRoutePresentation();
    flushFeed(true);
  }
}

function pauseFeedForInteraction() {
  clearTimeout(feedState.resumeTimer);
  feedState.resumeTimer = null;
  feedState.autoPaused = true;
  updateFeedPending();
}

function resumeFeedAfterInteraction(delay = FEED_AUTO_RESUME_MS) {
  clearTimeout(feedState.resumeTimer);
  feedState.resumeTimer = setTimeout(() => {
    feedState.resumeTimer = null;
    if (feedState.manualPaused || feedState.hovered || feedState.focused) return;
    feedState.autoPaused = false;
    flushFeed(true);
  }, delay);
}

elements.packetFocusClose.addEventListener("click", exitPacketFocus);
elements.neighborFocusClose.addEventListener("click", clearNeighborFocus);
elements.archiveFocusClose.addEventListener("click", () => clearArchiveNodeFilter());
elements.archiveFocusRoutes.addEventListener("click", () => setArchiveLinkMode(false));
elements.archiveFocusLinks.addEventListener("click", () => setArchiveLinkMode(true));
document.querySelector("#preview-activity-map").addEventListener("click", () => {
  if (feedState.mode !== "live") setFeedMode("live");
});
function selectFeedMode(mode) {
  if (feedState.mode !== mode) setFeedMode(mode);
  else if (!previewContextActive()) setFeedMode("live");
}
elements.activityHistory.addEventListener("click", () => selectFeedMode("history"));
elements.activityChannels.addEventListener("click", () => selectFeedMode("channels"));
for (const input of [elements.historySearch, elements.historyType, elements.historyWindow, elements.historyAnomalies]) {
  input.addEventListener("input", () => {
    if (feedState.mode === "history") renderHistoryFeed();
  });
}
elements.activityPause.addEventListener("click", () => {
  feedState.manualPaused = !feedState.manualPaused;
  clearTimeout(feedState.resumeTimer);
  feedState.resumeTimer = null;
  setFeedPauseButton();
  if (feedState.manualPaused) {
    updateFeedPending();
    return;
  }
  feedState.autoPaused = false;
  flushFeed(true);
});

elements.activityNew.addEventListener("click", () => {
  feedState.autoPaused = false;
  flushFeed(true);
});

elements.activityPanel.addEventListener("pointerenter", () => {
  // The mobile sheet opens under the tool that launched it. The resulting hover is not an interaction with the feed.
  if (previewContextActive() && mobileSheetQuery.matches) return;
  feedState.hovered = true;
  pauseFeedForInteraction();
});

elements.activityPanel.addEventListener("pointerleave", () => {
  if (!feedState.hovered) return;
  feedState.hovered = false;
  resumeFeedAfterInteraction();
});

elements.activityPanel.addEventListener("focusin", () => {
  feedState.focused = true;
  pauseFeedForInteraction();
});

elements.activityPanel.addEventListener("focusout", (event) => {
  if (elements.activityPanel.contains(event.relatedTarget)) return;
  feedState.focused = false;
  resumeFeedAfterInteraction();
});

elements.feed.addEventListener("scroll", () => {
  if (feedState.manualPaused) return;
  pauseFeedForInteraction();
  resumeFeedAfterInteraction(FEED_SCROLL_RESUME_MS);
}, { passive: true });

setFeedPauseButton();

function updateMapStatus() {
  const key = mapStatusKey(state);
  const message = key ? t(key) : "";
  if (elements.mapStatus.textContent !== message) elements.mapStatus.textContent = message;
  elements.mapStatus.hidden = !key;
}

function updatePacketAge() {
  const age = elements.lastPacketAge;
  if (!state.lastPacketAt) return;
  const seconds = Math.max(0, Math.floor((Date.now() - state.lastPacketAt) / 1000));
  const [value, unit] = seconds < 60 ? [seconds, "s"]
    : seconds < 3600 ? [Math.floor(seconds / 60), "min"]
      : seconds < 86_400 ? [Math.floor(seconds / 3600), "h"] : [Math.floor(seconds / 86_400), t("map.ageDays")];
  const text = t("map.lastPacket", { age: `${formatNumber(value)} ${unit}` });
  if (age.textContent !== text) age.textContent = text;
  age.dateTime = new Date(state.lastPacketAt).toISOString();
  age.hidden = false;
}

function routeVisibleIn(viewport, route) {
  return !route.bounds || !route.bounds.isValid() || route.bounds.intersects(viewport);
}

let viewportRenderTimer = null;

function scheduleViewportRender() {
  clearTimeout(viewportRenderTimer);
  viewportRenderTimer = setTimeout(() => {
    applyNodeMembership();
    if (state.routeWindowMs !== 0) renderArchiveViewport();
    else syncRoutePresentation();
    updatePerfGauges();
  }, 150);
}

function updateRouteCount() {
  const count = state.routeWindowMs !== 0
    ? archiveRoutesSorted().length
    : (state.liveRouteCount || state.cachedRoutes.length);
  elements.routeCount.textContent = formatNumber(count);
  updateMapStatus();
}

function playbackVisibleRoutes(routes = [...state.archiveRoutes.values()]) {
  if (!state.playbackActive) return routes;
  const cursor = Number(state.playbackCursor);
  if (!Number.isFinite(cursor)) return routes;
  return routes.filter((route) => Number(route.timestamp) <= cursor);
}

function rebuildNeighborIndex() {
  perf.measure("sousedé", () => {
    state.neighborByNode = buildNeighborIndex([
      ...routeStore.history,
      ...routeStore.liveByVersion.values(),
      ...playbackVisibleRoutes(),
    ]);
  });
}

function clearLivePresentation() {
  previewRoutes = [];
  for (const rendered of state.activeRoutes.values()) routeLayer.removeLayer(rendered.group);
  state.activeRoutes.clear();
  updateRouteAnimation();
}

function clearArchivePresentation() {
  previewRoutes = [];
  state.archiveTruncated = false;
  for (const rendered of state.archiveRendered.values()) routeLayer.removeLayer(rendered.group);
  state.archiveRendered.clear();
  state.archiveRoutes.clear();
  state.archiveLinks = [];
}

async function archiveRoutesFromPackets(packetsData, { token } = {}) {
  const { packets, pendingPrefixes } = archivePacketCandidates(packetsData, state, MAX_ROUTE_PATH_LENGTH);
  if (pendingPrefixes.length) await resolvePrefixes(pendingPrefixes, { archive: true, token });
  const routes = new Map();
  for (const { hashBytes, packet, path, resolved } of packets) {
    const points = archivedRoutePoints(packet, path, hashBytes, resolved);
    if (!points) continue;
    const observedAt = routeTimestamp(packet, 0);
    const id = `${packet.hash || "archive"}:${packet.observer_id || "archive"}`;
    routes.set(id, routeRecord(packet, path, points, hashBytes, id, `archive:${id}`, observedAt));
  }
  return groupTraceObservations([...routes.values()]);
}

function beginHistoryPlayback() {
  state.windowRequestId += 1;
  state.archiveLoading = false;
  clearSelectedRoute();
  clearArchivePresentation();
  state.playbackActive = true;
  state.playbackCursor = 0;
  updateRouteCount();
  updateFeed([], t("feed.loadingHistory"), { immediate: true });
}

function mergeHistoryPlaybackRoutes(routes, truncated) {
  for (const route of routes) state.archiveRoutes.set(route.id, route);
  if (truncated) state.archiveTruncated = true;
}

function renderHistoryPlayback(cursor) {
  state.playbackCursor = Math.max(0, Number(cursor) || 0);
  renderArchive();
}

function deactivateHistoryPlayback() {
  state.playbackActive = false;
  state.playbackCursor = null;
}

async function loadHistoryPlaybackChunk({ from, to }) {
  const total = Math.max(1, Number(state.routeWindowMs) || (to - from));
  const ratio = Math.max(0, Math.min(1, (to - from) / total));
  const limit = Math.min(20_000, Math.max(600, Math.ceil(archivePacketLimit(total) * ratio)));
  const data = await getJson(`/api/history?since=${from}&until=${to}&limit=${limit}`);
  if (data.until !== to) throw new Error(t("history.rangeUnavailable"));
  const routes = await archiveRoutesFromPackets(data.packets || []);
  return {
    routes,
    truncated: data.truncated ?? ((data.packets?.length || 0) >= limit),
  };
}

async function loadArchiveWindow(windowMs, requestId) {
  const start = perf.routes?.start();
  const nodesReady = state.nodeByKey.size ? Promise.resolve(true) : loadNodes();
  const end = nowMs();
  const data = await getJson(`/api/history?${archiveQuery(windowMs, end)}`);
  await nodesReady;
  if (requestId !== state.windowRequestId || state.routeWindowMs !== windowMs) return;
  const routes = await archiveRoutesFromPackets(data.packets || [], { token: start });
  if (requestId !== state.windowRequestId || state.routeWindowMs !== windowMs || state.playbackActive) return;
  historyPlayback?.refresh(windowMs, end);
  // Older backends lack truncation metadata. Treat a full page as potentially incomplete.
  state.archiveTruncated = data.truncated ?? (data.packets?.length >= archivePacketLimit(windowMs));
  state.archiveRoutes.clear();
  for (const route of routes) {
    state.archiveRoutes.set(route.id, route);
  }
  renderArchive();
  perf.routes?.presented("archive", start, () =>
    requestId === state.windowRequestId && state.archiveRendered.size > 0 && map.hasLayer(routeLayer));
}

function renderArchiveLink(link) {
  const { from, to, measurement } = link;
  const name = (point) => point.name || point.publicKey;
  const title = `${name(from)} ↔ ${name(to)}`;
  const count = tCount("archive.observations", link.count);
  const last = t("archive.lastPass", { date: formatDateTime(link.lastAt) });
  const trace = measurement
    ? t("archive.traceSnr", {
      value: formatDecimal(measurement.snr, 1),
      from: name(measurement.from),
      to: name(measurement.to),
      date: formatDateTime(measurement.at),
    })
    : t("archive.noTraceSnr");
  const line = L.polyline([[from.lat, from.lon], [to.lat, to.lon]], {
    renderer: routeRenderer,
    color: "#078e62",
    opacity: 0.8,
    weight: link.weight,
    bubblingMouseEvents: false,
  }).bindTooltip(`${escapeHtml(title)} · ${escapeHtml(count)}`, { sticky: true, className: "node-tooltip" })
    .bindPopup(`<section class="route-popup-card"><header><div><small>${t("archive.linkSummary")}</small><h3>${escapeHtml(title)}</h3></div></header>
      <div class="route-popup-summary"><p>${escapeHtml(count)}</p><small>${escapeHtml(last)}</small><small>${escapeHtml(trace)}</small></div></section>`,
    { className: "route-popup", maxWidth: 340 });
  line.addTo(routeLayer);
  return { group: line, versionId: link.versionId };
}

let mapLibreRoutePreview;
let previewRoutes = [];
function updateArchiveLayers(routes) {
  previewRoutes = state.archiveLinkMode ? [] : routes;
  const preview = mapLibreRoutePreview?.update(map.hasLayer(routeLayer) ? previewRoutes : [], { archive: true });
  const leafletRoutes = preview && !state.archiveLinkMode ? [] : routes;
  const desired = new Map(leafletRoutes.map((route) => [route.id, route]));
  for (const [id, rendered] of state.archiveRendered) {
    const route = desired.get(id);
    if (!route || route.versionId !== rendered.versionId) {
      routeLayer.removeLayer(rendered.group);
      state.archiveRendered.delete(id);
    }
  }
  for (const route of leafletRoutes) {
    if (!state.archiveRendered.has(route.id)) {
      const rendered = state.archiveLinkMode ? renderArchiveLink(route) : renderRoute(route, { archive: true });
      if (rendered) state.archiveRendered.set(route.id, rendered);
    }
  }
}

function routeHasNode(route, key) {
  const wanted = String(key || "").toUpperCase();
  return Boolean(wanted && route.points.some((point) => String(point.publicKey || "").toUpperCase() === wanted));
}

function moveRoutePoints(route, keys) {
  if (!Array.isArray(route.points)) return false;
  let changed = false;
  const points = route.points.map((point) => {
    const key = String(point.publicKey || "").toUpperCase();
    if (!keys.has(key)) return point;
    const node = state.nodeByKey.get(key);
    if (!node || !validCoords(node.lat, node.lon)) return point;
    const lat = Number(node.lat);
    const lon = Number(node.lon);
    if (Math.abs(Number(point.lat) - lat) < 1e-7 && Math.abs(Number(point.lon) - lon) < 1e-7) return point;
    changed = true;
    return { ...point, lat, lon, name: node.name || point.name };
  });
  if (!changed) return false;
  route.points = points;
  route.bounds = L.latLngBounds(points.map(({ lat, lon }) => [lat, lon]));
  route.from = points[0]?.name || route.from;
  route.to = points.at(-1)?.name || route.to;
  return true;
}

const routePositionKeys = new Set();
let routePositionTimer = null;

function scheduleRoutePositionRefresh(keys) {
  for (const key of keys) if (key) routePositionKeys.add(String(key).toUpperCase());
  if (!routePositionKeys.size || routePositionTimer != null) return;
  routePositionTimer = setTimeout(() => {
    routePositionTimer = null;
    const pending = new Set(routePositionKeys);
    routePositionKeys.clear();
    refreshRoutePositions(pending);
  }, 50);
}

function refreshRoutePositions(keys) {
  if (!keys.size) return;
  const changed = new Set();
  const refresh = (route) => {
    if (route && moveRoutePoints(route, keys)) changed.add(route);
  };
  for (const route of routeStore.liveByVersion.values()) refresh(route);
  for (const route of routeStore.history) refresh(route);
  for (const route of state.archiveRoutes.values()) refresh(route);
  let cachedChanged = false;
  for (const route of state.cachedRoutes) if (moveRoutePoints(route, keys)) cachedChanged = true;
  if (!changed.size && !cachedChanged) return;
  for (const route of changed) {
    const live = state.activeRoutes.get(route.id);
    if (live) {
      routeLayer.removeLayer(live.group);
      state.activeRoutes.delete(route.id);
    }
    const archive = state.archiveRendered.get(route.id);
    if (archive) {
      routeLayer.removeLayer(archive.group);
      state.archiveRendered.delete(route.id);
    }
  }
  if (cachedChanged) {
    for (const rendered of state.cachedRendered) routeLayer.removeLayer(rendered.group);
    state.cachedRendered = state.cachedRoutes
      .map((route) => renderRoute(route, { archive: true }))
      .filter(Boolean);
  }
  if (state.routeWindowMs !== 0) renderArchive();
  else syncRoutePresentation();
}

function archiveRouteCountForNode(key) {
  const wanted = String(key || "").toUpperCase();
  if (!wanted) return 0;
  let count = 0;
  for (const route of playbackVisibleRoutes()) {
    if (routeHasNode(route, wanted)) count += 1;
  }
  return count;
}

function archiveRoutesSorted() {
  const routes = playbackVisibleRoutes();
  const filtered = state.archiveNodeFilterKey
    ? routes.filter((route) => routeHasNode(route, state.archiveNodeFilterKey))
    : routes;
  return filtered.sort((a, b) => b.timestamp - a.timestamp);
}

function updateArchiveHint() {
  const show = state.routeWindowMs !== 0 && !state.archiveNodeFilterKey;
  elements.archiveFilterHint.hidden = !show;
  if (show) elements.archiveFilterHint.textContent = t("archive.clickHint");
}

function updateArchiveFocusBar() {
  updateArchiveHint();
  const key = state.archiveNodeFilterKey;
  const node = key ? state.nodeByKey.get(key) : null;
  if (state.routeWindowMs === 0 || !key || !node) {
    elements.archiveFocusBar.hidden = true;
    return;
  }
  elements.archiveFocusTitle.textContent = t("archive.focusTitle");
  elements.archiveFocusName.textContent = node.name || t("common.unknownNode");
  elements.archiveFocusCount.textContent = state.archiveLinkMode
    ? tCount("archive.linkCount", state.archiveLinks.length)
    : tCount("packet.focusRoutes", archiveRoutesSorted().length);
  elements.archiveFocusRoutes.textContent = t("archive.allRoutes");
  elements.archiveFocusLinks.textContent = t("archive.linkSummary");
  elements.archiveFocusRoutes.setAttribute("aria-pressed", String(!state.archiveLinkMode));
  elements.archiveFocusLinks.setAttribute("aria-pressed", String(state.archiveLinkMode));
  elements.archiveFocusClose.textContent = t("archive.clearFilter");
  elements.archiveFocusBar.hidden = false;
}

function clearArchiveNodeFilter({ render = true } = {}) {
  if (!state.archiveNodeFilterKey) {
    updateArchiveFocusBar();
    return;
  }
  state.archiveNodeFilterKey = null;
  state.archiveLinkMode = false;
  updateArchiveFocusBar();
  if (render && state.routeWindowMs !== 0) renderArchive();
}

function toggleArchiveNodeFilter(node) {
  const key = String(node.public_key || "").toUpperCase();
  if (!key || state.routeWindowMs === 0) return;
  if (state.archiveNodeFilterKey === key) {
    clearArchiveNodeFilter();
    return;
  }
  focusArchiveNode(key);
}

function openNodeFromMap(entry) {
  const key = String(entry.node.public_key || "").toUpperCase();
  if (state.routeWindowMs !== 0 && entry.node.role === "repeater" && key && key !== state.archiveNodeFilterKey) {
    focusArchiveNode(key);
  }
  openNodeEntry(entry);
}

function focusArchiveNode(key) {
  if (state.packetFocus) exitPacketFocus();
  if (state.neighborFocusKey) clearNeighborFocus();
  clearSelectedRoute();
  state.archiveNodeFilterKey = key;
  renderArchive();
}

function setArchiveLinkMode(enabled) {
  if (!state.archiveNodeFilterKey || state.routeWindowMs === 0 || state.archiveLinkMode === enabled) return;
  if (state.packetFocus) exitPacketFocus();
  clearSelectedRoute();
  state.archiveLinkMode = enabled;
  renderArchive();
}

function renderArchive() {
  const routes = archiveRoutesSorted();
  state.archiveLinks = state.archiveLinkMode ? summarizeArchiveLinks(playbackVisibleRoutes(), state.archiveNodeFilterKey) : [];
  const maxCount = state.archiveLinks[0]?.count || 1;
  for (const link of state.archiveLinks) {
    link.bounds = L.latLngBounds([link.from, link.to].map(({ lat, lon }) => [lat, lon]));
    link.weight = 2 + 5 * Math.sqrt(link.count / maxCount);
    link.versionId = JSON.stringify([link.count, link.weight, link.lastAt, link.from, link.to, link.measurement]);
  }
  renderArchiveViewport(routes);
  updateRouteCount();
  updateArchiveFocusBar();
  scheduleSnrLabels();
  refreshOpenNodePopupActions();
  rebuildNeighborIndex();
  updateFeed(routes.slice(0, FEED_SOURCE_LIMIT));
  updatePerfGauges();
}

function renderArchiveViewport(routes) {
  const viewport = map.getBounds().pad(0.25);
  const visible = (state.archiveLinkMode ? state.archiveLinks : routes ?? archiveRoutesSorted())
    .filter((route) => routeVisibleIn(viewport, route))
    .slice(0, ARCHIVE_MAX_ROUTES);
  updateArchiveLayers(visible);
}

async function setRouteWindow(windowMs) {
  const requestedWindowMs = Number(windowMs);
  const previousWindowMs = state.routeWindowMs;
  const requestId = ++state.windowRequestId;
  clearCachedRoutes();
  state.routeWindowMs = requestedWindowMs;
  scheduleLiveUrlSync();
  if (previousWindowMs !== requestedWindowMs) {
    state.archiveNodeFilterKey = null;
    state.archiveLinkMode = false;
    updateArchiveFocusBar();
  }
  for (const button of elements.windowButtons) {
    button.classList.toggle("active", Number(button.dataset.windowMs) === state.routeWindowMs);
  }
  previewShell?.syncWindow(state.routeWindowMs);
  historyPlayback?.sync(requestedWindowMs);
  if (feedState.mode === "live") syncFeedModeUi();
  clearSelectedRoute();
  if (!requestedWindowMs) {
    state.archiveLoading = false;
    clearArchivePresentation();
    updateRouteCount();
    updateFeed([], t("feed.empty"), { immediate: true });
    syncRoutePresentation();
    return;
  }
  state.archiveLoading = true;
  clearLivePresentation();
  clearArchivePresentation();
  updateRouteCount();
  updateFeed([], t("feed.loadingHistory"), { immediate: true });
  try {
    await loadArchiveWindow(requestedWindowMs, requestId);
  } catch (error) {
    console.error("Historii tras se nepodařilo načíst", error);
    if (requestId === state.windowRequestId) updateFeed([], t("activity.historyFailed"), { immediate: true });
  } finally {
    if (requestId === state.windowRequestId) {
      state.archiveLoading = false;
      updateRouteCount();
    }
  }
}

function updatePerfGauges() {
  if (!perf.enabled) return;
  let elements = 0;
  for (const rendered of state.activeRoutes.values()) elements += rendered.lines.length;
  let shownNodes = 0;
  for (const entry of state.nodeMarkers) if (entry.shown) shownNodes += 1;
  perf.set("trasy", state.liveRouteCount);
  perf.set("animované", state.animationEnabled ? state.activeRoutes.size : 0);
  perf.set("prvky", elements);
  perf.set("nody", shownNodes);
  perf.set("nodyCelkem", state.nodeMarkers.length);
  perf.set("archiv", state.archiveRendered.size);
}

function syncRoutePresentation(now = nowMs()) {
  perf.measure("syncRoute", () => syncRoutePresentationCore(now));
  // Do not attribute a later pan, filter change or replay to packet latency.
  liveStarts?.clear();
}

function syncRoutePresentationCore(now = nowMs()) {
  for (const versionId of routeStore.prune(now)) routeVersions.forget(versionId);
  if (state.routeWindowMs !== 0) return;
  const visibleRoutes = routeStore.visibleLive(state, now);
  state.liveRouteCount = visibleRoutes.length;
  if (state.cachedRoutes.length && visibleRoutes.length) clearCachedRoutes();
  saveRouteCache(visibleRoutes);
  const viewport = map.getBounds().pad(0.25);
  const frameTime = performance.now();
  const eraseRoutes = liveRouteErasureEnabled();
  const renderedRoutes = visibleRoutes
    .filter((route) => !eraseRoutes || frameTime - route.shownAt < LIVE_ROUTE_DRAW_MS)
    .filter((route) => routeVisibleIn(viewport, route))
    .slice(0, MAX_LIVE_RENDERED);
  previewRoutes = renderedRoutes;
  const preview = mapLibreRoutePreview?.update(map.hasLayer(routeLayer) ? previewRoutes : [], { erase: eraseRoutes, animate: state.animationEnabled, now: frameTime });
  const leafletRoutes = preview ? [] : renderedRoutes;
  const desiredById = new Map(leafletRoutes.map((route) => [route.id, route]));
  for (const [routeId, rendered] of state.activeRoutes) {
    const desired = desiredById.get(routeId);
    if (!desired || desired.versionId !== rendered.versionId || Boolean(rendered.erasure) !== eraseRoutes) {
      routeLayer.removeLayer(rendered.group);
      state.activeRoutes.delete(routeId);
    }
  }
  for (const route of leafletRoutes) {
    if (!state.activeRoutes.has(route.id)) {
      const rendered = renderRoute(route);
      if (rendered) {
        state.activeRoutes.set(route.id, rendered);
        perf.routes?.presented("live", liveStarts.get(route.versionId), () =>
          state.activeRoutes.get(route.id) === rendered && map.hasLayer(routeLayer));
      }
    }
  }
  const previousLastRoutes = state.lastRouteByNodeKey;
  state.lastRouteByNodeKey = routeStore.lastRoutesByNode(state);
  updateFeed(routeStore.visibleFeed(state, now));
  updateRouteCount();
  updateRouteAnimation();
  scheduleSnrLabels();
  for (const entry of state.nodeMarkers) {
    const key = entry.node.public_key?.toUpperCase();
    const previous = key ? previousLastRoutes.get(key) : null;
    const current = key ? state.lastRouteByNodeKey.get(key) : null;
    if (entry.marker.isPopupOpen()
      && (previous?.versionId !== current?.versionId || previous?.position !== current?.position)) {
      scheduleOpenNodePopupRefresh(entry);
    }
  }
  refreshOpenNodeDetailStatus();
  updatePerfGauges();
}

const { dispatchPacket, processPacketBatch, releasePendingPackets, isReady: packetsReady } = createLivePackets({
  routeMetrics: perf.routes, liveStarts,
  state, nowMs, routeVersions, routeStore, updateAdvertNode, resolvePrefixes,
  packetPoints, routeSegments, routeRecord, syncRoutePresentation,
  observePacket: (packet) => companionTraceController?.observePacket(packet),
  maxPathLength: MAX_ROUTE_PATH_LENGTH,
});

const { connectPacketStream, watchPacketStream, loadRecentPackets } = createPacketStream({
  state, getJson, dispatchPacket, processPacketBatch, reloadForServerBuild,
  updatePacketAge, updateMapStatus,
  openSource: () => new EventSource(appPath("/events/packets?replay=0")),
  onConnection(connected) {
    const key = connected === null ? "map.streamInterrupted"
      : connected ? "connection.mqttOnline" : "connection.mqttOffline";
    setConnection(Boolean(connected), t(key));
    updateMapStatus();
  },
  onViewers(count) {
    elements.viewerCount.textContent = formatNumber(count);
  },
});

function refreshAfterFilterChange() {
  clearCachedRoutes();
  if (state.selectedRouteId
    && !isRouteVisible(state.selectedRoutePacketType, state.selectedRouteHashBytes, state)) clearSelectedRoute();
  if (state.routeWindowMs !== 0) void setRouteWindow(state.routeWindowMs);
  else syncRoutePresentation();
  if (feedState.mode === "history") renderHistoryFeed();
}

const mapSettingsDialog = document.querySelector("#settings-dialog");
const mapSettingsToggle = document.querySelector("#settings-toggle");
const settingsSeenPrefix = "meshcoreSettingsSeen:";
const settingsNewItems = [...mapSettingsDialog.querySelectorAll("[data-settings-new]")].map((item) => {
  const dot = item.querySelector(".settings-new-dot");
  const markSeen = registerFeatureNotice(
    settingsSeenPrefix + item.dataset.settingsNew, mapSettingsToggle.querySelector(".settings-new-dot"), dot,
  );
  item.addEventListener("click", markSeen);
  item.addEventListener("change", markSeen);
  return { dot, markSeen };
});
let shownSettingsNews = [];
mapSettingsToggle.addEventListener("click", () => {
  mapSettingsDialog.showModal();
  const dialogRect = mapSettingsDialog.getBoundingClientRect();
  shownSettingsNews = settingsNewItems.filter(({ dot }) => {
    const rect = dot.getBoundingClientRect();
    return !dot.hidden && rect.height > 0 && rect.top >= dialogRect.top && rect.bottom <= dialogRect.bottom;
  });
});
mapSettingsDialog.addEventListener("close", () => {
  for (const item of shownSettingsNews) item.markSeen();
  shownSettingsNews = [];
});

elements.routeRetention.addEventListener("change", () => {
  const value = Number(elements.routeRetention.value);
  if (!ROUTE_RETENTION_OPTIONS.includes(value)) return;
  state.retentionMs = value;
  routeStore.retentionMs = value;
  try {
    settings.set(settingKeys.retention, value);
  } catch {}
  refreshAfterFilterChange();
  scheduleLiveUrlSync();
});

for (const toggle of elements.sizeToggles) {
  toggle.addEventListener("change", () => {
    state.allowedHashBytes = new Set(elements.sizeToggles
      .filter((input) => input.checked)
      .map((input) => Number(input.id.replace("size-toggle-", ""))));
    refreshAfterFilterChange();
    scheduleLiveUrlSync();
  });
}

for (const toggle of elements.roleToggles) {
  toggle.addEventListener("change", () => {
    state.allowedRoles = new Set(elements.roleToggles
      .filter((input) => input.checked)
      .map((input) => input.id.replace("role-toggle-", "")));
    refreshNodeState();
    scheduleLiveUrlSync();
  });
}

for (const button of elements.windowButtons) {
  button.addEventListener("click", () => void setRouteWindow(Number(button.dataset.windowMs)));
}

const winterButton = document.querySelector('[data-layer="winter"]');
let markWinterSeen;
if (winterButton) {
  winterButton.hidden = false;
  const winterDots = [
    winterButton.querySelector(".settings-new-dot"),
    document.querySelector("#hud-feature-dot"),
  ];
  markWinterSeen = registerFeatureNotice("meshcoreWinterBaseSeen", ...winterDots);
  markWinterLayersSeen = registerFeatureNotice("meshcoreWinterLayersSeen",
    document.querySelector("#winter-layers-new-dot"), ...winterDots);
  markWinterContourLabelsSeen = registerFeatureNotice("meshcoreWinterContourLabelsSeen",
    document.querySelector("#winter-layers-new-dot"), ...winterDots);
  elements.winterReliefToggle.addEventListener("change", () => {
    void updateWinterLayerOptions(elements.winterReliefToggle.checked, basemapManager.getWinterOptions().contours);
  });
  elements.winterContoursToggle.addEventListener("change", () => {
    void updateWinterLayerOptions(basemapManager.getWinterOptions().relief, elements.winterContoursToggle.checked);
  });
}
for (const button of elements.baseLayerButtons) {
  button.addEventListener("click", () => {
    void basemapManager.setBaseLayer(button.dataset.layer).then(() => {
      if (button === winterButton && basemapManager.getActiveKey() === "winter") markWinterSeen?.();
      scheduleLiveUrlSync();
    }).catch((error) => {
      console.error("Podklad mapy se nepodařilo přepnout", error);
    });
  });
}
void basemapManager.setBaseLayer(basemapManager.getActiveKey(), { persist: false }).catch((error) => {
  console.error("Výchozí podklad mapy se nepodařilo načíst", error);
});

function applyTheme(theme) {
  const next = ["muted", "dark"].includes(theme) ? theme : "light";
  document.documentElement.dataset.theme = next;
  settings.set(settingKeys.theme, next);
  const activeKey = basemapManager.getActiveKey();
  if (activeKey === "osm") {
    void basemapManager.setBaseLayer("osm").catch((error) => console.error("Podklad mapy se nepodařilo přepnout", error));
  } else if (basemapManager.isVectorBaseLayer(activeKey)) {
    void basemapManager.setBaseLayer(activeKey).catch((error) => console.error("Podklad mapy se nepodařilo přepnout", error));
  } else if (next !== "dark" && activeKey === "dark") {
    void basemapManager.setBaseLayer("osm").catch((error) => console.error("Podklad mapy se nepodařilo přepnout", error));
  }
}

themeSelect.addEventListener("change", () => {
  try {
    settings.set(settingKeys.lightTheme, themeSelect.value);
    applyTheme(themeSelect.value);
  } catch (error) {
    console.error("Přepnutí tématu selhalo", error);
  }
});
elements.themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? themeSelect.value : "dark");
});

const { handleLosClick, setLosMode, parseLosLink, initSharedLos } = createLosController({
  elements, state, map, routeSvgRenderer, elevationEndpoint: appPath("/api/elevation"),
  initialParams: INITIAL_PARAMS, copyText, findNodeEntry, nodeIsActive,
  disableCoverage: () => setCoverageMode(false),
});
const { handleCoverageClick, setCoverageMode } = createCoverageController({
  elements, state, map, disableLos: () => setLosMode(false),
});
elements.observersToggle.addEventListener("change", () => void setObserversVisible(elements.observersToggle.checked));
bindPacketHistory({ elements, getJson });

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (elements.coverageDialog.open) elements.coverageDialog.close();
  else if (state.coverageMode) setCoverageMode(false);
  else if (elements.losDialog.open) elements.losDialog.close();
  else if (state.losMode) setLosMode(false);
  else if (elements.packetHistoryDialog.open) elements.packetHistoryDialog.close();
  else if (state.packetFocus) exitPacketFocus();
  else if (state.neighborFocusKey) clearNeighborFocus();
  else if (state.archiveNodeFilterKey) clearArchiveNodeFilter();
});

elements.otherTypesToggle.addEventListener("change", () => {
  state.showOtherPacketTypes = elements.otherTypesToggle.checked;
  settings.set(settingKeys.otherTypes, state.showOtherPacketTypes);
  refreshAfterFilterChange();
  scheduleLiveUrlSync();
});

elements.animationToggle.addEventListener("change", () => {
  state.animationEnabled = elements.animationToggle.checked;
  elements.routeEraseToggle.disabled = !state.animationEnabled;
  settings.set(settingKeys.animateRoutes, state.animationEnabled);
  syncRoutePresentation();
  scheduleLiveUrlSync();
});

const markRouteEraseSeen = registerFeatureNotice(
  `${settingsSeenPrefix}route-erase-v1`,
  document.querySelector("#route-erase-new-dot"),
);
elements.routeEraseToggle.addEventListener("change", () => {
  state.routeEraseEnabled = elements.routeEraseToggle.checked;
  settings.set(settingKeys.eraseRoutes, state.routeEraseEnabled);
  markRouteEraseSeen();
  syncRoutePresentation();
  scheduleLiveUrlSync();
});

elements.nodeLabelsToggle.checked = state.showNodeLabels;
elements.nodeLabelsToggle.addEventListener("change", () => {
  state.showNodeLabels = elements.nodeLabelsToggle.checked;
  settings.set(settingKeys.showLabels, state.showNodeLabels);
  rebuildNodeLabels();
  scheduleLiveUrlSync();
});
elements.photosOnlyToggle.addEventListener("change", () => {
  void setPhotosOnly(elements.photosOnlyToggle.checked);
});
elements.healthOnlyToggle.addEventListener("change", () => {
  state.healthOnly = elements.healthOnlyToggle.checked;
  if (state.healthOnly) markHealthRingsSeen();
  elements.healthStatusBlock.hidden = !state.healthOnly;
  applyNodeFilterRouteVisibility();
  refreshNodeState();
  scheduleLiveUrlSync();
});
elements.healthValuesToggle.checked = state.showHealthValues;
elements.healthValueMode.value = state.healthValueMode;
elements.healthValueModeWrap.hidden = !state.showHealthValues;
elements.healthValuesToggle.addEventListener("change", () => {
  state.showHealthValues = elements.healthValuesToggle.checked;
  elements.healthValueModeWrap.hidden = !state.showHealthValues;
  settings.set(settingKeys.showHealth, state.showHealthValues);
  scheduleNodeLabels();
  scheduleLiveUrlSync();
});
elements.healthValueMode.addEventListener("change", () => {
  state.healthValueMode = elements.healthValueMode.value === "voltage" ? "voltage" : "temperature";
  settings.set(settingKeys.healthMode, state.healthValueMode);
  scheduleNodeLabels();
  scheduleLiveUrlSync();
});
elements.healthStatusSelect.addEventListener("change", () => {
  const next = elements.healthStatusSelect.value;
  state.healthStatus = HEALTH_STATUS_FILTERS.includes(next) ? next : "all";
  refreshNodeState();
  scheduleLiveUrlSync();
});
elements.inactiveOnlyToggle.addEventListener("change", () => {
  state.inactiveOnly = elements.inactiveOnlyToggle.checked;
  refreshNodeState();
  scheduleLiveUrlSync();
});
elements.watchedOnlyToggle.addEventListener("change", () => {
  state.watchedOnly = elements.watchedOnlyToggle.checked;
  markNodeWatchSeen();
  refreshNodeState();
  scheduleLiveUrlSync();
});
elements.hideRoutesToggle.addEventListener("change", () => {
  setRoutesHidden(elements.hideRoutesToggle.checked);
});
map.on("moveend zoomend resize", scheduleNodeLabels);
map.on("moveend zoomend resize", scheduleViewportRender);
map.on("moveend zoomend", () => scheduleSnrLabels(150));

const hud = document.querySelector("#hud");
const hudToggle = document.querySelector("#hud-toggle");
const activityToggle = document.querySelector("#activity-toggle");
const activityPanel = document.querySelector(".activity-panel");

function activitySizeLimits() {
  return {
    fullWidth: window.matchMedia("(max-width: 430px)").matches,
    maxHeight: Math.max(200, Math.min(680, window.innerHeight - 90)),
    maxWidth: Math.max(280, Math.min(620, window.innerWidth - 32)),
    minHeight: 150,
    minWidth: 240,
  };
}

function storedActivitySize() {
  try {
    const parsed = JSON.parse(settings.get(settingKeys.activitySize) || "null");
    if (!parsed || !Number.isFinite(Number(parsed.width)) || !Number.isFinite(Number(parsed.height))) return null;
    return { h: Number(parsed.height), w: Number(parsed.width) };
  } catch {
    return null;
  }
}

function saveActivitySize(width, height) {
  settings.set(settingKeys.activitySize, JSON.stringify({
    height: Math.round(height),
    width: Math.round(width),
  }));
}

function applyActivitySize(size, { persist = false } = {}) {
  const limits = activitySizeLimits();
  const clamped = clampActivitySize(size, limits);
  activityPanel.classList.add("resized");
  activityPanel.style.width = limits.fullWidth ? "" : `${clamped.width}px`;
  activityPanel.style.height = `${clamped.height}px`;
  if (persist) saveActivitySize(clamped.width, clamped.height);
}

function resetActivitySize() {
  activityPanel.classList.remove("resized");
  activityPanel.style.width = "";
  activityPanel.style.height = "";
  settings.remove(settingKeys.activitySize);
}

const initialActivitySize = storedActivitySize();
if (initialActivitySize) applyActivitySize(initialActivitySize);

let activityDrag = null;

function moveActivityResize(event) {
  if (!activityDrag) return;
  const fullWidth = window.matchMedia("(max-width: 430px)").matches;
  applyActivitySize({
    h: activityDrag.h + (activityDrag.y - event.clientY),
    w: fullWidth ? activityDrag.w : activityDrag.w + (activityDrag.x - event.clientX),
  });
}

function endActivityResize() {
  if (!activityDrag) return;
  const rect = activityPanel.getBoundingClientRect();
  const limits = activitySizeLimits();
  const previous = storedActivitySize();
  const width = limits.fullWidth ? (previous?.w ?? 340) : rect.width;
  activityDrag = null;
  document.body.classList.remove("resizing-activity");
  window.removeEventListener("pointermove", moveActivityResize);
  window.removeEventListener("pointerup", endActivityResize);
  window.removeEventListener("pointercancel", endActivityResize);
  saveActivitySize(width, rect.height);
}

elements.activityResize.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const rect = activityPanel.getBoundingClientRect();
  activityDrag = { h: rect.height, w: rect.width, x: event.clientX, y: event.clientY };
  document.body.classList.add("resizing-activity");
  try {
    elements.activityResize.setPointerCapture(event.pointerId);
  } catch {}
  window.addEventListener("pointermove", moveActivityResize);
  window.addEventListener("pointerup", endActivityResize);
  window.addEventListener("pointercancel", endActivityResize);
});

elements.activityResize.addEventListener("dblclick", (event) => {
  event.preventDefault();
  resetActivitySize();
});

elements.activityResize.addEventListener("keydown", (event) => {
  if (event.key === "Home") {
    event.preventDefault();
    resetActivitySize();
    return;
  }
  const rect = activityPanel.getBoundingClientRect();
  const step = event.shiftKey ? 48 : 16;
  let height = rect.height;
  let width = rect.width;
  if (event.key === "ArrowLeft") width += step;
  else if (event.key === "ArrowRight") width -= step;
  else if (event.key === "ArrowUp") height += step;
  else if (event.key === "ArrowDown") height -= step;
  else return;
  event.preventDefault();
  applyActivitySize({ h: height, w: width }, { persist: true });
});

window.addEventListener("resize", () => {
  if (!activityPanel.classList.contains("resized")) return;
  const size = storedActivitySize();
  const rect = activityPanel.getBoundingClientRect();
  applyActivitySize(size || { h: rect.height, w: rect.width });
});

elements.activityResize.setAttribute("aria-label", t("activity.resize"));
elements.activityResize.title = t("activity.resizeHint");


L.DomEvent.disableClickPropagation(hud);
L.DomEvent.disableScrollPropagation(hud);

const storedHudCollapsed = settings.get(settingKeys.hudCollapsed);
const initialHudCollapsed = storedHudCollapsed == null
  ? window.matchMedia("(max-width: 700px)").matches
  : storedHudCollapsed === "true";
hud.classList.toggle("collapsed", initialHudCollapsed);
hudToggle.setAttribute("aria-expanded", String(!initialHudCollapsed));

function setHudCollapsed(collapsed) {
  hud.classList.toggle("collapsed", collapsed);
  hudToggle.setAttribute("aria-expanded", String(!collapsed));
}

function toggleHud() {
  const collapsed = !hud.classList.contains("collapsed");
  setHudCollapsed(collapsed);
  settings.set(settingKeys.hudCollapsed, collapsed);
}

if (!PREVIEW_MODE) hudToggle.addEventListener("click", toggleHud);

function setActivityVisible(show) {
  activityPanel.hidden = !show;
  document.querySelector("#activity-toggle-label").textContent = show && !previewContextActive()
    ? t("activity.hide")
    : t("activity.show");
  activityToggle.setAttribute("aria-pressed", String(show));
  previewShell?.syncHudToggle();
  if (show) {
    feedState.autoPaused = false;
    flushFeed(true);
  }
}

elements.activityClose.setAttribute("aria-label", t("activity.close"));
activityToggle.addEventListener("click", () => {
  setActivityVisible(activityPanel.hidden);
});
elements.activityClose.addEventListener("click", () => {
  setActivityVisible(false);
  if (PREVIEW_MODE) activityToggle.focus({ preventScroll: true });
});

const statsPanel = createStatsController({
  elements,
  getJson,
  loadObservers,
  loadStats,
  observerHealth,
  onRevealNode: (node) => {
    const entry = state.nodeMarkerByKey.get(String(node.public_key || "").toUpperCase());
    if (!entry) return;
    revealNodeMarker(entry);
    map.flyTo(entry.marker.getLatLng(), 11, { duration: 0.7 });
    openNodeEntry(entry);
  },
  state,
  now: nowMs,
  nodeActiveMs: NODE_ACTIVE_MS,
});
statsPanel.bind();

const { nodeComments, loadCommentCount, loadDetailComments, openCommentsDialog } =
  createCommentsController({ elements, formatNodeDate, getJson, postJson });
const { nodeHistory, loadNodeHistory, loadNodeAnalytics, loadNodeActivity } =
  createNodeHistoryController({ formatNodeDate, getJson });
const { applyInitialDetail, closeNodeDetail, openNodeDetail, revealNodeHealthTrend, syncFromLocation: syncNodeDetailFromLocation } =
  createNodeDetailController({
    elements, state, map, mapPath: MAP_PATH, initialDetailKey: INITIAL_DETAIL_KEY,
    nodeDetailPath, nodeDetailPathKey, nodeHealthBadge, nodeIsActive,
    nodeNewBadge, nodePopupContent, nodeWatchButton, setupNodePopup, loadDetailComments,
  });

nodeListController = bindNodeList({
  elements, nodeByKey: state.nodeByKey, loadNodes, openNodeDetail, shortNodePrefix,
  nodeActivityAt, nodeIsActive, nowMs, formatNodeDate,
  healthStatuses: ALL_HEALTH_STATUSES, nodeHealthSnapshot, nodeHealthStatusText,
  getWatchedNodes: () => state.watchedNodes,
});

attentionController = createAttentionController({
  elements,
  state,
  now: nowMs,
  formatNodeDate,
  activityAt: nodeActivityAt,
  onOpen: markAttentionSeen,
  onOpenNode: (node) => openNodeDetail(node),
  acknowledged: state.attentionAcknowledged,
  onAcknowledgedChange: (acknowledged) => {
    state.attentionAcknowledged = acknowledged;
    settings.set(settingKeys.attentionAcknowledged, serializeAttentionAcknowledgements(acknowledged));
  },
});
attentionController.bind();

function shortNodePrefix(node) {
  const size = Math.max(Number(node.multi_byte_max_hash_size) || 0, Number(node.hash_size) || 0) || 2;
  return String(node.public_key || "").slice(0, size * 2).toUpperCase();
}

function revealSearchNode(node) {
  if (!validCoords(node.lat, node.lon)) {
    openNodeDetail(node);
    return;
  }
  const entry = state.nodeMarkerByKey.get(String(node.public_key || "").toUpperCase());
  map.flyTo([node.lat, node.lon], Math.max(map.getZoom(), 11), { duration: 0.7 });
  if (entry) revealNodeMarker(entry);
  setTimeout(() => {
    if (entry) openNodeEntry(entry);
  }, 350);
}

async function revealSearchObserver(observer) {
  if (!state.showObservers) await setObserversVisible(true);
  const position = observerPosition(observer);
  if (!position) return;
  map.flyTo([position.lat, position.lon], Math.max(map.getZoom(), 11), { duration: 0.7 });
  if (previewContextActive() && mobileSheetQuery.matches) {
    showMobileSheet(observerPopupHtml(observer, position));
    return;
  }
  L.popup({ className: "observer-popup", maxWidth: 320, minWidth: 250, autoPan: true })
    .setLatLng([position.lat, position.lon])
    .setContent(observerPopupHtml(observer, position))
    .openOn(map);
}

async function revealSearchPacket(hash) {
  const occurrences = routeStore.packetOccurrences(String(hash || "").toUpperCase(), state, nowMs());
  if (occurrences.length) {
    showPacketOnMap(occurrences);
    await openPacketDetail(occurrences[0]);
    return;
  }
  await openPacketByHash(hash, { showOnMap: true });
}

const searchController = createSearchController({
  elements,
  ensureData: (refresh) => {
    if (!state.observersLoadedAt && !state.observersLoading) {
      void loadObservers().then(refresh);
    }
    if (elements.nodeSearch.value.trim().length >= 2 && !feedState.channelsLoadedAt && !feedState.channelsLoading
      && Date.now() - feedState.channelsFailedAt > 60_000) {
      void fetchChannelMessages().then((messages) => {
        if (messages) refresh();
      });
    }
  },
  feedState,
  getJson,
  observerHealth,
  onQueryChange: () => scheduleLiveUrlSync(),
  onRevealNode: revealSearchNode,
  onRevealObserver: revealSearchObserver,
  onRevealPacket: revealSearchPacket,
  preview: Boolean(PREVIEW_MODE),
  routeStore,
  shortNodePrefix,
  state,
  typeLabels: TYPE_LABELS,
});
searchController.bind();
const initialQuery = INITIAL_PARAMS.get("q") || "";
if (initialQuery) searchController.setQuery(initialQuery);

document.addEventListener("click", (event) => {
  const badge = event.target instanceof Element ? event.target.closest(".node-health-badge") : null;
  if (badge) {
    event.preventDefault();
    event.stopPropagation();
    revealNodeHealthTrend(badge, badge.dataset.healthNodeKey);
    return;
  }
  const trend = event.target instanceof Element ? event.target.closest(".node-trend-button") : null;
  if (!trend) return;
  event.preventDefault();
  event.stopPropagation();
  revealNodeHealthTrend(trend, trend.dataset.healthNodeKey);
}, true);

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest(".node-neighbors-map") : null;
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  const node = state.nodeByKey.get(String(target.dataset.nodeKey || "").toUpperCase());
  if (!node) return;
  if (isMobileSheet()) closeMobileSheet();
  else map.closePopup();
  showNodeNeighborsOnMap(node);
}, true);

async function loadExportArchiveRangeRoutes(range, filter) {
  const routes = [];
  let until = range.to;
  let cursor = "";
  while (true) {
    const data = await getJson(`/api/history?since=${range.from}&until=${until}&limit=5000&page=1&cursor=${cursor}`);
    if (data.until !== until) throw new Error(t("history.rangeUnavailable"));
    routes.push(...filter(await historyRoutesFromPackets(data.packets || [])));
    if (routes.length > 20_000 || !data.next) {
      return { routes: routes.slice(0, 20_000), truncated: routes.length > 20_000 || data.truncated };
    }
    ({ until, cursor } = data.next);
  }
}

const markExportSeen = registerFeatureNotice("meshcorePreviewExportSeen", document.querySelector("#export-new-dot"), document.querySelector("#hud-feature-dot"));

const exportController = createExportController({
  state,
  elements,
  routeStore,
  nowMs,
  observerPosition,
  observerHealth,
  shortNodePrefix,
  nodeIsActive,
  nodeActiveMs: NODE_ACTIVE_MS,
  loadObservers,
  getJson,
  loadArchiveRangeRoutes: loadExportArchiveRangeRoutes,
  onOpen: markExportSeen,
  copyText,
  buildShareUrl,
});


const { nodeHealthConfig, nodeHealthHistory, nodeHealthSummary, loadNodeHealthHistory, openNodeHealthChart } =
  createNodeHealthController({ exportController, formatNodeDate, getJson });

elements.nodeInfoClose.addEventListener("click", () => elements.nodeInfoDialog.close());
elements.nodeInfoCancel.addEventListener("click", () => elements.nodeInfoDialog.close());
elements.nodeInfoDialog.addEventListener("click", (event) => {
  if (event.target === elements.nodeInfoDialog) elements.nodeInfoDialog.close();
});
elements.nodeInfoDialog.addEventListener("close", () => {
  state.nodeInfoTarget = null;
  setNodeInfoStatus("");
});
async function requestNodeInfoDeletion(target) {
  if (!target || state.nodeInfoSaving || elements.nodeInfoRequest.disabled) return;
  const reason = elements.nodeInfoRequestReason.value.trim();
  if (!reason) {
    elements.nodeInfoRequestWrap.hidden = false;
    setNodeInfoStatus(t("nodeInfo.requestAdminReasonRequired"), true);
    elements.nodeInfoRequestReason.focus({ preventScroll: true });
    return;
  }
  if (!window.confirm(t("nodeInfo.requestAdminConfirm"))) return;
  state.nodeInfoSaving = true;
  elements.nodeInfoDelete.disabled = true;
  elements.nodeInfoSubmit.disabled = true;
  elements.nodeInfoRequest.disabled = true;
  setNodeInfoStatus(t("nodeInfo.requestAdminSending"));
  try {
    await postJson("/api/node-info/delete-request", {
      key: target.key,
      message: reason,
    });
    elements.nodeInfoRequest.textContent = t("nodeInfo.requestAdminSentButton");
    setNodeInfoStatus(t("nodeInfo.requestAdminSent"));
  } catch (error) {
    elements.nodeInfoRequest.disabled = false;
    setNodeInfoStatus(error.message || t("nodeInfo.requestAdminFailed"), true);
  } finally {
    state.nodeInfoSaving = false;
    elements.nodeInfoDelete.disabled = false;
    elements.nodeInfoSubmit.disabled = false;
  }
}

elements.nodeInfoRequest.addEventListener("click", () => {
  void requestNodeInfoDeletion(state.nodeInfoTarget);
});
elements.nodeInfoDelete.addEventListener("click", async () => {
  if (state.nodeInfoSaving) return;
  const target = state.nodeInfoTarget;
  if (!target) return;
  const token = nodeInfoTokens.get(target.key);
  const password = elements.nodeInfoPassword.value;
  if (!token && !password) {
    await requestNodeInfoDeletion(target);
    return;
  }
  if (!window.confirm(t("nodeInfo.deleteConfirm"))) return;
  state.nodeInfoSaving = true;
  elements.nodeInfoDelete.disabled = true;
  elements.nodeInfoSubmit.disabled = true;
  elements.nodeInfoRequest.disabled = true;
  setNodeInfoStatus(t("nodeInfo.deleting"));
  try {
    await postJson("/api/node-info/delete", {
      key: target.key,
      password,
      token,
    });
    nodeInfoTokens.forget(target.key);
    state.nodeInfoCache.set(target.key, { at: Date.now(), info: null });
    for (const section of document.querySelectorAll(`.node-user-info[data-node-key="${target.key}"]`)) {
      renderNodeInfoPreview(section, null);
      renderNodeInfoSection(section, null);
    }
    setNodeInfoStatus(t("nodeInfo.deleted"));
    setTimeout(() => {
      if (elements.nodeInfoDialog.open) elements.nodeInfoDialog.close();
    }, 1_200);
  } catch (error) {
    if (error?.status === 403) {
      nodeInfoTokens.forget(target.key);
      elements.nodeInfoRequest.hidden = false;
      setNodeInfoStatus(t("nodeInfo.deleteAuthFailed"), true);
    } else {
      setNodeInfoStatus(error.message || t("nodeInfo.failed"), true);
    }
  } finally {
    state.nodeInfoSaving = false;
    elements.nodeInfoDelete.disabled = false;
    elements.nodeInfoSubmit.disabled = false;
    elements.nodeInfoRequest.disabled = false;
  }
});
elements.nodeInfoForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.nodeInfoSaving) return;
  const target = state.nodeInfoTarget;
  if (!target) return;
  const text = elements.nodeInfoText.value.trim();
  if (text.length < 5) {
    setNodeInfoStatus(t("nodeInfo.tooShort"), true);
    return;
  }
  if (text.length > 1000) {
    setNodeInfoStatus(t("nodeInfo.tooLong"), true);
    return;
  }
  const password = elements.nodeInfoPassword.value;
  if (password && (password.length < 6 || password.length > 128)) {
    setNodeInfoStatus(t("nodeInfo.passwordTooShort"), true);
    return;
  }
  state.nodeInfoSaving = true;
  elements.nodeInfoSubmit.disabled = true;
  setNodeInfoStatus(t("nodeInfo.saving"));
  try {
    const data = await postJson("/api/node-info", {
      author: elements.nodeInfoAuthor.value.trim(),
      key: target.key,
      password,
      text,
      token: nodeInfoTokens.get(target.key),
    });
    if (data.manageToken) nodeInfoTokens.remember(target.key, data.manageToken);
    if (data.status === "pending") {
      setNodeInfoStatus(t("nodeInfo.pending"));
    } else {
      const info = data.info || null;
      state.nodeInfoCache.set(target.key, { at: Date.now(), info });
      for (const section of document.querySelectorAll(`.node-user-info[data-node-key="${target.key}"]`)) {
        renderNodeInfoSection(section, info);
      }
      setNodeInfoStatus(t("nodeInfo.saved"));
    }
    setTimeout(() => {
      if (elements.nodeInfoDialog.open) elements.nodeInfoDialog.close();
    }, 1_500);
  } catch (error) {
    setNodeInfoStatus(error.message || t("nodeInfo.failed"), true);
  } finally {
    state.nodeInfoSaving = false;
    elements.nodeInfoSubmit.disabled = false;
  }
});

elements.mobileSheetClose.addEventListener("click", closeMobileSheet);
elements.mobileSheet.addEventListener("click", (event) => {
  if (event.target === elements.mobileSheet) closeMobileSheet();
});
elements.mobileSheet.addEventListener("close", () => {
  elements.mobileSheetContent.replaceChildren();
  if (!nodeDetailPathKey()) state.selectedNodeKey = null;
  if (!state.packetFocus) state.selectedPacketHash = null;
  scheduleLiveUrlSync();
});
mobileSheetQuery.addEventListener("change", (event) => {
  if (!event.matches) closeMobileSheet();
});

elements.qrClose.addEventListener("click", () => elements.qrDialog.close());
elements.qrDialog.addEventListener("click", (event) => {
  if (event.target === elements.qrDialog) elements.qrDialog.close();
});
elements.profileQrClose.addEventListener("click", () => elements.profileQrDialog.close());
elements.profileQrDialog.addEventListener("click", (event) => {
  if (event.target === elements.profileQrDialog) elements.profileQrDialog.close();
});
elements.profileQrDownload.addEventListener("click", () => {
  const key = elements.profileQrDownload.dataset.key || "repeater";
  const link = document.createElement("a");
  link.download = `meshcore-profile-${key.slice(0, 8)}.png`;
  link.href = elements.profileQrCanvas.toDataURL("image/png");
  link.click();
});

createFeedbackController({ elements, getJson, postJson, formatNodeDate });
companionTraceController = createCompanionTraceController({
  allNodes: () => [...state.nodeByKey.values()],
  // TRACE payloads contain the planned route, not necessarily observed hops.
  neighbors: () => buildNeighborIndex([
    ...routeStore.history,
    ...routeStore.liveByVersion.values(),
    ...playbackVisibleRoutes(),
  ].filter((route) => Number(route.packetType) !== 9)),
  elements,
  onPathChange: renderCompanionTrace,
});

document.addEventListener("visibilitychange", updateRouteAnimation);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  void checkServerBuild();
  restoreMapAfterResume();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) restoreMapAfterResume();
});
window.addEventListener("focus", restoreMapAfterResume);
window.addEventListener("online", () => {
  void checkServerBuild();
  restoreMapAfterResume();
});

function restoreMapAfterResume() {
  if (document.hidden) return;
  map.invalidateSize(false);
  refreshNodeState();
  applyNodeFilterRouteVisibility();
  requestAnimationFrame(() => {
    if (document.hidden) return;
    map.invalidateSize(false);
    applyRouteVisibility();
  });
}

if (PREVIEW_MODE) {
  previewShell = createPreviewShell({
    doc: document,
    mobileQuery: mobileSheetQuery,
    initialWindowMs: state.routeWindowMs,
    onSelectWindow: (windowMs) => void setRouteWindow(windowMs),
    toggleHud,
    setActivityVisible,
    closeContext: closePreviewContext,
  });
  previewShell.mount();
  historyPlayback = createHistoryPlaybackController({
    getJson,
    now: nowMs,
    loadChunk: loadHistoryPlaybackChunk,
    onBegin: beginHistoryPlayback,
    onApplyChunk: mergeHistoryPlaybackRoutes,
    onRender: renderHistoryPlayback,
    onDeactivate: deactivateHistoryPlayback,
    onExit: () => void setRouteWindow(state.routeWindowMs),
  });
  if (feedState.mode === "live") syncFeedModeUi();
}

const BASE_LAYER_KEYS = ["osm", "vector", "winter", "topo", "sat", "dark"];

function applyViewStateFromLocation() {
  const view = parseViewParams(new URLSearchParams(location.search));
  applyingViewUrl = true;
  try {
    state.animationMode = view.anim;
    state.allowedRoles = new Set(view.roles == null ? ALL_NODE_ROLES : view.roles);
    for (const input of elements.roleToggles) {
      input.checked = state.allowedRoles.has(input.id.replace("role-toggle-", ""));
    }
    state.allowedHashBytes = new Set(view.sizes == null ? [2, 3] : view.sizes);
    for (const input of elements.sizeToggles) {
      input.checked = state.allowedHashBytes.has(Number(input.id.replace("size-toggle-", "")));
    }
    const flag = (value, fallback) => value == null ? fallback : value;
    state.showOtherPacketTypes = flag(view.other, settings.flag(settingKeys.otherTypes));
    elements.otherTypesToggle.checked = state.showOtherPacketTypes;
    state.showNodeLabels = flag(view.labels, settings.flag(settingKeys.showLabels));
    elements.nodeLabelsToggle.checked = state.showNodeLabels;
    state.hideRoutes = flag(view.hide, settings.flag(settingKeys.hideRoutes));
    elements.hideRoutesToggle.checked = state.hideRoutes;
    state.animationEnabled = flag(view.animate, settings.flag(settingKeys.animateRoutes, true));
    elements.animationToggle.checked = state.animationEnabled;
    state.routeEraseEnabled = flag(view.erase, settings.flag(settingKeys.eraseRoutes));
    elements.routeEraseToggle.checked = state.routeEraseEnabled;
    elements.routeEraseToggle.disabled = !state.animationEnabled;
    state.photosOnly = flag(view.photos, false);
    elements.photosOnlyToggle.checked = state.photosOnly;
    state.healthOnly = flag(view.health, false);
    elements.healthOnlyToggle.checked = state.healthOnly;
    state.healthStatus = HEALTH_STATUS_FILTERS.includes(view.healthStatus) ? view.healthStatus : "all";
    elements.healthStatusSelect.value = state.healthStatus;
    elements.healthStatusBlock.hidden = !state.healthOnly;
    state.showHealthValues = flag(view.healthValues, settings.flag(settingKeys.showHealth, true));
    elements.healthValuesToggle.checked = state.showHealthValues;
    state.healthValueMode = view.healthValue || "temperature";
    elements.healthValueMode.value = state.healthValueMode;
    elements.healthValueModeWrap.hidden = !state.showHealthValues;
    state.inactiveOnly = flag(view.inactive, false);
    elements.inactiveOnlyToggle.checked = state.inactiveOnly;
    state.showObservers = flag(view.observers, true);
    elements.observersToggle.checked = state.showObservers;
    state.watchedOnly = flag(view.watched, false);
    elements.watchedOnlyToggle.checked = state.watchedOnly;

    if (view.retention != null) {
      const retentionMs = Math.round(view.retention) * 1000;
      if (ROUTE_RETENTION_OPTIONS.includes(retentionMs)) {
        state.retentionMs = retentionMs;
        routeStore.retentionMs = retentionMs;
        elements.routeRetention.value = String(retentionMs);
      }
    }
    if (view.lat != null && view.lon != null
      && view.lat >= -90 && view.lat <= 90 && view.lon >= -180 && view.lon <= 180) {
      const zoom = Math.max(6, Math.min(MAX_MAP_ZOOM, view.z == null ? map.getZoom() : view.z));
      map.setView([view.lat, view.lon], zoom, { animate: false });
    }
    const winter = basemapManager.getWinterOptions();
    const restoreWinter = () => {
      if (view.base !== "winter" || (view.winterRelief == null && view.winterContours == null)) return;
      const next = {
        relief: view.winterRelief == null ? winter.relief : view.winterRelief,
        contours: view.winterContours == null ? winter.contours : view.winterContours,
      };
      if (next.relief !== winter.relief || next.contours !== winter.contours) {
        void basemapManager.updateWinterOptions(next, { persist: false }).catch((error) => {
          console.error("Vrstvy Zimní mapy z adresy se nepodařilo obnovit", error);
        });
      }
    };
    if (view.base && BASE_LAYER_KEYS.includes(view.base) && basemapManager.getActiveKey() !== view.base) {
      void basemapManager.setBaseLayer(view.base, { persist: false }).then(restoreWinter).catch((error) => {
        console.error("Podklad mapy z adresy se nepodařilo obnovit", error);
      });
    } else {
      restoreWinter();
    }

    void setObserversVisible(state.showObservers).catch(() => {});
    if (state.photosOnly) {
      void loadPhotoNodes().then(() => {
        if (state.photosOnly) {
          applyNodeFilterRouteVisibility();
          refreshNodeState();
        }
      }).catch(() => {});
    }
    applyNodeFilterRouteVisibility();
    clearCachedRoutes();
    if (state.selectedRouteId && !isRouteVisible(state.selectedRoutePacketType, state.selectedRouteHashBytes, state)) {
      clearSelectedRoute();
    }
    const targetWindowMs = view.windowMs ?? 0;
    if (targetWindowMs !== state.routeWindowMs) {
      void setRouteWindow(targetWindowMs);
      refreshNodeState();
    } else if (state.routeWindowMs !== 0) {
      renderArchive();
      refreshNodeState();
    } else {
      syncRoutePresentation();
      refreshNodeState();
    }
    if (activityMapLayer && activityMapLayer.getMode() !== view.activity) {
      activityMapLayer.activateMode(view.activity);
    }
    searchController?.setQuery(view.query);
    if (view.packet) {
      if (state.packetFocus?.hash !== view.packet && state.selectedPacketHash !== view.packet) {
        void openPacketByHash(view.packet, { showOnMap: true });
      }
    } else if (state.packetFocus || state.selectedPacketHash) {
      if (state.packetFocus) exitPacketFocus();
      state.selectedPacketHash = null;
    }
  } finally {
    applyingViewUrl = false;
  }
  return view;
}

function syncSelectedNodeFromUrl(nodeValue) {
  if (nodeDetailPathKey()) return;
  const key = normalizeNodeKey(nodeValue);
  if (!key) {
    if (!state.selectedNodeKey) return;
    state.selectedNodeKey = null;
    if (map.getContainer().querySelector(".node-popup-card")) map.closePopup();
    return;
  }
  if (state.selectedNodeKey === key) return;
  const entry = findNodeEntry(key);
  if (!entry) return;
  revealNodeMarker(entry);
  openNodeEntry(entry);
}

window.addEventListener("popstate", () => {
  syncNodeDetailFromLocation();
  const view = applyViewStateFromLocation();
  syncSelectedNodeFromUrl(view.node);
});
map.on("moveend zoomend", scheduleLiveUrlSync);

const initialWindow = parseRouteWindowParam(INITIAL_PARAMS.get("window"));
if (initialWindow != null && initialWindow !== 0) void setRouteWindow(initialWindow);
if (INITIAL_PARAMS.get("photos") === "1") {
  void loadPhotoNodes().then(() => refreshNodeState()).catch(() => {});
}
if (INITIAL_PARAMS.get("observers") === "1") {
  void setObserversVisible(true).catch(() => {});
}
const initialLosLink = parseLosLink();

async function start() {
  console.info(`Route animation mode: ${state.animationMode}`);
  void checkServerBuild();
  restoreRouteCache();
  if (IS_BETA && import.meta.env.VITE_MARKER_PREVIEW === "1"
    && INITIAL_PARAMS.get("markerRenderer") === "maplibre") {
    void import("./maplibre-marker-preview.js").then(({ createMapLibreMarkerPreview }) => {
      mapLibreMarkerPreview = createMapLibreMarkerPreview({
        getMap: () => basemapManager.getMaplibreMap(),
        onClusterZoom: ({ lat, lon, zoom }) => {
          map.setView([lat, lon], Math.min(MAX_MAP_ZOOM, Math.max(map.getZoom() + 1, zoom)), { animate: true });
        },
      });
      syncWebGLMarkers();
      setInterval(refreshWebGLMarkers, 250);
    });
  }
  if (IS_BETA && INITIAL_PARAMS.get("routeRenderer") === "maplibre") {
    void import("./maplibre-route-preview.js").then(({ createMapLibreRoutePreview }) => {
      mapLibreRoutePreview = createMapLibreRoutePreview({
        getMap: () => basemapManager.getMaplibreMap(),
        snrColor,
        openRouteDetail,
      });
      setInterval(() => {
        const archive = state.routeWindowMs !== 0;
        const ready = mapLibreRoutePreview.update(map.hasLayer(routeLayer) ? previewRoutes : [], {
          archive,
          erase: !archive && liveRouteErasureEnabled(),
          animate: !archive && state.animationEnabled,
        });
        if (archive && !state.archiveLinkMode) {
          const hasLeafletRoutes = state.archiveRendered.size > 0;
          if ((ready && hasLeafletRoutes) || (!ready && !hasLeafletRoutes && previewRoutes.length)) {
            updateArchiveLayers(previewRoutes);
          }
        }
      }, 250);
    });
  }
  connectPacketStream();
  const snapshotPromise = loadRecentPackets();
  const nodesPromise = loadNodes();
  void loadPhotoNodes();
  void loadObservers();
  void loadStats();
  setInterval(() => loadBaseData().catch((error) => console.error("Obnova dat selhala", error)), BASE_DATA_REFRESH_MS);
  setInterval(() => loadObservers(true), OBSERVER_REFRESH_MS);
  setInterval(checkServerBuild, BUILD_CHECK_MS);
  setInterval(refreshNodeState, 60_000);
  setInterval(syncRoutePresentation, 1_000);
  setInterval(updatePacketAge, 1_000);
  setInterval(watchPacketStream, 30_000);
  setInterval(rebuildNeighborIndex, 5_000);
  setInterval(() => {
    if (state.routeWindowMs !== 0 && !state.archiveLoading && !state.playbackActive) {
      void loadArchiveWindow(state.routeWindowMs, ++state.windowRequestId)
        .catch((error) => console.error("Obnova historie selhala", error));
    }
  }, ARCHIVE_REFRESH_MS);
  updateRouteAnimation();
  const nodesLoaded = await nodesPromise;
  const snapshot = await snapshotPromise;
  await releasePendingPackets(snapshot);
  void loadRouteHistory();
  if (!nodesLoaded) {
    setDataFreshness(true);
    elements.dataStale.title = t("connection.nodesFailed");
  }
  if (initialLosLink) initSharedLos(initialLosLink);
  if (INITIAL_PARAMS.get("gallery") === "1") {
    const galleryNode = String(INITIAL_PARAMS.get("galleryNode") || "").toLowerCase();
    photoGallery.open(/^[0-9a-f]{64}$/.test(galleryNode) ? { nodeKey: galleryNode } : {});
  }
  if (INITIAL_PACKET_HASH) await openPacketByHash(INITIAL_PACKET_HASH);
  liveUrlReady = true;
  scheduleLiveUrlSync();
}

start();

if (perf.enabled) {
  window.__perf = perf;
  const perfLoop = (timestamp) => {
    perf.frame(timestamp);
    requestAnimationFrame(perfLoop);
  };
  requestAnimationFrame(perfLoop);
}
