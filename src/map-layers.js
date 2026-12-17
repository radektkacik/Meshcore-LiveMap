export function createMapLayers({ L, map, perf }) {
  const nodeLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const companionTraceLayer = L.layerGroup().addTo(map);
  const observerLayer = L.layerGroup();
  const selectedRouteLayer = L.layerGroup().addTo(map);
  const neighborLayer = L.layerGroup();

  map.createPane("snrLabelPane");
  const snrLabelPane = map.getPane("snrLabelPane");
  if (snrLabelPane?.style) {
    snrLabelPane.style.zIndex = "450";
    snrLabelPane.style.pointerEvents = "none";
  }
  // Observer rings stay above routes but below the regular node markers.
  map.createPane("observerPane");
  const observerPane = map.getPane("observerPane");
  if (observerPane?.style) observerPane.style.zIndex = "590";
  // Telemetry activity circles must stay visible above node markers.
  map.createPane("activityMapPane");
  const activityMapPane = map.getPane("activityMapPane");
  if (activityMapPane?.style) activityMapPane.style.zIndex = "610";
  const snrLabelLayer = L.layerGroup().addTo(map);
  const nodeLabelLayer = L.layerGroup().addTo(map);
  const healthLayer = L.layerGroup().addTo(map);

  const routeRenderer = L.canvas({ padding: 0.3, tolerance: 8 });
  const routeSvgRenderer = L.svg({ padding: 0.3 });
  if (perf) {
    const redraw = routeRenderer._redraw.bind(routeRenderer);
    routeRenderer._redraw = () => perf.measure("canvas", redraw);
  }
  routeRenderer._dashOffset = 0;
  routeRenderer._fillStroke = function fillStroke(ctx, layer) {
    ctx.lineDashOffset = layer.options.dashArray ? this._dashOffset + (layer.options.routeTrimOffset ?? 0) : 0;
    L.Canvas.prototype._fillStroke.call(this, ctx, layer);
  };
  const canvasFillStroke = L.Canvas.prototype._fillStroke;
  L.Canvas.prototype._fillStroke = function fillStroke(ctx, layer) {
    if (layer.options?.webglHitOnly && map.getContainer().classList.contains("webgl-markers-active")) return;
    canvasFillStroke.call(this, ctx, layer);
  };

  function setLayerVisible(layer, visible) {
    if (visible) {
      if (!map.hasLayer(layer)) layer.addTo(map);
    } else if (map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  }

  return {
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
    setRouteLayerVisible: visible => setLayerVisible(routeLayer, visible),
    setSelectedRouteLayerVisible: visible => setLayerVisible(selectedRouteLayer, visible),
    setObserverLayerVisible: visible => {
      setLayerVisible(observerLayer, visible);
      map.getContainer().classList.toggle("observers-visible", visible);
    },
    setNeighborLayerVisible: visible => setLayerVisible(neighborLayer, visible),
  };
}
