import { escapeHtml } from "../html.mjs";
import { routeSegmentSnr } from "./route-snr.js";
import { createRouteErasePlan } from "./route-animation.js";

export function routeSegments(points) {
  const segments = [];
  let current = [];
  for (const point of points) {
    if (point.breakBefore && current.length) {
      segments.push(current);
      current = [];
    }
    const last = current.at(-1);
    if (!last || last[0] !== point.lat || last[1] !== point.lon) current.push([point.lat, point.lon]);
  }
  if (current.length) segments.push(current);
  return segments.filter((segment) => segment.length >= 2);
}

export function createRouteRenderer({
  L, state, routeLayer, routeRenderer, routeSvgRenderer, liveRouteErasureEnabled,
  updateRouteErasure, snrColor, openRouteDetail, formatHops, t,
}) {
  return function renderRoute(route, { archive = false } = {}) {
    const segments = routeSegments(route.points);
    if (!segments.length) return null;
    const group = L.layerGroup().addTo(routeLayer);
    const useSvg = state.animationMode === "svg";
    const layerRenderer = useSvg ? routeSvgRenderer : routeRenderer;
    const lineClass = useSvg && !archive ? "route-svg-path" : undefined;
    const weight = archive ? 2.5 : 4;
    const opacity = archive ? 0.42 : 1;
    const dashArray = archive ? "4 8" : "6 10";
    const erases = !archive && liveRouteErasureEnabled();
    // Keep the dash origin independent of viewport clipping and path simplification.
    const trimOptions = erases ? { noClip: true, smoothFactor: 0 } : {};
    const snrValues = route.snrValues || [];
    const lines = [];
    const breakMarkers = [];
    const traceWithSnr = Number(route.packetType) === 9 && snrValues.length > 0;

    if (traceWithSnr) {
      for (let index = 1; index < route.points.length; index += 1) {
        const previous = route.points[index - 1];
        const point = route.points[index];
        if (point.breakBefore) {
          if (!archive) {
            const marker = L.marker(
              [(previous.lat + point.lat) / 2, (previous.lon + point.lon) / 2],
              {
                icon: L.divIcon({
                  className: "route-break-marker",
                  html: "?",
                  iconAnchor: [8, 8],
                  iconSize: [16, 16],
                }),
              },
            ).bindTooltip(t("route.breakUnknown"), {
              className: "node-tooltip",
              direction: "top",
            }).addTo(group);
            breakMarkers.push(marker);
          }
          continue;
        }
        const snr = routeSegmentSnr(route, point, index);
        lines.push(L.polyline([[previous.lat, previous.lon], [point.lat, point.lon]], {
          ...trimOptions,
          renderer: layerRenderer,
          color: snr != null ? snrColor(snr) : route.color,
          className: lineClass,
          dashArray,
          lineCap: "round",
          lineJoin: "round",
          opacity,
          weight,
        }).addTo(group));
      }
    } else {
      for (const segment of segments) {
        lines.push(L.polyline(segment, {
          ...trimOptions,
          renderer: layerRenderer,
          color: route.color,
          className: lineClass,
          dashArray,
          lineCap: "round",
          lineJoin: "round",
          opacity,
          weight,
        }).addTo(group));
      }
      if (!archive) {
        for (let index = 1; index < route.points.length; index += 1) {
          const previous = route.points[index - 1];
          const point = route.points[index];
          if (!point.breakBefore) continue;
          const marker = L.marker(
            [(previous.lat + point.lat) / 2, (previous.lon + point.lon) / 2],
            {
              icon: L.divIcon({
                className: "route-break-marker",
                html: "?",
                iconAnchor: [8, 8],
                iconSize: [16, 16],
              }),
            },
          ).bindTooltip(t("route.breakUnknown"), {
            className: "node-tooltip",
            direction: "top",
          }).addTo(group);
          breakMarkers.push(marker);
        }
      }
    }

    if (useSvg && !archive) {
      for (const line of lines) {
        const element = typeof line.getElement === "function" ? line.getElement() : null;
        if (!element) continue;
        element.style.strokeDasharray = dashArray;
        element.style.animation = state.animationEnabled ? "route-dash 1s linear infinite" : "none";
      }
    }

    const lastPoint = route.points.at(-1);
    const endpoint = L.circleMarker([lastPoint.lat, lastPoint.lon], {
      renderer: layerRenderer,
      color: "#ffffff",
      fillColor: route.color,
      fillOpacity: 1,
      radius: archive ? 4 : 6,
      weight: 2,
    }).addTo(group);

    const snrText = snrValues.length ? ` · SNR ${snrValues.map((value) => value == null ? "—" : value.toFixed(1)).join(" / ")} dB` : "";
    const scopeText = route.scope?.trim() ? ` · ${escapeHtml(route.scope.trim())}` : "";
    lines[0].bindTooltip(`${escapeHtml(route.typeLabel)} · ${formatHops(route.points.length - 1)} · ${route.hashBytes}B${scopeText}${snrText}`, {
      sticky: true,
      className: "route-tooltip",
    });

    const openDetail = (event) => {
      if (state.losMode) return;
      L.DomEvent.stopPropagation(event);
      openRouteDetail(route, event.latlng);
    };
    for (const line of lines) line.on("click", openDetail);
    for (const marker of breakMarkers) marker.on("click", openDetail);
    endpoint.on("click", openDetail);

    const rendered = { endpoint, group, line: lines[0], lines, versionId: route.versionId };
    if (erases) {
      rendered.erasure = {
        ...createRouteErasePlan(lines.map((line) => line.getLatLngs().map(({ lat, lng }) => [lat, lng]))),
        shownAt: route.shownAt,
        firstVisible: 0,
        removedHops: 0,
      };
      updateRouteErasure(rendered, performance.now());
    }
    return rendered;
  };
}
