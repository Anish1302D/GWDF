import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { ArrowLeft, Layers } from "lucide-react";

const RISK_COLORS = {
  Safe: "#16A34A",
  Watch: "#D97706",
  Critical: "#DC2626",
  "Insufficient Data": "#9CA3AF",
};

function colorForDepth(depth) {
  if (depth == null) return "#9CA3AF";
  if (depth < 5.0) return "#0EA5E9";
  if (depth < 10.0) return "#16A34A";
  if (depth < 18.0) return "#D97706";
  return "#DC2626";
}

function colorForTrend(trend) {
  if (trend == null) return "#9CA3AF";
  if (trend <= -0.15) return "#0284C7"; // Recovering water table
  if (trend <= 0.15) return "#16A34A"; // Stable
  if (trend <= 0.60) return "#D97706"; // Moderate decline
  return "#DC2626"; // Rapid depletion (> +0.6 m/yr)
}

export default function MapView({
  mode, // "india" | "state"
  indiaStatesGeoJson,
  statesSummary,
  stateBlocksGeoJson,
  blocks,
  selectedStateCode,
  selectedBlockId,
  onSelectState,
  onSelectBlock,
  t,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const geoLayerRef = useRef(null);
  const prevStateRef = useRef(null);
  const [layerMode, setLayerMode] = useState("risk"); // "risk" | "depth" | "trend"

  const stateLookup = useMemo(() => {
    const m = new Map();
    for (const s of statesSummary || []) {
      m.set(s.state_code, s);
    }
    return m;
  }, [statesSummary]);

  const blockLookup = useMemo(() => {
    const map = new Map();
    for (const b of blocks || []) {
      map.set(b.block_id, b);
    }
    return map;
  }, [blocks]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [22.3, 79.2],
      zoom: 5,
      minZoom: 4,
      maxZoom: 12,
      scrollWheelZoom: true,
    });

    const maptilerKey = (import.meta.env.VITE_MAPTILER_KEY || "").trim();
    const mtAttr =
      '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

    const lightCanvas = maptilerKey
      ? L.tileLayer(
          `https://api.maptiler.com/maps/dataviz-light/256/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(maptilerKey)}`,
          { attribution: mtAttr, maxZoom: 19 }
        )
      : L.layerGroup([
          L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
            { attribution: "Tiles &copy; Esri", maxZoom: 16 }
          ),
          L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
            { maxZoom: 16 }
          ),
        ]);

    const osmStreets = maptilerKey
      ? L.tileLayer(
          `https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(maptilerKey)}`,
          { attribution: mtAttr, maxZoom: 19 }
        )
      : L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19,
        });

    const terrainTopo = maptilerKey
      ? L.tileLayer(
          `https://api.maptiler.com/maps/topo-v2/256/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(maptilerKey)}`,
          { attribution: mtAttr, maxZoom: 18 }
        )
      : L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
          { attribution: "Tiles &copy; Esri", maxZoom: 18 }
        );

    lightCanvas.addTo(map);
    L.control
      .layers(
        {
          "Light Canvas": lightCanvas,
          "Towns & Roads": osmStreets,
          "Topographic / Terrain": terrainTopo,
        },
        null,
        { position: "topright" }
      )
      .addTo(map);

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Render All-India States layer OR State Blocks layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (geoLayerRef.current) {
      geoLayerRef.current.remove();
      geoLayerRef.current = null;
    }

    if (mode === "india") {
      if (!indiaStatesGeoJson) return;
      const layer = L.geoJSON(indiaStatesGeoJson, {
        style: (feature) => {
          const sc = feature?.properties?.state_code;
          const info = stateLookup.get(sc);
          let fill = RISK_COLORS[info?.risk_class || "Insufficient Data"];
          if (layerMode === "depth") {
            fill = colorForDepth(info?.mean_predicted_depth_mbgl);
          } else if (layerMode === "trend") {
            fill = colorForTrend(info?.mean_trend_5yr);
          }
          return {
            fillColor: fill,
            fillOpacity: 0.68,
            color: "#FFFFFF",
            weight: 1.2,
          };
        },
        onEachFeature: (feature, featLayer) => {
          const sc = feature?.properties?.state_code;
          const sName = feature?.properties?.state || sc;
          const info = stateLookup.get(sc);
          const rc = info?.risk_class || "Insufficient Data";
          const rcLabel = t.riskClasses?.[rc] || rc;
          const critLabel = t.map?.tooltipCrit || "Critical";
          const watchLabel = t.map?.tooltipWatch || "Watch";
          const noDataLabel = t.map?.tooltipNoData || "No data";
          const unitMbgl = t.map?.unitMbgl || "m bgl";
          const unitMPerYr = t.map?.unitMPerYr || "m/yr";
          const critTxt = info ? `${critLabel}: ${info.critical} · ${watchLabel}: ${info.watch}` : noDataLabel;
          const meanTxt =
            info?.mean_predicted_depth_mbgl != null
              ? `${t.map?.tooltipMeanForecast || "Mean Forecast"}: ${info.mean_predicted_depth_mbgl.toFixed(1)} ${unitMbgl}`
              : "";
          const trTxt =
            info?.mean_trend_5yr != null
              ? ` · ${t.map?.tooltipVelocity || "5-Yr Velocity"}: ${info.mean_trend_5yr > 0 ? "+" : ""}${info.mean_trend_5yr.toFixed(2)} ${unitMPerYr}`
              : "";
          const exploreHint = t.map?.tooltipExplore || "Click to explore blocks →";
          featLayer.bindTooltip(
            `<strong>${sName}</strong> (${sc})<br/>${rcLabel} · ${critTxt}<br/>${meanTxt}${trTxt}<br/><em>${exploreHint}</em>`,
            { sticky: true, direction: "top" }
          );
          featLayer.on("click", () => {
            onSelectState(sc);
          });
        },
      }).addTo(map);

      geoLayerRef.current = layer;
      if (prevStateRef.current !== "ALL") {
        map.setView([22.5, 79.5], 5);
        prevStateRef.current = "ALL";
      }
      return;
    }

    if (!stateBlocksGeoJson) return;
    const layer = L.geoJSON(stateBlocksGeoJson, {
      style: (feature) => {
        const bid = feature?.properties?.block_id;
        const info = blockLookup.get(bid);
        const rc = info?.risk_class || "Insufficient Data";
        let fill = RISK_COLORS[rc] || RISK_COLORS["Insufficient Data"];
        if (layerMode === "depth") {
          fill = colorForDepth(info?.predicted_depth_mbgl);
        } else if (layerMode === "trend") {
          fill = colorForTrend(info?.depth_trend_5yr);
        }
        const isSelected = bid === selectedBlockId;
        return {
          fillColor: fill,
          fillOpacity: isSelected ? 0.88 : 0.68,
          color: isSelected ? "#0F172A" : "#FFFFFF",
          weight: isSelected ? 2.5 : 0.65,
        };
      },
      onEachFeature: (feature, featLayer) => {
        const bid = feature?.properties?.block_id;
        const info = blockLookup.get(bid);
        const bName = feature?.properties?.block_name || bid;
        const dName = feature?.properties?.district || "";
        const rc = info?.risk_class || "Insufficient Data";
        const unitMbgl = t.map?.unitMbgl || "m bgl";
        const unitMPerYr = t.map?.unitMPerYr || "m/yr";
        const predTxt =
          info?.predicted_depth_mbgl != null
            ? `${info.predicted_depth_mbgl.toFixed(1)} ${unitMbgl}`
            : t.compare?.na || "N/A";
        const trTxt =
          info?.depth_trend_5yr != null
            ? ` · ${t.map?.tooltipFiveYr || "5-Yr"}: ${info.depth_trend_5yr > 0 ? "+" : ""}${info.depth_trend_5yr.toFixed(2)} ${unitMPerYr}`
            : "";
        const riskLabel = t.riskClasses?.[rc] || rc;

        featLayer.bindTooltip(
          `<strong>${bName}</strong> (${dName})<br/>${riskLabel} · ${predTxt}${trTxt}`,
          { sticky: true, direction: "top" }
        );
        featLayer.on("click", () => {
          onSelectBlock(bid);
        });
      },
    }).addTo(map);

    geoLayerRef.current = layer;

    if (prevStateRef.current !== selectedStateCode) {
      const bounds = layer.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [16, 16], maxZoom: 9 });
      }
      prevStateRef.current = selectedStateCode;
    }

    layer.eachLayer((subLayer) => {
      if (subLayer?.feature?.properties?.block_id === selectedBlockId) {
        subLayer.bringToFront();
      }
    });
  }, [
    mode,
    layerMode,
    indiaStatesGeoJson,
    statesSummary,
    stateLookup,
    stateBlocksGeoJson,
    blockLookup,
    selectedStateCode,
    selectedBlockId,
    onSelectState,
    onSelectBlock,
    t,
  ]);

  return (
    <div className="map-card card">
      <div className="map-Floating-bar">
        {mode === "state" ? (
          <button
            type="button"
            className="map-back-pill"
            onClick={() => onSelectState("ALL")}
          >
            <ArrowLeft size={14} />
            <span>{t.map?.allIndiaMap || "All-India Map"}</span>
          </button>
        ) : (
          <span className="map-hint-pill">
            {t.map?.clickStateHint || "🇮🇳 Click any Indian State to drill into Block / Tehsil forecasts"}
          </span>
        )}

        <div className="map-mode-pills" role="group" aria-label={t.map?.layerAria || "Map coloring layer"}>
          <Layers size={14} className="accent-icon" />
          {[
            { id: "risk", label: t.map?.modeRisk || "Risk Class" },
            { id: "depth", label: t.map?.modeDepth || "Depth (m)" },
            { id: "trend", label: t.map?.modeTrend || "5-Yr Trend" },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              className={`map-mode-btn ${layerMode === m.id ? "active" : ""}`}
              onClick={() => setLayerMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        className="leaflet-map-container"
        aria-label={t.map?.mapAria || "India groundwater risk map"}
      />

      {layerMode === "risk" && (
        <div className="map-legend" role="region" aria-label={t.map?.legendRiskAria || "Risk legend"}>
          {["Critical", "Watch", "Safe", "Insufficient Data"].map((rc) => (
            <div key={rc} className="legend-item">
              <span
                className="legend-swatch"
                style={{ backgroundColor: RISK_COLORS[rc] }}
                aria-hidden="true"
              />
              <span>{t.riskClasses?.[rc] || rc}</span>
            </div>
          ))}
        </div>
      )}

      {layerMode === "depth" && (
        <div className="map-legend" role="region" aria-label={t.map?.legendDepthAria || "Predicted depth legend"}>
          {[
            { c: "#0EA5E9", l: t.map?.depthShallow || "< 5 m (Shallow)" },
            { c: "#16A34A", l: t.map?.depthModerate || "5 – 10 m" },
            { c: "#D97706", l: t.map?.depthDeep || "10 – 18 m" },
            { c: "#DC2626", l: t.map?.depthVeryDeep || "> 18 m (Deep)" },
            { c: "#9CA3AF", l: t.map?.depthNoData || "No Data" },
          ].map((it) => (
            <div key={it.l} className="legend-item">
              <span className="legend-swatch" style={{ backgroundColor: it.c }} />
              <span>{it.l}</span>
            </div>
          ))}
        </div>
      )}

      {layerMode === "trend" && (
        <div className="map-legend" role="region" aria-label={t.map?.legendTrendAria || "5-year trend legend"}>
          {[
            { c: "#0284C7", l: t.map?.trendRecovering || "Recovering (≤ -0.15 m/yr)" },
            { c: "#16A34A", l: t.map?.trendStable || "Stable (±0.15 m/yr)" },
            { c: "#D97706", l: t.map?.trendDeclining || "Declining (+0.15 to +0.6 m/yr)" },
            { c: "#DC2626", l: t.map?.trendRapid || "Rapid Drop (> +0.6 m/yr)" },
          ].map((it) => (
            <div key={it.l} className="legend-item">
              <span className="legend-swatch" style={{ backgroundColor: it.c }} />
              <span>{it.l}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
