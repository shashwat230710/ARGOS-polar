import React, { useCallback, useEffect, useRef, useState, useMemo } from "react";
import "ol/ol.css";
import Map from "ol/Map";
import View from "ol/View";
import ImageLayer from "ol/layer/Image";
import VectorLayer from "ol/layer/Vector";
import ImageStatic from "ol/source/ImageStatic";
import VectorSource from "ol/source/Vector";
import GeoJSON from "ol/format/GeoJSON";
import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import Point from "ol/geom/Point";
import Polygon from "ol/geom/Polygon";
import { Style, Stroke, Fill, Circle as CircleStyle, Text as TextStyle } from "ol/style";
import proj4 from "proj4";
import { register } from "ol/proj/proj4";
import Projection from "ol/proj/Projection";

import { getJSON, unpack, sliceLead, apiUrl } from "./api.js";
import { paintGrid } from "./colormap.js";
import Map3DView from "./Map3DView.jsx";
import LandingPage from "./LandingPage.jsx";
import ArgosLogo from "./ArgosLogo.jsx";
import Week2DetectionDrawer from "./components/Week2DetectionDrawer.jsx";
import Week3RoutingDrawer from "./components/Week3RoutingDrawer.jsx";
import MvpReleaseDrawer from "./components/MvpReleaseDrawer.jsx";
import Week67Drawer from "./components/Week67Drawer.jsx";
import Week8RoutingDrawer from "./components/Week8RoutingDrawer.jsx";
import Week9ProductDrawer from "./components/Week9ProductDrawer.jsx";
import Week10DashboardDrawer from "./components/Week10DashboardDrawer.jsx";
import Week11ValidationDrawer from "./components/Week11ValidationDrawer.jsx";
import Week12ReleaseDrawer from "./components/Week12ReleaseDrawer.jsx";
import GoogleMapsPolarView from "./components/GoogleMapsPolarView";
import PolarVideoStudioDrawer from "./components/PolarVideoStudioDrawer";
import { UI_TRANSLATIONS } from "./lib/i18n";
import {
  VESSEL_PRESETS,
  computeRouteFuelAndSafety,
  computePolarRiskFields,
  buildWeatherEffectOverlays,
  getAdaptiveH3Resolution,
  buildAdaptiveH3Grid,
} from "./polarRiskAndH3.js";
import {
  getCanvasRenderProfile,
  simplifyPolyline2D,
  simplifyPolygonRing2D,
  simplifyGeoJsonIceShelves,
  getZoomSimplificationBucket,
} from "./lib/canvasPerfOptimizer";
import {
  buildEcdisNavigationGeoJson,
  formatEcdisFilename,
} from "./lib/ecdisGeoJsonExporter";

const EPSG_3412 =
  "+proj=stere +lat_0=-90 +lat_ts=-70 +lon_0=0 +x_0=0 +y_0=0 +a=6378273 +b=6356889.449 +units=m +no_defs";
proj4.defs("EPSG:3412", EPSG_3412);
register(proj4);

// Cached module-level OpenLayers Style singletons (eliminates per-frame GC churn on mobile canvas pan/zoom)
const LAND_GEOJSON_FORMAT = new GeoJSON({
  dataProjection: "EPSG:3412",
  featureProjection: "EPSG:3412",
});
const ICE_SHELF_POLY_STYLE = new Style({
  fill: new Fill({ color: "rgba(56, 189, 248, 0.16)" }),
  stroke: new Stroke({
    color: "rgba(125, 211, 252, 0.65)",
    width: 1.4,
    lineDash: [5, 3],
  }),
});
const LAND_POLY_STYLE = new Style({
  fill: new Fill({ color: "rgba(17, 24, 39, 0.96)" }),
  stroke: new Stroke({ color: "rgba(148, 163, 184, 0.65)", width: 1.4 }),
});
const landLayerStyleFn = (feature) =>
  feature.get("kind") === "iceshelf" ? ICE_SHELF_POLY_STYLE : LAND_POLY_STYLE;

const ICE_EDGE_D0_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(226, 232, 240, 0.55)",
    width: 1.4,
    lineDash: [3, 4],
  }),
});
const ICE_EDGE_PRED_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(56, 189, 248, 0.92)",
    width: 2.0,
    lineDash: [8, 4],
  }),
});
const HEAVY_PACK_PRED_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(244, 63, 94, 0.88)",
    width: 2.2,
    lineDash: [6, 3],
  }),
});
const DRIFT_VEC_EXPAND_STYLE = new Style({
  stroke: new Stroke({ color: "rgba(251, 191, 36, 0.72)", width: 1.35 }),
});
const DRIFT_VEC_RECEDE_STYLE = new Style({
  stroke: new Stroke({ color: "rgba(125, 211, 252, 0.68)", width: 1.35 }),
});
const DEVIATION_POLY_STYLE = new Style({
  fill: new Fill({ color: "rgba(6, 182, 212, 0.10)" }),
  stroke: new Stroke({
    color: "rgba(34, 211, 238, 0.28)",
    width: 1.0,
    lineDash: [4, 4],
  }),
});
const HAZARD_POLY_STYLE = new Style({
  fill: new Fill({ color: "rgba(244, 63, 94, 0.22)" }),
  stroke: new Stroke({
    color: "rgba(251, 113, 133, 0.90)",
    width: 1.8,
    lineDash: [6, 3],
  }),
});
const CLIMATOLOGY_LINE_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(148, 163, 184, 0.82)",
    width: 2.25,
    lineDash: [7, 5],
  }),
});
const HAZARD_LINE_STYLE = new Style({
  stroke: new Stroke({ color: "rgba(244, 63, 94, 0.95)", width: 4.2 }),
});
const ROUTE_HALO_STYLE = new Style({
  stroke: new Stroke({ color: "rgba(6, 182, 212, 0.22)", width: 9.5 }),
});
const ROUTE_OPTIMAL_STYLE = new Style({
  stroke: new Stroke({ color: "#22d3ee", width: 3.4 }),
});
const ROUTE_WAKE_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(16, 185, 129, 0.88)",
    width: 2.8,
    lineDash: [4, 3],
  }),
});
const COURSE_VEC_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(251, 191, 36, 0.85)",
    width: 1.9,
    lineDash: [4, 3],
  }),
});
const COURSE_HEAD_STYLE = new Style({
  stroke: new Stroke({ color: "#fbbf24", width: 2.2 }),
});
const RADAR_RING_STYLE = new Style({
  fill: new Fill({ color: "rgba(163, 230, 53, 0.14)" }),
  stroke: new Stroke({
    color: "rgba(163, 230, 53, 0.88)",
    width: 2.0,
    lineDash: [5, 4],
  }),
});
const CROSSHAIR_TICK_STYLE = new Style({
  stroke: new Stroke({ color: "#bef264", width: 2.6 }),
});
const SHIP_LEADER_STYLE = new Style({
  stroke: new Stroke({ color: "#a3e635", width: 2.8, lineDash: [6, 3] }),
});
const SHIP_WAKE_V_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(34, 211, 238, 0.72)",
    width: 2.2,
    lineDash: [5, 3],
  }),
});
const SHIP_HULL_STYLE = new Style({
  fill: new Fill({ color: "#a3e635" }),
  stroke: new Stroke({ color: "#ecfccb", width: 3.0 }),
});
const ELLIPSE_STYLE_90 = new Style({
  fill: new Fill({ color: "rgba(245, 158, 11, 0.14)" }),
  stroke: new Stroke({ color: "#f59e0b", width: 1.8, lineDash: [5, 4] }),
});
const ELLIPSE_STYLE_75 = new Style({
  fill: new Fill({ color: "rgba(56, 189, 248, 0.18)" }),
  stroke: new Stroke({ color: "#38bdf8", width: 1.3 }),
});
const ELLIPSE_STYLE_50 = new Style({
  fill: new Fill({ color: "rgba(52, 211, 153, 0.24)" }),
  stroke: new Stroke({ color: "#34d399", width: 1.3 }),
});
const MEAN_TRACK_STYLE = new Style({
  stroke: new Stroke({ color: "#22d3ee", width: 2.8 }),
});
const WEEK8_V2_ROUTE_STYLE = new Style({
  stroke: new Stroke({ color: "#38bdf8", width: 3.4 }),
});
const WEEK8_NOGO_STYLE = new Style({
  fill: new Fill({ color: "rgba(239, 68, 68, 0.24)" }),
  stroke: new Stroke({ color: "#ef4444", width: 2, lineDash: [5, 4] }),
});
const WEEK3_BUFFER_STYLE = new Style({
  fill: new Fill({ color: "rgba(239, 68, 68, 0.14)" }),
  stroke: new Stroke({
    color: "rgba(248, 113, 113, 0.78)",
    width: 1.4,
    lineDash: [4, 4],
  }),
});
const PULSE_CHEVRON_STYLE = new Style({
  stroke: new Stroke({
    color: "rgba(165, 243, 252, 0.95)",
    width: 2.5,
  }),
});

function FeatureMapCanvas({ gridPack, landPack, mode = "error", title, subtitle }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    if (!canvasRef.current || !gridPack) return;
    const g = unpack(gridPack);
    const l = landPack ? unpack(landPack) : null;
    if (mode === "normalized") {
      const norm = new Float32Array(g.data.length);
      let maxAbs = 1e-5;
      for (let i = 0; i < g.data.length; i++) {
        const v = Math.abs(g.data[i]);
        if (v > maxAbs) maxAbs = v;
      }
      for (let i = 0; i < g.data.length; i++) {
        norm[i] = (Math.abs(g.data[i]) / maxAbs) * 0.35;
      }
      paintGrid(canvasRef.current, { data: norm, shape: g.shape }, "error", l);
    } else {
      paintGrid(canvasRef.current, g, mode, l);
    }
  }, [gridPack, landPack, mode]);

  return (
    <div className="dss-fmap-card">
      <div className="dss-fmap-head">
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </div>
      <canvas ref={canvasRef} className="dss-fmap-canvas" />
    </div>
  );
}

// Live Ship-Centered Tactical Ice & Avoidance Radar Scope (220 km × 220 km around RV Polar Explorer)
function ShipBridgeScope({
  shipTel,
  fcPath,
  stPath,
  activeSlice,
  extent,
  shape,
  icebergs = [],
  timelineStep = 1,
}) {
  const radarCanvasRef = useRef(null);

  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas || !shipTel || !extent || !shape) return;
    const W_PX = 142;
    const H_PX = 142;
    canvas.width = W_PX;
    canvas.height = H_PX;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#060d18";
    ctx.fillRect(0, 0, W_PX, H_PX);

    const [xmin, ymin, xmax, ymax] = extent;
    const [H, W] = shape;
    const sx = shipTel.x_m;
    const sy = shipTel.y_m;
    const halfSpan = 125000; // ±125 km tactical radar window

    function mapToPx(xm, ym) {
      const px = ((xm - (sx - halfSpan)) / (2 * halfSpan)) * W_PX;
      const py = (((sy + halfSpan) - ym) / (2 * halfSpan)) * H_PX;
      return [px, py];
    }

    // 1. Paint local 25 km sea-ice cells & highlight high-risk ≥40% cells
    const sicData = activeSlice?.slice?.data;
    const landData = activeSlice?.land?.data;
    const cellW = (xmax - xmin) / W;
    const cellH = (ymax - ymin) / H;

    if (sicData) {
      for (let r = 0; r < H; r++) {
        const cy = ymax - (r + 0.5) * cellH;
        if (Math.abs(cy - sy) > halfSpan + cellH) continue;
        for (let c = 0; c < W; c++) {
          const cx = xmin + (c + 0.5) * cellW;
          if (Math.abs(cx - sx) > halfSpan + cellW) continue;
          const idx = r * W + c;
          const [px, py] = mapToPx(cx - cellW / 2, cy + cellH / 2);
          const pw = (cellW / (2 * halfSpan)) * W_PX + 0.6;
          const ph = (cellH / (2 * halfSpan)) * H_PX + 0.6;

          if (landData && landData[idx] > 0.5) {
            ctx.fillStyle = "#1e293b";
            ctx.fillRect(px, py, pw, ph);
            continue;
          }
          const sic = sicData[idx] || 0;
          if (sic >= 0.38) {
            const alpha = Math.min(0.92, 0.35 + sic * 0.65);
            ctx.fillStyle = `rgba(244, 63, 94, ${alpha.toFixed(2)})`;
            ctx.fillRect(px, py, pw, ph);
            ctx.strokeStyle = "rgba(253, 164, 175, 0.55)";
            ctx.lineWidth = 0.7;
            ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
          } else if (sic >= 0.12) {
            const alpha = Math.min(0.82, 0.20 + sic * 0.75);
            ctx.fillStyle = `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
            ctx.fillRect(px, py, pw, ph);
          }
        }
      }
    }

    // 2. Draw Naive Climatology Path in local radar scope (dashed rose)
    if (stPath?.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(251, 113, 133, 0.80)";
      ctx.lineWidth = 1.5;
      stPath.forEach(([xm, ym], i) => {
        const [px, py] = mapToPx(xm, ym);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 3. Draw Optimal Avoidance Path (Wake = Emerald, Forward Path = Cyan)
    if (fcPath?.length > 1) {
      const splitIdx = Math.max(0, Math.min(fcPath.length - 1, shipTel.idx || 0));
      if (splitIdx > 0) {
        ctx.beginPath();
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 2.0;
        for (let i = 0; i <= splitIdx; i++) {
          const [px, py] = mapToPx(fcPath[i][0], fcPath[i][1]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 2.5;
      for (let i = splitIdx; i < fcPath.length; i++) {
        const [px, py] = mapToPx(fcPath[i][0], fcPath[i][1]);
        if (i === splitIdx) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 4. Concentric Radar Range Rings (50 km, 100 km) & Crosshair
    const cx = W_PX / 2;
    const cy = H_PX / 2;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.26)";
    ctx.lineWidth = 0.85;
    for (const rMeters of [50000, 100000]) {
      const rPx = (rMeters / (2 * halfSpan)) * W_PX;
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, H_PX);
    ctx.moveTo(0, cy);
    ctx.lineTo(W_PX, cy);
    ctx.stroke();

    // 4b. Plot Tracked Tabular Icebergs & ML Caution Bearing Contacts on Radar Scope
    if (icebergs && icebergs.length > 0) {
      for (const b of icebergs) {
        let bPt = { x_m: b.x_m, y_m: b.y_m };
        if (timelineStep > 0 && b.track?.length) {
          const found = b.track.reduce((best, cur) =>
            Math.abs(cur.lead_days - timelineStep) <
            Math.abs(best.lead_days - timelineStep)
              ? cur
              : best
          );
          if (found) bPt = found;
        }
        const dxB = (bPt.x_m ?? 0) - sx;
        const dyB = (bPt.y_m ?? 0) - sy;
        const distM = Math.hypot(dxB, dyB);
        const distKm = Math.round(distM / 1000);
        const cColor = b.ml_caution?.caution_color || "#f59e0b";
        const cProb = b.ml_caution?.probability_pct ?? 50;

        if (distM <= halfSpan * 0.95) {
          const [bpx, bpy] = mapToPx(bPt.x_m, bPt.y_m);
          ctx.save();
          ctx.strokeStyle = cColor;
          ctx.fillStyle = "rgba(245, 158, 11, 0.22)";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(bpx, bpy, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#fef3c7";
          ctx.font = "600 8px 'JetBrains Mono', monospace";
          ctx.fillText(`${b.id} (${cProb}%)`, bpx + 11, bpy + 3);
          ctx.restore();
        } else if (distKm <= 680) {
          // Draw perimeter bearing indicator for nearest/high-caution tabular icebergs
          const ang = Math.atan2(-dyB, dxB);
          const edgeR = W_PX * 0.43;
          const bx = cx + Math.cos(ang) * edgeR;
          const by = cy + Math.sin(ang) * edgeR;
          ctx.save();
          ctx.fillStyle = cColor;
          ctx.beginPath();
          ctx.arc(bx, by, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde68a";
          ctx.font = "600 7.5px 'JetBrains Mono', monospace";
          const lbl = `${b.id} ${distKm}km`;
          const tx = Math.max(4, Math.min(W_PX - 52, bx - 18));
          const ty = Math.max(12, Math.min(H_PX - 14, by - 5));
          ctx.fillText(lbl, tx, ty);
          ctx.restore();
        }
      }
    }

    // 5. Ship Heading Vector & Oriented Vessel Hull at Center
    const dx = (shipTel.next_x_m ?? sx) - sx;
    const dy = (shipTel.next_y_m ?? sy - 1000) - sy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = -dy / len; // canvas Y is inverted relative to EPSG:3412 Y

    ctx.beginPath();
    ctx.strokeStyle = "#a3e635";
    ctx.lineWidth = 2.2;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + ux * 40, cy + uy * 40);
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(ux, -uy));
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(7.5, 2.5);
    ctx.lineTo(6.0, 10.5);
    ctx.lineTo(-6.0, 10.5);
    ctx.lineTo(-7.5, 2.5);
    ctx.closePath();
    ctx.fillStyle = "#a3e635";
    ctx.fill();
    ctx.strokeStyle = "#ecfccb";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    // Top ML Caution HUD overlay on radar canvas
    const mlPct = Math.round((shipTel.ml_caution_prob ?? 0.14) * 100);
    ctx.fillStyle = "rgba(7, 11, 20, 0.82)";
    ctx.fillRect(4, 4, W_PX - 8, 16);
    ctx.fillStyle = shipTel.caution_color || "#10b981";
    ctx.font = "700 8.5px 'JetBrains Mono', monospace";
    ctx.fillText(
      `ML CAUTION: ${shipTel.caution_short || "LOW"} (${mlPct}%)`,
      8,
      15
    );

    // Scale label
    ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
    ctx.font = "500 9px 'JetBrains Mono', monospace";
    ctx.fillText("50 / 100 km RING", 5, H_PX - 5);
  }, [shipTel, fcPath, stPath, activeSlice, extent, shape, icebergs, timelineStep]);

  return <canvas ref={radarCanvasRef} className="dss-bridge-scope-canvas" />;
}

export default function App() {
  const [scenario, setScenario] = useState(null);
  const [date, setDate] = useState("2023-01-10");
  const [forecast, setForecast] = useState(null);
  const [uncertaintyGrid, setUncertaintyGrid] = useState(null);
  const [extraGrid, setExtraGrid] = useState(null);
  const [routeData, setRouteData] = useState(null);
  const [icebergs, setIcebergs] = useState([]);
  const [validation, setValidation] = useState(null);
  const [hindcast, setHindcast] = useState(null);

  // Small ML Model state & inspection
  const [mlStatus, setMlStatus] = useState(null);
  const [mlInspect, setMlInspect] = useState(null);
  const [mlTab, setMlTab] = useState("architecture"); // architecture | features | datasets
  const [guideTab, setGuideTab] = useState("overview"); // overview | layers | model | routing
  const [trainLr, setTrainLr] = useState(0.08);
  const [trainEdgeWeight, setTrainEdgeWeight] = useState(2.0);
  const [isTraining, setIsTraining] = useState(false);

  // Layer & Timeline controls
  const [activeLayer, setActiveLayer] = useState("ml"); // obs | ml | residual | enc_grad | b1 | b0 | error | uncertainty
  const [swipeEnabled, setSwipeEnabled] = useState(false);
  const [swipeSplit, setSwipeSplit] = useState(50);
  const [timelineStep, setTimelineStep] = useState(1); // -6..0 = history days, 1..7 = forecast lead days
  const [isPlaying, setIsPlaying] = useState(false);

  // Overlay toggles & Ship Tracking state (Default: ONLY the 5 requested layers checked)
  const [showIceContours, setShowIceContours] = useState(true);
  const [showIceVectors, setShowIceVectors] = useState(true);
  const [showIcebergs, setShowIcebergs] = useState(true);
  const [showWeek2Polygons, setShowWeek2Polygons] = useState(true);
  const [week2Detections, setWeek2Detections] = useState(null);
  const [activeSarBounds, setActiveSarBounds] = useState(null);
  const [week67Tracks, setWeek67Tracks] = useState([]);
  const [week67DriftCones, setWeek67DriftCones] = useState(null);
  const [week8V2Plan, setWeek8V2Plan] = useState(null);
  // Week 9 shared in-memory JWT session (never persisted to localStorage) + EN/HI language
  const [jwtToken, setJwtToken] = useState("");
  const [currentUser, setCurrentUser] = useState(null);
  const [uiLang, setUiLang] = useState("en");
  const [showWeek3Routes, setShowWeek3Routes] = useState(true);
  const [week3Plan, setWeek3Plan] = useState(null);
  const [liveApiStatus, setLiveApiStatus] = useState(null);
  const [showRoutes, setShowRoutes] = useState(true);
  const [showCourseCorrections, setShowCourseCorrections] = useState(false);
  const [showStations, setShowStations] = useState(true);
  const [showGraticule, setShowGraticule] = useState(false);
  const [showRoads, setShowRoads] = useState(false);
  const [showWeatherFigures, setShowWeatherFigures] = useState(false);
  const [showH3Grid, setShowH3Grid] = useState(false);
  const [cameraRadius3d, setCameraRadius3d] = useState(158);
  const [zoom2d, setZoom2d] = useState(2.5);
  const [vesselProfile, setVesselProfile] = useState(
    VESSEL_PRESETS.pc6_research
  );
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [shipStepIdx, setShipStepIdx] = useState(null);
  const [smoothShipStep, setSmoothShipStep] = useState(0);
  const [isShipSailing, setIsShipSailing] = useState(true);
  const [shipSailSpeed, setShipSailSpeed] = useState(1.0);
  const smoothShipRef = useRef(0);
  const [autoFollowShip, setAutoFollowShip] = useState(false);
  const [showShipBridge, setShowShipBridge] = useState(false);
  const [showPipelineBar, setShowPipelineBar] = useState(false);
  const [showHazardNotification, setShowHazardNotification] = useState(false);
  const [activeHazardIdx, setActiveHazardIdx] = useState(0);

  // Full-Bleed Map-First Floating Side Drawers (Hidden by default; hover edge to slide over map, click Pin to lock)
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [leftHoverOpen, setLeftHoverOpen] = useState(false);
  const [rightHoverOpen, setRightHoverOpen] = useState(false);
  const [leftFocusWithin, setLeftFocusWithin] = useState(false);
  const [rightFocusWithin, setRightFocusWithin] = useState(false);
  const leftCloseTimerRef = useRef(null);
  const rightCloseTimerRef = useRef(null);
  const mainStageRef = useRef(null);
  const mapControlBarRef = useRef(null);

  const isLeftVisible = leftPanelOpen || leftHoverOpen || leftFocusWithin;
  const isRightVisible = rightPanelOpen || rightHoverOpen || rightFocusWithin;

  const openLeftHover = useCallback(() => {
    if (leftCloseTimerRef.current) {
      clearTimeout(leftCloseTimerRef.current);
      leftCloseTimerRef.current = null;
    }
    setLeftHoverOpen(true);
  }, []);

  const scheduleCloseLeftHover = useCallback(() => {
    if (leftCloseTimerRef.current) clearTimeout(leftCloseTimerRef.current);
    leftCloseTimerRef.current = setTimeout(() => {
      setLeftHoverOpen(false);
      leftCloseTimerRef.current = null;
    }, 240);
  }, []);

  const closeLeftDrawer = useCallback(() => {
    if (leftCloseTimerRef.current) {
      clearTimeout(leftCloseTimerRef.current);
      leftCloseTimerRef.current = null;
    }
    setLeftPanelOpen(false);
    setLeftHoverOpen(false);
    setLeftFocusWithin(false);
  }, []);

  const toggleLeftPin = useCallback(() => {
    setLeftPanelOpen((prev) => {
      const next = !prev;
      if (!next) {
        setLeftHoverOpen(false);
        setLeftFocusWithin(false);
      }
      return next;
    });
  }, []);

  const openRightHover = useCallback(() => {
    if (rightCloseTimerRef.current) {
      clearTimeout(rightCloseTimerRef.current);
      rightCloseTimerRef.current = null;
    }
    setRightHoverOpen(true);
  }, []);

  const scheduleCloseRightHover = useCallback(() => {
    if (rightCloseTimerRef.current) clearTimeout(rightCloseTimerRef.current);
    rightCloseTimerRef.current = setTimeout(() => {
      setRightHoverOpen(false);
      rightCloseTimerRef.current = null;
    }, 240);
  }, []);

  const closeRightDrawer = useCallback(() => {
    if (rightCloseTimerRef.current) {
      clearTimeout(rightCloseTimerRef.current);
      rightCloseTimerRef.current = null;
    }
    setRightPanelOpen(false);
    setRightHoverOpen(false);
    setRightFocusWithin(false);
  }, []);

  const toggleRightPin = useCallback(() => {
    setRightPanelOpen((prev) => {
      const next = !prev;
      if (!next) {
        setRightHoverOpen(false);
        setRightFocusWithin(false);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onEscDrawers = (ev) => {
      if (ev.key === "Escape") {
        closeLeftDrawer();
        closeRightDrawer();
      }
    };
    window.addEventListener("keydown", onEscDrawers);
    return () => {
      window.removeEventListener("keydown", onEscDrawers);
      if (leftCloseTimerRef.current) clearTimeout(leftCloseTimerRef.current);
      if (rightCloseTimerRef.current) clearTimeout(rightCloseTimerRef.current);
    };
  }, [closeLeftDrawer, closeRightDrawer]);

  const [showLanding, setShowLanding] = useState(true);
  const activeShipPulseRef = useRef({ idx: 0, telemetry: null });

  // 3D Globe / Map, Google Maps, Satellite/Terrain Basemap, Legend, Search & Destination State
  const [viewMode, setViewMode] = useState("3d"); // "3d" | "2d" | "gmaps"
  const [globeMode, setGlobeMode] = useState(true); // Interactive 3D Polar Globe enabled by default
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [videoStudioOpen, setVideoStudioOpen] = useState(false);
  const [showQuickBar, setShowQuickBar] = useState(false);

  // Dynamically measure floating top control bar height so secondary banners & drawers never overlap it
  useEffect(() => {
    const stageEl = mainStageRef.current;
    const barEl = mapControlBarRef.current;
    if (!stageEl || !barEl) return;

    const syncHudOffset = () => {
      const top = barEl.offsetTop || 10;
      const height = barEl.offsetHeight || 40;
      const offsetPx = Math.ceil(top + height + 8);
      stageEl.style.setProperty("--hud-top-offset", `${offsetPx}px`);
    };

    syncHudOffset();
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncHudOffset);
      ro.observe(barEl);
    }
    window.addEventListener("resize", syncHudOffset);
    return () => {
      window.removeEventListener("resize", syncHudOffset);
      if (ro) ro.disconnect();
    };
  }, [viewMode, showLanding, showPipelineBar, showQuickBar]);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener("gmp-quota-exceeded", onQuotaExceeded);
    return () => window.removeEventListener("gmp-quota-exceeded", onQuotaExceeded);
  }, []);
  const [basemapStyle, setBasemapStyle] = useState("satellite"); // "satellite" | "terrain" | "scientific"
  const [verticalExaggeration, setVerticalExaggeration] = useState(1.25);
  const [showMapLegend, setShowMapLegend] = useState(false);
  const [elevationGrid, setElevationGrid] = useState(null);
  const [surfaceTypeGrid, setSurfaceTypeGrid] = useState(null);
  const [activeSliceState, setActiveSliceState] = useState(null);

  // "Choose Where I Want to Go" (Select Destination) state
  const [isSelectingDestination, setIsSelectingDestination] = useState(false);
  const [selectedDestination, setSelectedDestination] = useState(null); // candidate or active destination info
  const [customDestination, setCustomDestination] = useState(null); // confirmed destination stored for A* routing
  const [loadingDestInfo, setLoadingDestInfo] = useState(false);

  // Search Location state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);

  // Routing parameters (Default: Bharati Station to Maitri Station)
  const [leg, setLeg] = useState("bharati->maitri");
  const [forecastSource, setForecastSource] = useState("auto");
  const [wRisk, setWRisk] = useState(0.45);
  const [wTime, setWTime] = useState(1.0);
  const [shipPos, setShipPos] = useState(null);
  const [loadingRoute, setLoadingRoute] = useState(false);

  // Active drawer: null | "guide" | "ml" | "validation" | "hindcast" | "week2" | "week3" | "mvp" | "week67" | "week8" | "week9" | "week10_monitor" | "week10_studio" | "week10_provenance" | "week11_hindcast" | "week11_hardening" | "week12_release" | "about"
  const [drawer, setDrawer] = useState(null);
  const [openNavMenu, setOpenNavMenu] = useState(null);
  const topNavRef = useRef(null);

  useEffect(() => {
    const onPointerDown = (ev) => {
      if (topNavRef.current && !topNavRef.current.contains(ev.target)) {
        setOpenNavMenu(null);
      }
    };
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") {
        if (openNavMenu) {
          setOpenNavMenu(null);
        } else if (drawer) {
          setDrawer(null);
        }
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openNavMenu, drawer]);

  const selectDrawerFromMenu = (nextDrawer) => {
    setOpenNavMenu(null);
    setShowLanding(false);
    setDrawer((prev) => (prev === nextDrawer ? null : nextDrawer));
  };
  const [errorMsg, setErrorMsg] = useState(null);

  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280
  );
  useEffect(() => {
    let timer = null;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setViewportWidth(window.innerWidth);
      }, 140);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const zoomBucket2d = useMemo(() => getZoomSimplificationBucket(zoom2d), [zoom2d]);
  const canvasProfile2d = useMemo(
    () =>
      getCanvasRenderProfile({
        viewportWidth,
        devicePixelRatio:
          typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
        zoom2d: zoomBucket2d,
      }),
    [viewportWidth, zoomBucket2d]
  );

  const mapContainerRef = useRef(null);
  const map3DRef = useRef(null);
  const probeTextRef = useRef(null);
  const mapRef = useRef(null);
  const isSelectingDestRef = useRef(false);
  const handlePickDestinationRef = useRef(null);
  const rasterLayerRef = useRef(null);
  const landLayerRef = useRef(null);
  const landSourceRef = useRef(new VectorSource());
  const rawLandGeoJsonRef = useRef(null);
  const [landGeoJsonReady, setLandGeoJsonReady] = useState(false);
  const graticuleSourceRef = useRef(new VectorSource());
  const h3SourceRef = useRef(new VectorSource());
  const iceDynamicsSourceRef = useRef(new VectorSource());
  const routeSourceRef = useRef(new VectorSource());
  const shipSourceRef = useRef(new VectorSource());
  const pulseSourceRef = useRef(new VectorSource());
  const icebergSourceRef = useRef(new VectorSource());
  const week2SourceRef = useRef(new VectorSource());
  const week3RouteSourceRef = useRef(new VectorSource());
  const stationSourceRef = useRef(new VectorSource());
  const activeSliceRef = useRef(null);

  // 1. Load initial scenario, ML status, validation, hindcast, icebergs
  useEffect(() => {
    async function boot() {
      try {
        const sc = await getJSON("/api/scenario");
        setScenario(sc);
        setDate(sc.d0);
        if (sc.elevation) setElevationGrid(unpack(sc.elevation));
        if (sc.surface_type) setSurfaceTypeGrid(unpack(sc.surface_type));

        const [bergsRes, valRes, hcRes, mlRes] = await Promise.all([
          getJSON("/api/icebergs?day_offset=0"),
          getJSON("/api/validation").catch(() => null),
          getJSON("/api/hindcast").catch(() => null),
          getJSON("/api/ml/status").catch(() => null),
        ]);
        if (bergsRes?.bergs) setIcebergs(bergsRes.bergs);
        if (valRes) setValidation(valRes);
        if (hcRes) setHindcast(hcRes);
        if (mlRes) setMlStatus(mlRes);

        // Preload initial Antarctic SAR CFAR GeoJSON polygons & 2% drift cones + live API status
        fetch(apiUrl("/api/v1/detect/run"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sceneId: "ANT-01",
            detectorMode: "cfar",
            channel: "dual",
            horizonHours: 72,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((det) => {
            if (det?.features) setWeek2Detections(det);
          })
          .catch(() => {});

        fetch(apiUrl("/api/v1/status"))
          .then((r) => (r.ok ? r.json() : null))
          .then((st) => {
            if (st?.feeds) setLiveApiStatus(st);
          })
          .catch(() => {});
      } catch (err) {
        setErrorMsg(err.message || "Failed to load scenario");
      }
    }
    boot();
  }, []);

  // 2. Initialize OpenLayers polar-stereographic map once scenario is loaded
  useEffect(() => {
    if (!scenario || !mapContainerRef.current || mapRef.current) return;

    const extent = scenario.extent;
    const polarProj = new Projection({
      code: "EPSG:3412",
      units: "m",
      extent: [-3950000, -3950000, 3950000, 4350000],
    });

    const rasterLayer = new ImageLayer({
      opacity: 0.94,
    });
    rasterLayerRef.current = rasterLayer;

    const initProfile = getCanvasRenderProfile({
      viewportWidth:
        typeof window !== "undefined" ? window.innerWidth : 1280,
      devicePixelRatio:
        typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      zoom2d: 2.5,
    });
    const vecOpts = {
      updateWhileAnimating: initProfile.olUpdateWhileInteracting,
      updateWhileInteracting: initProfile.olUpdateWhileInteracting,
      renderBuffer: initProfile.olRenderBuffer,
    };

    const landLayer = new VectorLayer({
      source: landSourceRef.current,
      style: landLayerStyleFn,
      ...vecOpts,
    });
    landLayerRef.current = landLayer;

    const graticuleLayer = new VectorLayer({
      source: graticuleSourceRef.current,
      ...vecOpts,
    });

    const h3Layer = new VectorLayer({
      source: h3SourceRef.current,
      ...vecOpts,
    });

    const iceDynamicsLayer = new VectorLayer({
      source: iceDynamicsSourceRef.current,
      ...vecOpts,
    });

    const icebergLayer = new VectorLayer({
      source: icebergSourceRef.current,
      ...vecOpts,
    });

    const week2Layer = new VectorLayer({
      source: week2SourceRef.current,
      ...vecOpts,
    });

    const week3RouteLayer = new VectorLayer({
      source: week3RouteSourceRef.current,
      ...vecOpts,
    });

    const routeLayer = new VectorLayer({
      source: routeSourceRef.current,
      ...vecOpts,
    });

    const shipLayer = new VectorLayer({
      source: shipSourceRef.current,
      updateWhileAnimating: true,
      updateWhileInteracting: true,
      renderBuffer: initProfile.olRenderBuffer,
    });

    const pulseLayer = new VectorLayer({
      source: pulseSourceRef.current,
      ...vecOpts,
    });

    const stationLayer = new VectorLayer({
      source: stationSourceRef.current,
      ...vecOpts,
    });

    const center = [
      (extent[0] + extent[2]) / 2,
      (extent[1] + extent[3]) / 2,
    ];

    const map = new Map({
      target: mapContainerRef.current,
      pixelRatio: initProfile.pixelRatio,
      layers: [
        rasterLayer,
        landLayer,
        graticuleLayer,
        h3Layer,
        iceDynamicsLayer,
        icebergLayer,
        week2Layer,
        week3RouteLayer,
        routeLayer,
        shipLayer,
        pulseLayer,
        stationLayer,
      ],
      view: new View({
        projection: polarProj,
        center,
        extent,
        constrainOnlyCenter: false,
        enableRotation: false,
        zoom: 2,
        minZoom: 1,
        maxZoom: 7,
      }),
    });

    map.getView().fit(extent, { padding: [20, 20, 20, 20] });

    // Fetch raw Antarctic landmass & ice-shelf GeoJSON once for viewport-adaptive RDP simplification
    if (!rawLandGeoJsonRef.current) {
      fetch(apiUrl("/api/land.geojson"))
        .then((r) => (r.ok ? r.json() : null))
        .then((gj) => {
          if (gj?.features) {
            rawLandGeoJsonRef.current = gj;
            setLandGeoJsonReady(true);
          }
        })
        .catch(() => {});
    }

    map.getView().on("change:resolution", () => {
      const z = map.getView().getZoom();
      if (z != null) {
        setZoom2d(Number(z.toFixed(1)));
      }
    });

    // Crosshair telemetry probe on pointer move (direct DOM update to avoid layout/state jitter)
    map.on("pointermove", (evt) => {
      if (evt.dragging || !probeTextRef.current) return;
      const [xm, ym] = evt.coordinate;
      const [xmin, ymin, xmax, ymax] = extent;
      if (xm < xmin || xm > xmax || ym < ymin || ym > ymax) {
        probeTextRef.current.textContent =
          "Hover polar grid for coordinates & local SIC";
        return;
      }
      const [lon, lat] = proj4("EPSG:3412", "EPSG:4326", [xm, ym]);
      const [H, W] = scenario.shape;
      const col = Math.max(
        0,
        Math.min(W - 1, Math.floor(((xm - xmin) / (xmax - xmin)) * W))
      );
      const row = Math.max(
        0,
        Math.min(H - 1, Math.floor(((ymax - ym) / (ymax - ymin)) * H))
      );
      let val = null;
      let isLand = false;
      const cur = activeSliceRef.current;
      if (cur && cur.slice && cur.land) {
        const idx = row * W + col;
        isLand = cur.land.data[idx] > 0.5;
        val = cur.slice.data[idx];
      }
      const latStr = `${Math.abs(lat).toFixed(2)}°S`;
      const lonStr = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? "E" : "W"}`;
      const cellStr = `Cell (${String(row).padStart(3, " ")}, ${String(col).padStart(3, " ")})`;
      const sicStr = isLand
        ? "Land / Shelf"
        : val != null
        ? `${(val * 100).toFixed(1)}% SIC`
        : "—";
      probeTextRef.current.textContent = `${latStr}, ${lonStr} · ${cellStr} · ${sicStr}`;
    });

    // Click to select destination directly on the map or inspect any interactive feature
    map.on("singleclick", (evt) => {
      if (isSelectingDestRef.current && handlePickDestinationRef.current) {
        const [xm, ym] = evt.coordinate;
        const [lon, lat] = proj4("EPSG:3412", "EPSG:4326", [xm, ym]);
        handlePickDestinationRef.current({ lon, lat, x_m: xm, y_m: ym, autoRoute: true });
        return;
      }
      let hit = null;
      map.forEachFeatureAtPixel(
        evt.pixel,
        (feat) => {
          const info = feat.get("inspect");
          if (info && !hit) {
            hit = info;
          }
        },
        { hitTolerance: 8 }
      );
      if (hit) {
        setSelectedTarget(hit);
      } else if (handlePickDestinationRef.current) {
        const [xm, ym] = evt.coordinate;
        if (
          xm >= extent[0] &&
          xm <= extent[2] &&
          ym >= extent[1] &&
          ym <= extent[3]
        ) {
          const [lon, lat] = proj4("EPSG:3412", "EPSG:4326", [xm, ym]);
          handlePickDestinationRef.current({
            lon,
            lat,
            x_m: xm,
            y_m: ym,
            autoRoute: true,
          });
        }
      }
    });

    mapRef.current = map;
  }, [scenario]);

  // Keep OpenLayers 2D map sized properly and fit extent once container has non-zero dimensions
  const hasFitted2dRef = useRef(false);
  useEffect(() => {
    if (!mapRef.current || viewMode !== "2d" || showLanding) return;
    const t = setTimeout(() => {
      const map = mapRef.current;
      if (!map) return;
      map.updateSize();
      const size = map.getSize();
      if (size && size[0] > 40 && size[1] > 40 && scenario?.extent) {
        if (!hasFitted2dRef.current) {
          hasFitted2dRef.current = true;
          map.getView().fit(scenario.extent, {
            padding: window.innerWidth <= 768 ? [12, 12, 12, 12] : [20, 20, 20, 20],
            duration: 0,
          });
        }
      }
    }, 60);
    return () => clearTimeout(t);
  }, [viewMode, leftPanelOpen, rightPanelOpen, showLanding, scenario, viewportWidth]);

  // 2b. Render Real-World Polar Stereographic Graticule (Lat/Lon Grid) & Geographic Landmarks
  useEffect(() => {
    const src = graticuleSourceRef.current;
    src.clear();
    if (!scenario || !showGraticule) return;

    // Latitude parallels: 55°S, 60°S, 65°S, 66.56°S (Antarctic Circle), 70°S, 75°S
    const lats = [
      { lat: -55, label: "55°S", special: false },
      { lat: -60, label: "60°S ANTARCTIC TREATY", special: true },
      { lat: -65, label: "65°S", special: false },
      { lat: -66.56, label: "66°33′S ANTARCTIC CIRCLE", special: true },
      { lat: -70, label: "70°S", special: false },
    ];

    for (const item of lats) {
      const coords = [];
      for (let lon = -15; lon <= 105; lon += 1.5) {
        coords.push(proj4("EPSG:4326", "EPSG:3412", [lon, item.lat]));
      }
      const lineFeat = new Feature({
        geometry: new LineString(coords),
      });
      lineFeat.setStyle(
        new Style({
          stroke: new Stroke({
            color: item.special
              ? "rgba(56, 189, 248, 0.28)"
              : "rgba(148, 163, 184, 0.16)",
            width: item.special ? 1.1 : 0.8,
            lineDash: item.special ? [6, 4] : [2, 4],
          }),
        })
      );
      src.addFeature(lineFeat);

      // Place latitude label near 28°E
      const labelPt = proj4("EPSG:4326", "EPSG:3412", [28.0, item.lat]);
      const lblFeat = new Feature({
        geometry: new Point(labelPt),
      });
      lblFeat.setStyle(
        new Style({
          text: new TextStyle({
            text: item.label,
            font: "500 9px 'JetBrains Mono', monospace",
            fill: new Fill({
              color: item.special
                ? "rgba(125, 211, 252, 0.72)"
                : "rgba(148, 163, 184, 0.5)",
            }),
            stroke: new Stroke({ color: "rgba(7, 9, 14, 0.85)", width: 2.5 }),
            offsetY: -6,
          }),
        })
      );
      src.addFeature(lblFeat);
    }

    // Longitude meridians: 0°, 20°E, 40°E, 60°E, 80°E, 100°E
    const lons = [0, 20, 40, 60, 80, 100];
    for (const lon of lons) {
      const coords = [];
      for (let lat = -54; lat >= -75; lat -= 1.0) {
        coords.push(proj4("EPSG:4326", "EPSG:3412", [lon, lat]));
      }
      const mFeat = new Feature({
        geometry: new LineString(coords),
      });
      mFeat.setStyle(
        new Style({
          stroke: new Stroke({
            color: "rgba(148, 163, 184, 0.16)",
            width: 0.8,
            lineDash: [2, 4],
          }),
        })
      );
      src.addFeature(mFeat);

      const topPt = proj4("EPSG:4326", "EPSG:3412", [lon, -56.5]);
      const mLbl = new Feature({
        geometry: new Point(topPt),
      });
      mLbl.setStyle(
        new Style({
          text: new TextStyle({
            text: lon === 0 ? "0° PRIME" : `${lon}°E`,
            font: "500 9px 'JetBrains Mono', monospace",
            fill: new Fill({ color: "rgba(148, 163, 184, 0.55)" }),
            stroke: new Stroke({ color: "rgba(7, 9, 14, 0.85)", width: 2.5 }),
          }),
        })
      );
      src.addFeature(mLbl);
    }

    // Real-World Geographic Landmarks (Seas, Bays, Ice Shelves, Antarctic Regions)
    const landmarks = scenario.landmarks || [];
    for (const lm of landmarks) {
      const [xm, ym] =
        lm.x_m != null && lm.y_m != null
          ? [lm.x_m, lm.y_m]
          : proj4("EPSG:4326", "EPSG:3412", [lm.lon, lm.lat]);
      const feat = new Feature({
        geometry: new Point([xm, ym]),
      });
      const isOceanOrSea = lm.kind === "ocean" || lm.kind === "sea";
      const isShelf = lm.kind === "shelf";
      feat.setStyle(
        new Style({
          text: new TextStyle({
            text: lm.name,
            font:
              lm.kind === "ocean"
                ? "600 11px 'Epilogue', sans-serif"
                : isOceanOrSea
                ? "600 9.5px 'JetBrains Mono', monospace"
                : "600 9.5px 'Epilogue', sans-serif",
            fill: new Fill({
              color: isShelf
                ? "rgba(125, 211, 252, 0.8)"
                : isOceanOrSea
                ? "rgba(148, 163, 184, 0.62)"
                : "rgba(148, 163, 184, 0.58)",
            }),
            stroke: new Stroke({ color: "rgba(7, 9, 14, 0.88)", width: 3 }),
          }),
        })
      );
      src.addFeature(feat);
    }
  }, [scenario, showGraticule]);

  // 3. Load forecast, uncertainty, and ML feature inspection whenever `date` or `mlStatus.model.totalEpochs` changes
  useEffect(() => {
    if (!scenario || !date) return;
    let cancelled = false;
    async function fetchForecast() {
      try {
        const [fcRaw, uncRaw, inspRaw, bergsRaw] = await Promise.all([
          getJSON(`/api/forecast/${date}`),
          getJSON(
            `/api/grid?date=${date}&lead=${Math.max(
              0,
              timelineStep - 1
            )}&layer=uncertainty`
          ),
          getJSON(`/api/ml/inspect/${date}`).catch(() => null),
          getJSON(`/api/icebergs?date=${date}&day_offset=0`).catch(() => null),
        ]);
        if (cancelled) return;
        const unpacked = {
          ...fcRaw,
          rawLandPack: fcRaw.land,
          history: unpack(fcRaw.history),
          last: unpack(fcRaw.last),
          ml: unpack(fcRaw.ml),
          residual: fcRaw.residual ? unpack(fcRaw.residual) : null,
          ml_caution: fcRaw.ml_caution ? unpack(fcRaw.ml_caution) : null,
          b0: unpack(fcRaw.b0),
          b1: unpack(fcRaw.b1),
          obs: unpack(fcRaw.obs),
          land: unpack(fcRaw.land),
        };
        setForecast(unpacked);
        if (uncRaw?.grid) {
          setUncertaintyGrid(unpack(uncRaw.grid));
        }
        if (inspRaw) {
          setMlInspect(inspRaw);
        }
        if (bergsRaw?.bergs) {
          setIcebergs(bergsRaw.bergs);
        }
      } catch (err) {
        if (!cancelled) setErrorMsg(err.message);
      }
    }
    fetchForecast();
    return () => {
      cancelled = true;
    };
  }, [scenario, date, mlStatus?.model?.totalEpochs]);

  // Update uncertainty or extra layer slice if user scrubs lead day
  useEffect(() => {
    if (!scenario || !date) return;
    if (
      activeLayer !== "uncertainty" &&
      activeLayer !== "residual" &&
      activeLayer !== "enc_grad"
    )
      return;
    const lead = Math.max(0, Math.min(6, timelineStep - 1));
    getJSON(`/api/grid?date=${date}&lead=${lead}&layer=${activeLayer}`)
      .then((res) => {
        if (res?.grid) {
          if (activeLayer === "uncertainty") {
            setUncertaintyGrid(unpack(res.grid));
          } else {
            setExtraGrid(unpack(res.grid));
          }
        }
      })
      .catch(() => {});
  }, [scenario, date, timelineStep, activeLayer, mlStatus?.model?.totalEpochs]);

  // 4. Plan route whenever date, leg, customDestination, forecastSource, wRisk, wTime, or model epochs change
  useEffect(() => {
    if (!scenario || !date) return;
    let cancelled = false;
    const [startKey, goalKey] = leg.split("->");
    setLoadingRoute(true);
    getJSON("/api/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date,
        w_risk: wRisk,
        w_time: wTime,
        forecast_source: forecastSource,
        start: startKey,
        goal: customDestination ? "custom" : goalKey,
        from_row: shipPos ? shipPos.row : null,
        from_col: shipPos ? shipPos.col : null,
        to_row: customDestination ? customDestination.row : null,
        to_col: customDestination ? customDestination.col : null,
        custom_dest_name: customDestination
          ? customDestination.custom_name ||
            customDestination.nearest_feature ||
            "Selected Destination"
          : null,
      }),
    })
      .then((res) => {
        if (!cancelled) {
          setRouteData(res);
          setLoadingRoute(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err.message);
          setLoadingRoute(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    scenario,
    date,
    leg,
    customDestination,
    forecastSource,
    wRisk,
    wTime,
    mlStatus?.model?.totalEpochs,
  ]);

  // 5. Play animation timer for timeline & smooth continuous ship navigation
  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      setTimelineStep((prev) => {
        if (prev >= 7) return -6;
        return prev + 1;
      });
    }, 850);
    return () => clearInterval(id);
  }, [isPlaying]);

  // 5a. Continuous 60fps Ship Navigation Animator (when isShipSailing is active)
  useEffect(() => {
    if (!isShipSailing) return;
    const fcXy = routeData?.forecast_aware?.xy;
    if (!fcXy || fcXy.length < 2) return;
    const maxIdx = fcXy.length - 1;

    let animId = 0;
    let lastTs = performance.now();

    const stepSail = (now) => {
      animId = requestAnimationFrame(stepSail);
      const dt = Math.min(0.06, (now - lastTs) / 1000);
      lastTs = now;

      let nextVal = smoothShipRef.current + dt * 4.2 * shipSailSpeed;
      if (nextVal >= maxIdx) {
        nextVal = 0;
      }
      smoothShipRef.current = nextVal;
      setSmoothShipStep(nextVal);

      // Keep timeline lead day (+1d..+7d) synchronized with ship voyage progress
      const syncedLead = Math.max(
        1,
        Math.min(7, Math.ceil(((nextVal + 0.01) / maxIdx) * 7))
      );
      setTimelineStep((prev) => (prev === syncedLead ? prev : syncedLead));
    };

    animId = requestAnimationFrame(stepSail);
    return () => cancelAnimationFrame(animId);
  }, [isShipSailing, shipSailSpeed, routeData]);

  // 5a-2. Smoothly tween ship position between waypoints whenever timelineStep or shipStepIdx changes
  useEffect(() => {
    if (isShipSailing) return;
    const fcXy = routeData?.forecast_aware?.xy;
    if (!fcXy || fcXy.length < 2) return;
    const maxIdx = fcXy.length - 1;

    const target =
      shipStepIdx !== null
        ? Math.max(0, Math.min(maxIdx, shipStepIdx))
        : Math.min(
            maxIdx,
            Math.max(0, (Math.max(0, timelineStep) / 7) * maxIdx)
          );

    let animId = 0;
    const animateTween = () => {
      const cur = smoothShipRef.current;
      const diff = target - cur;
      if (Math.abs(diff) < 0.008) {
        smoothShipRef.current = target;
        setSmoothShipStep(target);
        return;
      }
      const next = cur + diff * 0.14;
      smoothShipRef.current = next;
      setSmoothShipStep(next);
      animId = requestAnimationFrame(animateTween);
    };
    animId = requestAnimationFrame(animateTween);
    return () => cancelAnimationFrame(animId);
  }, [timelineStep, shipStepIdx, routeData, isShipSailing]);

  // 5b. Compute Multi-Factor Polar Risk Fields (Ice, Iceberg, Weather, Ocean, Combined) & Adaptive H3 Hex Grid
  const currentSicSlice = useMemo(() => {
    if (!forecast) return null;
    const lead = Math.max(0, Math.min(6, timelineStep - 1));
    const histIdx = Math.max(0, Math.min(6, timelineStep + 6));
    if (timelineStep <= 0) {
      return sliceLead(forecast.history, histIdx);
    }
    return activeLayer === "obs"
      ? sliceLead(forecast.obs, lead)
      : sliceLead(forecast.ml, lead);
  }, [forecast, timelineStep, activeLayer]);

  const polarRiskFields = useMemo(() => {
    if (!scenario || !currentSicSlice) return null;
    const leadIdx = Math.max(0, Math.min(6, timelineStep <= 0 ? 0 : timelineStep - 1));
    const mlCautionSlice = forecast?.ml_caution
      ? sliceLead(forecast.ml_caution, leadIdx)
      : null;
    return computePolarRiskFields({
      scenario,
      sicSlice: currentSicSlice,
      uncertaintyGrid,
      mlCautionSlice,
      elevationGrid,
      surfaceTypeGrid,
      icebergs,
      timelineStep,
      vesselProfile,
    });
  }, [
    scenario,
    forecast,
    currentSicSlice,
    uncertaintyGrid,
    elevationGrid,
    surfaceTypeGrid,
    icebergs,
    timelineStep,
    vesselProfile,
  ]);

  const weatherOverlays = useMemo(() => {
    if (!scenario || !currentSicSlice || !polarRiskFields) return null;
    return buildWeatherEffectOverlays({
      scenario,
      sicSlice: currentSicSlice,
      surfaceTypeGrid,
      polarRiskFields,
      timelineStep,
    });
  }, [
    scenario,
    currentSicSlice,
    surfaceTypeGrid,
    polarRiskFields,
    timelineStep,
  ]);

  const h3Resolution = useMemo(
    () => getAdaptiveH3Resolution(viewMode, cameraRadius3d, zoom2d),
    [viewMode, cameraRadius3d, zoom2d]
  );

  const h3Cells = useMemo(() => {
    if (!showH3Grid || !scenario || !currentSicSlice || !polarRiskFields) {
      return [];
    }
    return buildAdaptiveH3Grid({
      scenario,
      sicSlice: currentSicSlice,
      elevationGrid,
      surfaceTypeGrid,
      riskFields: polarRiskFields,
      h3Resolution,
    });
  }, [
    showH3Grid,
    scenario,
    currentSicSlice,
    elevationGrid,
    surfaceTypeGrid,
    polarRiskFields,
    h3Resolution,
  ]);

  // Update 2D OpenLayers H3 Hexagonal Grid vector layer when showH3Grid or h3Cells change
  useEffect(() => {
    const src = h3SourceRef.current;
    src.clear();
    if (!showH3Grid || !h3Cells.length) return;

    for (const cell of h3Cells) {
      const isSelected =
        selectedTarget?.h3Index && selectedTarget.h3Index === cell.h3Index;
      const iceW = Math.round((cell.iceRisk ?? cell.risk ?? 0.3) * 100);
      const bergW = Math.round((cell.bergRisk ?? 0.22) * 100);
      const wxW = Math.round((cell.weatherRisk ?? 0.18) * 100);
      const ocW = Math.round((cell.oceanRisk ?? 0.14) * 100);
      const factors = [
        { label: "Ice (POLARIS RIO)", score: iceW, color: "#38bdf8" },
        { label: "Static Icebergs", score: bergW, color: "#f59e0b" },
        { label: "Weather & Waves", score: wxW, color: "#a78bfa" },
        { label: "Ocean & IBCSO UKC", score: ocW, color: "#34d399" },
      ].sort((a, b) => b.score - a.score);
      const enrichedInspect = {
        ...cell.inspect,
        h3FactorBreakdown: {
          topFactor: factors[0].label,
          factors,
        },
      };
      const feat = new Feature({
        geometry: new Polygon([cell.ringXy]),
        inspect: enrichedInspect,
      });
      feat.setStyle(
        new Style({
          fill: new Fill({
            color: isSelected ? "rgba(56, 189, 248, 0.28)" : cell.fill,
          }),
          stroke: new Stroke({
            color: isSelected ? "#38bdf8" : cell.stroke,
            width: isSelected ? 2.4 : 1.35,
          }),
          text: isSelected
            ? new TextStyle({
                text: `${cell.h3Index}\n${cell.riskCode}`,
                font: "600 9px 'JetBrains Mono', monospace",
                fill: new Fill({ color: "#f8fafc" }),
                stroke: new Stroke({ color: "#07090e", width: 3 }),
              })
            : undefined,
        })
      );
      src.addFeature(feat);
    }
  }, [showH3Grid, h3Cells, selectedTarget]);

  // 6. Paint raster canvas & update OpenLayers ImageStatic layer
  useEffect(() => {
    if (!scenario || !forecast || !rasterLayerRef.current) return;

    const lead = Math.max(0, Math.min(6, timelineStep - 1));
    const histIdx = Math.max(0, Math.min(6, timelineStep + 6));
    const [H, W] = scenario.shape;

    function getSliceForLayer(layerName) {
      if (polarRiskFields) {
        if (layerName === "risk_combined") {
          return {
            slice: { data: polarRiskFields.combinedRisk, shape: [H, W] },
            mode: "risk",
          };
        }
        if (layerName === "risk_ice") {
          return {
            slice: { data: polarRiskFields.iceRisk, shape: [H, W] },
            mode: "risk",
          };
        }
        if (layerName === "risk_iceberg") {
          return {
            slice: { data: polarRiskFields.icebergRisk, shape: [H, W] },
            mode: "risk",
          };
        }
        if (layerName === "risk_weather") {
          return {
            slice: { data: polarRiskFields.weatherRisk, shape: [H, W] },
            mode: "risk",
          };
        }
        if (layerName === "risk_ocean") {
          return {
            slice: { data: polarRiskFields.oceanRisk, shape: [H, W] },
            mode: "risk",
          };
        }
      }
      if (
        timelineStep <= 0 &&
        layerName !== "uncertainty" &&
        layerName !== "residual" &&
        layerName !== "enc_grad"
      ) {
        return { slice: sliceLead(forecast.history, histIdx), mode: "sic" };
      }
      if (layerName === "obs") {
        return { slice: sliceLead(forecast.obs, lead), mode: "sic" };
      }
      if (layerName === "ml") {
        return { slice: sliceLead(forecast.ml, lead), mode: "sic" };
      }
      if (layerName === "b1") {
        return { slice: sliceLead(forecast.b1, lead), mode: "sic" };
      }
      if (layerName === "b0") {
        return { slice: sliceLead(forecast.b0, lead), mode: "sic" };
      }
      if (layerName === "error") {
        const m = sliceLead(forecast.ml, lead);
        const o = sliceLead(forecast.obs, lead);
        const diff = new Float32Array(m.data.length);
        for (let i = 0; i < diff.length; i++) {
          diff[i] = Math.abs(m.data[i] - o.data[i]);
        }
        return { slice: { data: diff, shape: [H, W] }, mode: "error" };
      }
      if (layerName === "residual" && forecast.residual) {
        const r = sliceLead(forecast.residual, lead);
        const absR = new Float32Array(r.data.length);
        for (let i = 0; i < absR.length; i++) absR[i] = Math.abs(r.data[i]) * 1.5;
        return { slice: { data: absR, shape: [H, W] }, mode: "error" };
      }
      if (layerName === "enc_grad" && extraGrid) {
        return { slice: extraGrid, mode: "error" };
      }
      if (layerName === "uncertainty" && uncertaintyGrid) {
        return { slice: uncertaintyGrid, mode: "error" };
      }
      return { slice: sliceLead(forecast.ml, lead), mode: "sic" };
    }

    const { slice, mode } = getSliceForLayer(activeLayer);
    activeSliceRef.current = { slice, mode, land: forecast.land };
    setActiveSliceState({ slice, mode, land: forecast.land });

    const canvas = document.createElement("canvas");
    if (!swipeEnabled) {
      paintGrid(canvas, slice, mode, forecast.land);
    } else {
      const obsCanvas = document.createElement("canvas");
      const mlCanvas = document.createElement("canvas");
      const obsSlice =
        timelineStep <= 0
          ? sliceLead(forecast.history, histIdx)
          : sliceLead(forecast.obs, lead);
      const mlSlice =
        timelineStep <= 0
          ? sliceLead(forecast.history, histIdx)
          : sliceLead(forecast.ml, lead);
      paintGrid(obsCanvas, obsSlice, "sic", forecast.land);
      paintGrid(mlCanvas, mlSlice, "sic", forecast.land);

      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      const splitX = Math.round((swipeSplit / 100) * W);
      ctx.drawImage(obsCanvas, 0, 0);
      if (splitX < W) {
        ctx.drawImage(
          mlCanvas,
          splitX,
          0,
          W - splitX,
          H,
          splitX,
          0,
          W - splitX,
          H
        );
      }
      ctx.fillStyle = "#06b6d4";
      ctx.fillRect(Math.max(0, splitX - 1), 0, 1.5, H);
    }

    const url = canvas.toDataURL();
    const polarProj = mapRef.current?.getView().getProjection();
    rasterLayerRef.current.setSource(
      new ImageStatic({
        url,
        imageExtent: scenario.extent,
        projection: polarProj,
        interpolate: false,
      })
    );
  }, [
    scenario,
    forecast,
    polarRiskFields,
    uncertaintyGrid,
    extraGrid,
    activeLayer,
    timelineStep,
    swipeEnabled,
    swipeSplit,
  ]);

  // 6b. Update Predicted Sea-Ice Contours (15% Edge, 40% Heavy Pack) & Sea-Ice Drift Vectors Layer
  useEffect(() => {
    const src = iceDynamicsSourceRef.current;
    src.clear();
    if (!forecast?.ice_contours?.length) return;

    const leadIdx = Math.max(0, Math.min(6, timelineStep <= 0 ? 4 : timelineStep - 1));
    const contourObj = forecast.ice_contours[leadIdx] || forecast.ice_contours[4];
    if (!contourObj) return;

    const contourTolM = canvasProfile2d.polylineToleranceM;
    const contourMaxPts = canvasProfile2d.isMobile ? 96 : 240;

    if (showIceContours) {
      // 1. Observed D0 15% Ice-Edge Reference Contour
      if (contourObj.edge15_d0?.length > 2) {
        const d0Simplified = simplifyPolyline2D(
          contourObj.edge15_d0,
          contourTolM,
          contourMaxPts
        );
        const d0EdgeFeat = new Feature({
          geometry: new LineString(d0Simplified),
        });
        d0EdgeFeat.setStyle(ICE_EDGE_D0_STYLE);
        src.addFeature(d0EdgeFeat);
      }

      // 2. U-Net Predicted 15% Navigable Ice-Edge Contour at Lead +kd
      if (contourObj.edge15_pred?.length > 2) {
        const predSimplified = simplifyPolyline2D(
          contourObj.edge15_pred,
          contourTolM,
          contourMaxPts
        );
        const predEdgeFeat = new Feature({
          geometry: new LineString(predSimplified),
        });
        predEdgeFeat.setStyle(ICE_EDGE_PRED_STYLE);
        src.addFeature(predEdgeFeat);

        const midIdx = Math.floor(predSimplified.length * 0.35);
        if (predSimplified[midIdx]) {
          const lblFeat = new Feature({
            geometry: new Point(predSimplified[midIdx]),
          });
          lblFeat.setStyle(
            new Style({
              text: new TextStyle({
                text: `PREDICTED 15% ICE EDGE (+${contourObj.lead_days}D)`,
                font: "600 9.5px 'JetBrains Mono', monospace",
                fill: new Fill({ color: "#7dd3fc" }),
                stroke: new Stroke({ color: "#07090e", width: 3 }),
                offsetY: -9,
              }),
            })
          );
          src.addFeature(lblFeat);
        }
      }

      // 3. U-Net Predicted 40% Heavy Pack-Ice Hazard Boundary at Lead +kd
      if (contourObj.heavy40_pred?.length > 2) {
        const heavySimplified = simplifyPolyline2D(
          contourObj.heavy40_pred,
          contourTolM,
          contourMaxPts
        );
        const heavyFeat = new Feature({
          geometry: new LineString(heavySimplified),
        });
        heavyFeat.setStyle(HEAVY_PACK_PRED_STYLE);
        src.addFeature(heavyFeat);

        const hIdx = Math.floor(contourObj.heavy40_pred.length * 0.62);
        if (contourObj.heavy40_pred[hIdx]) {
          const hLbl = new Feature({
            geometry: new Point(contourObj.heavy40_pred[hIdx]),
          });
          hLbl.setStyle(
            new Style({
              text: new TextStyle({
                text: `PREDICTED ≥40% HEAVY PACK BOUNDARY (+${contourObj.lead_days}D)`,
                font: "600 9.5px 'JetBrains Mono', monospace",
                fill: new Fill({ color: "#fda4af" }),
                stroke: new Stroke({ color: "#07090e", width: 3 }),
                offsetY: 11,
              }),
            })
          );
          src.addFeature(hLbl);
        }
      }
    }

    // 4. Predicted Sea-Ice Drift Velocity Vectors (Arrows across Marginal & Pack Ice Zone)
    if (showIceVectors && contourObj.vectors?.length) {
      for (const vec of contourObj.vectors) {
        const dx = vec.x1 - vec.x0;
        const dy = vec.y1 - vec.y0;
        const len = Math.hypot(dx, dy);
        if (len < 5000) continue;

        const ux = dx / len;
        const uy = dy / len;
        const headLen = Math.min(22000, len * 0.32);
        const wingX1 = vec.x1 - ux * headLen - uy * (headLen * 0.48);
        const wingY1 = vec.y1 - uy * headLen + ux * (headLen * 0.48);
        const wingX2 = vec.x1 - ux * headLen + uy * (headLen * 0.48);
        const wingY2 = vec.y1 - uy * headLen - ux * (headLen * 0.48);

        const shaftFeat = new Feature({
          geometry: new LineString([
            [vec.x0, vec.y0],
            [vec.x1, vec.y1],
          ]),
        });
        const headFeat = new Feature({
          geometry: new LineString([
            [wingX1, wingY1],
            [vec.x1, vec.y1],
            [wingX2, wingY2],
          ]),
        });

        const vStyle =
          vec.deltaSic > 0.03 ? DRIFT_VEC_EXPAND_STYLE : DRIFT_VEC_RECEDE_STYLE;
        shaftFeat.setStyle(vStyle);
        headFeat.setStyle(vStyle);
        src.addFeature(shaftFeat);
        src.addFeature(headFeat);
      }
    }

    // 5. Speed & Direction Badges on 2D Chart (Animated short wind wisps are drawn in pulseSourceRef)
    if (showWeatherFigures && weatherOverlays) {
      if (weatherOverlays.windBadges?.length) {
        for (const wb of weatherOverlays.windBadges) {
          const wbFeat = new Feature({
            geometry: new Point([wb.xm, wb.ym]),
            inspect: wb.inspect,
          });
          const badgeText = wb.isPrimaryCallout
            ? `${wb.name}\n${wb.speedKmh} km/h ${wb.arrow} ${wb.compass}`
            : `${wb.name}\n${wb.speedKmh} ${wb.arrow}`;
          wbFeat.setStyle(
            new Style({
              image: new CircleStyle({
                radius: wb.isPrimaryCallout ? 4.2 : 3.2,
                fill: new Fill({
                  color: wb.isPrimaryCallout ? "#38bdf8" : "#7dd3fc",
                }),
                stroke: new Stroke({ color: "#07090e", width: 1.6 }),
              }),
              text: new TextStyle({
                text: badgeText,
                offsetY: -18,
                font: wb.isPrimaryCallout
                  ? "700 10px 'Inter', 'JetBrains Mono', sans-serif"
                  : "600 9.5px 'Inter', 'JetBrains Mono', sans-serif",
                fill: new Fill({
                  color: wb.isPrimaryCallout ? "#f8fafc" : "#bae6fd",
                }),
                backgroundFill: new Fill({
                  color: wb.isPrimaryCallout
                    ? "rgba(15, 23, 42, 0.92)"
                    : "rgba(14, 116, 144, 0.32)",
                }),
                backgroundStroke: new Stroke({
                  color: wb.isPrimaryCallout
                    ? "rgba(148, 163, 184, 0.45)"
                    : "rgba(125, 211, 252, 0.52)",
                  width: 1.1,
                }),
                padding: [3, 6, 3, 6],
              }),
            })
          );
          src.addFeature(wbFeat);
        }
      }
    }
  }, [
    forecast,
    timelineStep,
    showIceContours,
    showIceVectors,
    showWeatherFigures,
    weatherOverlays,
    canvasProfile2d,
  ]);

  // 6c. Viewport- and Zoom-Adaptive Ice Shelf & Coastline Polygon Simplification for 2D Canvas
  useEffect(() => {
    const raw = rawLandGeoJsonRef.current;
    if (!raw || !landGeoJsonReady) return;
    const { featureCollection, stats } = simplifyGeoJsonIceShelves(
      raw,
      canvasProfile2d.iceShelfToleranceM
    );
    const features = LAND_GEOJSON_FORMAT.readFeatures(featureCollection);
    const src = landSourceRef.current;
    src.clear(true);
    src.addFeatures(features);
    if (typeof window !== "undefined") {
      window.__ARGOS_PERF__ = {
        ...(window.__ARGOS_PERF__ || {}),
        olViewportTier: canvasProfile2d.tier,
        olPixelRatio: canvasProfile2d.pixelRatio,
        olIceShelfToleranceM: canvasProfile2d.iceShelfToleranceM,
        olIceShelfFeatures: stats.iceShelfFeatures,
        olIceShelfVerticesRaw: stats.originalVertices,
        olIceShelfVerticesSimplified: stats.simplifiedVertices,
        olIceShelfReductionPct: stats.reductionPct,
      };
    }
  }, [landGeoJsonReady, canvasProfile2d]);

  // 7. Update Real-World Antarctic Research Stations & Waypoint Gates Layer
  useEffect(() => {
    const src = stationSourceRef.current;
    src.clear();
    if (!scenario || !showStations) return;

    const stationConfigs = [
      {
        key: "ice_entry",
        title: "56°S PACK-ICE ENTRY GATE",
        sub: "56.00°S, 52.50°E · Indian Sector Gate",
        primary: true,
        color: "#06b6d4",
      },
      {
        key: "bharati",
        title: "BHARATI STATION (INDIA · NCPOR)",
        sub: "69.41°S, 76.19°E · Larsemann Hills, Prydz Bay",
        primary: true,
        color: "#f43f5e",
      },
      {
        key: "maitri",
        title: "MAITRI STATION (INDIA · NCPOR)",
        sub: "70.77°S, 11.73°E · Schirmacher Oasis",
        primary: true,
        color: "#f43f5e",
      },
      {
        key: "davis",
        title: "DAVIS (AUS · AAD)",
        sub: "68.58°S, 77.97°E · Vestfold Hills",
        primary: false,
        color: "#10b981",
      },
      {
        key: "mawson",
        title: "MAWSON (AUS · AAD)",
        sub: "67.60°S, 62.87°E · Holme Bay",
        primary: false,
        color: "#10b981",
      },
      {
        key: "syowa",
        title: "SYOWA (JPN · NIPR)",
        sub: "69.00°S, 39.58°E · Lützow-Holm Bay",
        primary: false,
        color: "#10b981",
      },
    ];

    for (const cfg of stationConfigs) {
      const st = scenario.stations?.[cfg.key];
      if (!st || !st.in_grid) continue;
      const feat = new Feature({
        geometry: new Point([st.x_m, st.y_m]),
        name: cfg.title,
        inspect: {
          kind: "Antarctic Research Station / Gate",
          title: st.name || cfg.title,
          subtitle: `${st.country} · ${Math.abs(st.lat).toFixed(2)}°S, ${Math.abs(
            st.lon
          ).toFixed(2)}°E`,
          metrics: [
            { label: "Operational Role", value: st.role },
            { label: "Grid Cell (Row, Col)", value: `(${st.row}, ${st.col})` },
            { label: "Projection", value: "EPSG:3412 South Polar" },
          ],
        },
      });
      feat.setStyle(
        new Style({
          image: new CircleStyle({
            radius: cfg.primary ? 6 : 4.5,
            fill: new Fill({ color: cfg.color }),
            stroke: new Stroke({ color: "#f8fafc", width: cfg.primary ? 2 : 1.5 }),
          }),
          text: new TextStyle({
            text: cfg.primary ? `${cfg.title}\n${cfg.sub}` : cfg.title,
            offsetY: cfg.primary ? -18 : -12,
            font: cfg.primary
              ? "600 10px 'JetBrains Mono', monospace"
              : "500 9.5px 'JetBrains Mono', monospace",
            fill: new Fill({
              color: cfg.primary ? "#f8fafc" : "#cbd5e1",
            }),
            stroke: new Stroke({ color: "#07090e", width: 3.2 }),
          }),
        })
      );
      src.addFeature(feat);
    }

    // Also render Overland Traverses / Station Roads in 2D when showRoads is active
    if (showRoads && scenario.traverses?.length) {
      for (const tr of scenario.traverses) {
        if (!tr.coords_xy || tr.coords_xy.length < 2) continue;
        const trFeat = new Feature({
          geometry: new LineString(tr.coords_xy),
          inspect: {
            kind: "Antarctic Overland Ice-Sheet Traverse / Road",
            title: tr.name,
            subtitle: `${tr.surface} · Distance ${tr.distance_km} km`,
            metrics: [
              { label: "Route Type", value: tr.surface },
              { label: "Length", value: `${tr.distance_km} km` },
              { label: "Notes", value: tr.description },
            ],
          },
        });
        trFeat.setStyle(
          new Style({
            stroke: new Stroke({
              color: "rgba(251, 191, 36, 0.85)",
              width: 2.2,
              lineDash: [5, 4],
            }),
          })
        );
        src.addFeature(trFeat);
      }
    }

    // Render User-Selected Destination Pin on 2D Chart as well
    if (selectedDestination) {
      const destInspect = {
        kind: "Selected Custom Destination",
        title:
          selectedDestination.custom_name ||
          selectedDestination.nearest_feature ||
          "Selected Map Destination",
        subtitle: `${Math.abs(selectedDestination.lat).toFixed(
          3
        )}°S, ${Math.abs(selectedDestination.lon).toFixed(3)}°${
          selectedDestination.lon >= 0 ? "E" : "W"
        }`,
        metrics: [
          {
            label: "Surface Classification",
            value: selectedDestination.surface_type || "Polar Surface",
          },
          {
            label: "Elevation / Ocean Depth",
            value: `${selectedDestination.elevation_m >= 0 ? "+" : ""}${
              selectedDestination.elevation_m ?? 0
            } m`,
          },
          {
            label: "Local Sea-Ice Concentration",
            value: selectedDestination.is_land
              ? "Land / Ice Shelf"
              : `${selectedDestination.sic_pct ?? 0}% SIC`,
          },
          {
            label: "Distance from Ship / Start",
            value: `${selectedDestination.direct_distance_km ?? "—"} km (${
              selectedDestination.direct_distance_nm ?? "—"
            } NM)`,
          },
        ],
      };

      const dPin = new Feature({
        geometry: new Point([selectedDestination.x_m, selectedDestination.y_m]),
        inspect: destInspect,
      });
      dPin.setStyle(
        new Style({
          image: new CircleStyle({
            radius: 7.5,
            fill: new Fill({ color: "#ec4899" }),
            stroke: new Stroke({ color: "#fdf2f8", width: 2.5 }),
          }),
          text: new TextStyle({
            text: `DESTINATION PIN: ${
              selectedDestination.custom_name ||
              selectedDestination.nearest_feature ||
              "SELECTED POINT"
            }\n${Math.abs(selectedDestination.lat).toFixed(2)}°S, ${Math.abs(
              selectedDestination.lon
            ).toFixed(2)}°E (${selectedDestination.direct_distance_km ?? "—"} km)`,
            offsetY: -22,
            font: "600 10px 'JetBrains Mono', monospace",
            fill: new Fill({ color: "#fbcfe8" }),
            stroke: new Stroke({ color: "#07090e", width: 3.4 }),
          }),
        })
      );
      src.addFeature(dPin);

      // If destination is inland, draw dashed overland link from coastal ship anchorage to destination pin on 2D chart
      if (
        selectedDestination.is_land &&
        selectedDestination.nav_x_m != null &&
        selectedDestination.nav_y_m != null
      ) {
        const linkFeat = new Feature({
          geometry: new LineString([
            [selectedDestination.nav_x_m, selectedDestination.nav_y_m],
            [selectedDestination.x_m, selectedDestination.y_m],
          ]),
        });
        linkFeat.setStyle(
          new Style({
            stroke: new Stroke({
              color: "#f43f5e",
              width: 2.2,
              lineDash: [5, 4],
            }),
          })
        );
        src.addFeature(linkFeat);
      }
    }
  }, [scenario, showStations, showRoads, selectedDestination]);

  // Compute active ship step index and smoothly interpolated live ship telemetry
  const activeShipIdx = useMemo(() => {
    const fcXy = routeData?.forecast_aware?.xy;
    if (!fcXy || fcXy.length < 2) return 0;
    return Math.max(0, Math.min(fcXy.length - 1, Math.round(smoothShipStep)));
  }, [routeData, smoothShipStep]);

  const activeShipTelemetry = useMemo(() => {
    const fcXy = routeData?.forecast_aware?.xy;
    const fcStepTel =
      routeData?.forecast_aware?.metrics?.telemetry ||
      routeData?.forecast_aware?.metrics?.step_telemetry ||
      [];
    if (!fcXy || fcXy.length < 2) return null;

    const maxIdx = fcXy.length - 1;
    const s = Math.max(0, Math.min(maxIdx, smoothShipStep));
    const i0 = Math.min(fcXy.length - 2, Math.floor(s));
    const i1 = i0 + 1;
    const frac = s - i0;

    const c0 = fcXy[i0];
    const c1 = fcXy[i1] || c0;
    const x_m = c0[0] + (c1[0] - c0[0]) * frac;
    const y_m = c0[1] + (c1[1] - c0[1]) * frac;

    // Smooth lookahead point along route polyline for fluid vessel heading orientation
    const sLook = Math.min(maxIdx, s + 0.75);
    const l0 = Math.min(fcXy.length - 2, Math.floor(sLook));
    const l1 = l0 + 1;
    const lFrac = sLook - l0;
    let next_x_m =
      fcXy[l0][0] + (fcXy[l1][0] - fcXy[l0][0]) * lFrac;
    let next_y_m =
      fcXy[l0][1] + (fcXy[l1][1] - fcXy[l0][1]) * lFrac;
    if (Math.hypot(next_x_m - x_m, next_y_m - y_m) < 10) {
      next_x_m = x_m + (c1[0] - c0[0]);
      next_y_m = y_m + (c1[1] - c0[1]);
    }

    const tel0 = fcStepTel[i0] || {};
    const tel1 = fcStepTel[i1] || tel0;
    const [lon, lat] = proj4("EPSG:3412", "EPSG:4326", [x_m, y_m]);

    const h0 = tel0.hour ?? i0 * 2.1;
    const h1 = tel1.hour ?? i1 * 2.1;
    const hour = Number((h0 + (h1 - h0) * frac).toFixed(1));

    const sic0 = tel0.sic ?? 0.08;
    const sic1 = tel1.sic ?? sic0;
    const sic = sic0 + (sic1 - sic0) * frac;

    const sp0 = tel0.speed_kmh ?? 22.5;
    const sp1 = tel1.speed_kmh ?? sp0;
    const speed_kmh = Number((sp0 + (sp1 - sp0) * frac).toFixed(1));

    const cog0 = tel0.cog_deg ?? 165;
    const cog1 = tel1.cog_deg ?? cog0;
    const dCog = ((cog1 - cog0 + 540) % 360) - 180;
    const cog_deg = Math.round((cog0 + dCog * frac + 360) % 360);

    const cp0 = tel0.ml_caution_prob ?? Math.min(0.95, sic0 * 0.8 + 0.04);
    const cp1 = tel1.ml_caution_prob ?? cp0;
    const ml_caution_prob = Number((cp0 + (cp1 - cp0) * frac).toFixed(3));
    const caution_level =
      ml_caution_prob >= 0.78
        ? "NO-GO / CRITICAL"
        : ml_caution_prob >= 0.56
        ? "HIGH CAUTION"
        : ml_caution_prob >= 0.32
        ? "MODERATE CAUTION"
        : "LOW / SAFE";
    const caution_short =
      ml_caution_prob >= 0.78
        ? "CRITICAL"
        : ml_caution_prob >= 0.56
        ? "HIGH"
        : ml_caution_prob >= 0.32
        ? "CAUTION"
        : "SAFE";
    const caution_color =
      ml_caution_prob >= 0.78
        ? "#f43f5e"
        : ml_caution_prob >= 0.56
        ? "#fb923c"
        : ml_caution_prob >= 0.32
        ? "#fbbf24"
        : "#10b981";

    const nb0 = tel0.nearest_berg_km ?? tel0.nearest_iceberg_km ?? 120;
    const nb1 = tel1.nearest_berg_km ?? tel1.nearest_iceberg_km ?? nb0;
    const nearest_iceberg_km = Number((nb0 + (nb1 - nb0) * frac).toFixed(1));
    const nearest_iceberg_id =
      tel0.nearest_berg_id || tel0.nearest_iceberg_id || "D-28";

    return {
      idx: Math.round(s),
      smoothStep: s,
      segIdx: i0,
      segFrac: frac,
      totalSteps: fcXy.length,
      progressPct: Math.round((s / Math.max(1, maxIdx)) * 100),
      x_m,
      y_m,
      next_x_m,
      next_y_m,
      row: tel0.row ?? shipPos?.row ?? 0,
      col: tel0.col ?? shipPos?.col ?? 0,
      lon,
      lat,
      hour,
      sic,
      speed_kmh,
      cog_deg,
      ml_caution_prob,
      caution_level,
      caution_short,
      caution_color,
      nearest_iceberg_id,
      nearest_iceberg_km,
    };
  }, [routeData, smoothShipStep, shipPos]);

  // "Choose Where I Want to Go" — Pick Destination on 3D or 2D Map or from Search
  async function handlePickDestinationPoint({
    lon,
    lat,
    x_m,
    y_m,
    custom_name = null,
    autoRoute = true,
  }) {
    try {
      setLoadingDestInfo(true);
      const startKey = leg.split("->")[0] || "ice_entry";
      const info = await getJSON("/api/location-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lon,
          lat,
          x_m,
          y_m,
          date,
          lead: Math.max(0, Math.min(6, timelineStep - 1)),
          start_key: startKey,
          from_row: activeShipTelemetry?.row ?? shipPos?.row ?? null,
          from_col: activeShipTelemetry?.col ?? shipPos?.col ?? null,
        }),
      });
      const enriched = {
        ...info,
        custom_name: custom_name || info.nearest_feature,
        updatedAt: Date.now(),
      };
      setSelectedDestination(enriched);
      setIsSelectingDestination(false);
      if (autoRoute) {
        setShowRoutes(true);
        setCustomDestination(enriched);
        setShipStepIdx(null);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to inspect selected destination");
    } finally {
      setLoadingDestInfo(false);
    }
  }

  function handleActivateRouteToDestination(destObj = selectedDestination) {
    if (!destObj) return;
    const nextDest = {
      ...destObj,
      updatedAt: Date.now(),
    };
    setSelectedDestination(nextDest);
    setCustomDestination(nextDest);
    setShowRoutes(true);
    setIsSelectingDestination(false);
    setShipStepIdx(null);
    handleFocusMapCoord(destObj.x_m, destObj.y_m, false);
  }

  useEffect(() => {
    isSelectingDestRef.current = isSelectingDestination;
    handlePickDestinationRef.current = handlePickDestinationPoint;
  });

  function handleClearDestination() {
    setSelectedDestination(null);
    setCustomDestination(null);
    setIsSelectingDestination(false);
    setShipStepIdx(null);
  }

  // Search Location by name, station, mountain, ice shelf, or "lat, lon" coordinates
  function handleSearchInput(val) {
    setSearchQuery(val);
    const q = val.trim();
    if (!q) {
      setSearchResults(scenario?.searchable_locations?.slice(0, 8) || []);
      return;
    }

    // Check if user entered coordinates e.g. "-68.5, 75.2" or "68.5S 75.2E"
    const coordMatch = q.match(
      /^(-?\d+(?:\.\d+)?)\s*°?\s*([NSns])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EWew])?$/
    );
    const list = [];
    if (coordMatch) {
      let latNum = parseFloat(coordMatch[1]);
      const ns = (coordMatch[2] || "S").toUpperCase();
      if (ns === "S" && latNum > 0) latNum = -latNum;
      let lonNum = parseFloat(coordMatch[3]);
      const ew = (coordMatch[4] || "E").toUpperCase();
      if (ew === "W" && lonNum > 0) lonNum = -lonNum;
      const [xm, ym] = proj4("EPSG:4326", "EPSG:3412", [lonNum, latNum]);
      list.push({
        id: `coord-${latNum}-${lonNum}`,
        name: `Coordinates ${Math.abs(latNum).toFixed(2)}°S, ${Math.abs(
          lonNum
        ).toFixed(2)}°${lonNum >= 0 ? "E" : "W"}`,
        category: "Custom Lat/Lon Coordinate",
        lat: latNum,
        lon: lonNum,
        x_m: xm,
        y_m: ym,
        description: "Direct geographic coordinate inside polar stereographic sector",
      });
    }

    const catalog = scenario?.searchable_locations || [];
    const ql = q.toLowerCase();
    for (const item of catalog) {
      if (
        item.name.toLowerCase().includes(ql) ||
        item.category.toLowerCase().includes(ql) ||
        (item.description && item.description.toLowerCase().includes(ql))
      ) {
        list.push(item);
      }
    }
    setSearchResults(list.slice(0, 10));
  }

  function handleFocusMapCoord(xm, ym, closeUp = false) {
    setAutoFollowShip(false);
    if (viewMode === "3d" && map3DRef.current) {
      map3DRef.current.focusMapCoord(xm, ym, closeUp);
    }
    if (mapRef.current) {
      mapRef.current.getView().animate({
        center: [xm, ym],
        zoom: closeUp ? 4.4 : 3.4,
        duration: 420,
      });
    }
  }

  // Camera sector & ship focus helpers (works across both 3D Map and 2D Chart)
  function handleFocusMapSector(sector) {
    if (!scenario) return;
    setAutoFollowShip(false);
    if (sector === "full") {
      if (viewMode === "3d" && map3DRef.current) {
        map3DRef.current.resetView();
      }
      if (mapRef.current) {
        mapRef.current
          .getView()
          .fit(scenario.extent, { padding: [20, 20, 20, 20], duration: 420 });
      }
    } else if (sector === "prydz") {
      const bharati = scenario.stations?.bharati;
      const center = bharati
        ? [bharati.x_m, bharati.y_m + 200000]
        : [2200000, 900000];
      handleFocusMapCoord(center[0], center[1], false);
    } else if (sector === "maitri") {
      const maitri = scenario.stations?.maitri;
      const center = maitri
        ? [maitri.x_m + 200000, maitri.y_m + 200000]
        : [800000, 2100000];
      handleFocusMapCoord(center[0], center[1], false);
    } else if (sector === "ship" && activeShipTelemetry) {
      handleFocusMapCoord(
        activeShipTelemetry.x_m,
        activeShipTelemetry.y_m,
        true
      );
    }
  }

  function handleZoomToShip(closeUp = true) {
    const fcXy = routeData?.forecast_aware?.xy;
    const targetXm =
      activeShipTelemetry?.x_m ??
      (fcXy && fcXy.length > 0 ? fcXy[0][0] : scenario?.stations?.bharati?.x_m);
    const targetYm =
      activeShipTelemetry?.y_m ??
      (fcXy && fcXy.length > 0 ? fcXy[0][1] : scenario?.stations?.bharati?.y_m);
    if (targetXm == null || targetYm == null) return;

    setShowRoutes(true);
    setShowShipBridge(true);

    if (map3DRef.current) {
      map3DRef.current.focusMapCoord(targetXm, targetYm, closeUp);
    }
    if (mapRef.current) {
      const view = mapRef.current.getView();
      view.animate({
        center: [targetXm, targetYm],
        zoom: closeUp ? 5.2 : 3.8,
        duration: 450,
      });
    }
  }

  // Keep camera centered on ship when Auto-Follow Ship is enabled (3D + 2D)
  useEffect(() => {
    if (!autoFollowShip || !activeShipTelemetry) return;
    if (viewMode === "3d" && map3DRef.current) {
      map3DRef.current.focusMapCoord(
        activeShipTelemetry.x_m,
        activeShipTelemetry.y_m,
        false
      );
    }
    if (mapRef.current) {
      mapRef.current.getView().animate({
        center: [activeShipTelemetry.x_m, activeShipTelemetry.y_m],
        duration: 240,
      });
    }
  }, [autoFollowShip, activeShipTelemetry, viewMode]);

  // 8. Static Calculated Ship Avoidance Path, Dynamic Course Corrections & High-Risk Ice Exclusion Zones
  // Decoupled from high-frequency ship sailing telemetry so waypoint polylines are never rebuilt per animation tick.
  useEffect(() => {
    const src = routeSourceRef.current;
    src.clear(true);
    if (!routeData || !showRoutes) return;

    const polyTolM = canvasProfile2d.polylineToleranceM;
    const polyMaxPts = canvasProfile2d.isMobile ? 72 : 220;
    let rawPolyVertices = 0;
    let simplifiedPolyVertices = 0;
    const simplifyRoute = (pts) => {
      if (!pts || pts.length <= 2) return pts || [];
      rawPolyVertices += pts.length;
      const out = simplifyPolyline2D(pts, polyTolM, polyMaxPts);
      simplifiedPolyVertices += out.length;
      return out;
    };

    const stXy = routeData.static?.xy;
    const stMetrics = routeData.static?.metrics;
    const fcXy = routeData.forecast_aware?.xy;
    const fcMetrics = routeData.forecast_aware?.metrics;
    const courseCorrections = routeData.course_corrections || [];
    const hazardZones = routeData.projected_hazard_zones || [];
    const deviationPoly = routeData.deviation_polygon;

    // 0. Avoidance Deviation Envelope (shaded region between naive path and optimal path)
    if (showCourseCorrections && deviationPoly && deviationPoly.length > 4) {
      const envRing = simplifyPolygonRing2D(deviationPoly, polyTolM);
      const envFeat = new Feature({
        geometry: new Polygon([envRing]),
      });
      envFeat.setStyle(DEVIATION_POLY_STYLE);
      src.addFeature(envFeat);
    }

    // 0b. Projected High-Risk Ice Exclusion Zones (polygons circumvented by optimal route)
    if (showCourseCorrections && hazardZones.length > 0) {
      for (const hz of hazardZones) {
        if (!hz.polygon_xy || hz.polygon_xy.length < 4) continue;
        const hzInspect = {
          kind: "Projected High-Risk Pack-Ice Zone",
          title: `${hz.id} · Circumvented Ice Hazard`,
          subtitle: `${Math.abs(hz.lat).toFixed(2)}°S, ${Math.abs(
            hz.lon
          ).toFixed(2)}°E · Radius ${hz.radius_km} km`,
          metrics: [
            {
              label: "Projected Peak SIC",
              value: `${Math.round(hz.peak_sic * 100)}% SIC (Severe Hull Resistance)`,
            },
            {
              label: "Mean Zone Concentration",
              value: `${Math.round(hz.mean_sic * 100)}% SIC (${hz.cells} cells)`,
            },
            {
              label: "Navigation Action",
              value: "Dynamic A* Course Alteration Applied",
            },
          ],
        };
        const hzPolyFeat = new Feature({
          geometry: new Polygon([simplifyPolygonRing2D(hz.polygon_xy, polyTolM)]),
          inspect: hzInspect,
        });
        hzPolyFeat.setStyle(HAZARD_POLY_STYLE);
        src.addFeature(hzPolyFeat);

        const hzLblFeat = new Feature({
          geometry: new Point([hz.x_m, hz.y_m]),
          inspect: hzInspect,
        });
        hzLblFeat.setStyle(
          new Style({
            text: new TextStyle({
              text: `HIGH-RISK ICE ${hz.id} (${Math.round(hz.peak_sic * 100)}% SIC)`,
              font: "600 8.5px 'JetBrains Mono', monospace",
              fill: new Fill({ color: "#fda4af" }),
              stroke: new Stroke({ color: "#07090e", width: 3 }),
            }),
          })
        );
        src.addFeature(hzLblFeat);
      }
    }

    // A. Naive Static Climatology Route (Planned without synoptic U-Net forecast)
    if (stXy && stXy.length > 1) {
      const stSimple = simplifyRoute(stXy);
      const stFeat = new Feature({
        geometry: new LineString(stSimple),
        inspect: {
          kind: "Naive Baseline Corridor",
          title: "Static Historical Climatology Route",
          subtitle: `Ignores synoptic pack-ice ridge & tabular iceberg drift`,
          metrics: [
            {
              label: "Heavy-Ice Exposure (≥40% SIC)",
              value: `${stMetrics?.heavy_ice_hours ?? "—"} hours`,
            },
            {
              label: "Total Transit Duration",
              value: `${stMetrics?.hours ?? "—"} hours`,
            },
            {
              label: "Peak Observed SIC Encountered",
              value: stMetrics?.max_sic
                ? `${Math.round(stMetrics.max_sic * 100)}% SIC`
                : "—",
            },
          ],
        },
      });
      stFeat.setStyle(CLIMATOLOGY_LINE_STYLE);
      src.addFeature(stFeat);

      // Highlight High-Risk Heavy Pack-Ice Segments (≥40% SIC) along the Naive Climatology Route
      const highRiskPts = stMetrics?.high_risk || [];
      if (highRiskPts.length > 0) {
        const riskCoords = simplifyRoute(highRiskPts.map((pt) => [pt.x_m, pt.y_m]));
        if (riskCoords.length > 1) {
          const hazardLine = new Feature({
            geometry: new LineString(riskCoords),
          });
          hazardLine.setStyle(HAZARD_LINE_STYLE);
          src.addFeature(hazardLine);
        }

        // Place a clear hazard callout marker in the middle of the pack-ice trap
        const worstPt = highRiskPts.reduce(
          (best, cur) => (cur.sic > best.sic ? cur : best),
          highRiskPts[0]
        );
        const trapFeat = new Feature({
          geometry: new Point([worstPt.x_m, worstPt.y_m]),
          inspect: {
            kind: "Pack-Ice Hazard Zone (Naive Route)",
            title: `Climatology Route Encounters ${Math.round(
              worstPt.sic * 100
            )}% Pack Ice`,
            subtitle: `${Math.abs(worstPt.lat).toFixed(2)}°S, ${Math.abs(
              worstPt.lon
            ).toFixed(2)}°E · T+${worstPt.hour}h`,
            metrics: [
              {
                label: "Local Observed SIC",
                value: `${Math.round(worstPt.sic * 100)}% (Heavy Pack Ridge)`,
              },
              {
                label: "Heavy-Ice Penalty",
                value: `${stMetrics.heavy_ice_hours} h in ≥40% SIC`,
              },
              {
                label: "ARGOS Action",
                value: "Calculated U-Net route detours clear of this ridge",
              },
            ],
          },
        });
        trapFeat.setStyle(
          new Style({
            image: new CircleStyle({
              radius: 5.5,
              fill: new Fill({ color: "#f43f5e" }),
              stroke: new Stroke({ color: "#fff1f2", width: 1.75 }),
            }),
            text: new TextStyle({
              text: `CLIMATOLOGY TRAP · ${Math.round(worstPt.sic * 100)}% PACK ICE`,
              offsetY: -13,
              font: "600 9.5px 'JetBrains Mono', monospace",
              fill: new Fill({ color: "#fda4af" }),
              stroke: new Stroke({ color: "#07090e", width: 3.2 }),
            }),
          })
        );
        src.addFeature(trapFeat);
      }
    }

    // B. Calculated Optimal Ship Navigation Path (Static Halo + Optimal Track + Waypoints)
    if (fcXy && fcXy.length > 1) {
      const fcSimple = simplifyRoute(fcXy);

      // Outer safety corridor halo along full optimal route
      const fcCaseFeat = new Feature({
        geometry: new LineString(fcSimple),
      });
      fcCaseFeat.setStyle(ROUTE_HALO_STYLE);
      src.addFeature(fcCaseFeat);

      // Full optimal forecast-aware corridor polyline (completed wake overlays cleanly on shipSourceRef)
      const fcFeat = new Feature({
        geometry: new LineString(fcSimple),
        inspect: {
          kind: "Calculated Ship Avoidance Path",
          title: "U-Net Forecast-Aware A* Corridor",
          subtitle: `Time-dependent 8-neighbor optimal avoidance path (λ = ${wRisk.toFixed(
            2
          )})`,
          metrics: [
            {
              label: "Heavy-Ice Exposure (≥40% SIC)",
              value: `${fcMetrics?.heavy_ice_hours ?? 0} hours`,
            },
            {
              label: "Total Transit Duration",
              value: `${fcMetrics?.hours ?? "—"} hours`,
            },
            {
              label: "Track Distance",
              value: `${fcMetrics?.distance_km ?? "—"} km`,
            },
          ],
        },
      });
      fcFeat.setStyle(ROUTE_OPTIMAL_STYLE);
      src.addFeature(fcFeat);

      // C. Dynamic Course-Correction Vectors & Maneuver Callouts (circumventing high-risk ice zones)
      if (showCourseCorrections && courseCorrections.length > 0) {
        for (const cc of courseCorrections) {
          const ccInspect = {
            kind: "Dynamic Course Correction Maneuver",
            title: `${cc.id}: ${cc.maneuver}`,
            subtitle: `${Math.abs(cc.lat).toFixed(2)}°S, ${Math.abs(
              cc.lon
            ).toFixed(2)}°E · Voyage T+${cc.hour}h`,
            metrics: [
              {
                label: "Hazard Circumvented",
                value: `${cc.reason} (+${cc.deviation_km} km lateral offset)`,
              },
              {
                label: "Sea-Ice Exposure Reduction",
                value: `${Math.round(cc.st_sic * 100)}% SIC → ${Math.round(
                  cc.fc_sic * 100
                )}% SIC (-${cc.sic_reduction_pct}%)`,
              },
              {
                label: "New Optimal Heading",
                value: `COG ${cc.cog_deg}° True`,
              },
            ],
          };

          if (cc.deviation_km >= 18) {
            const vecFeat = new Feature({
              geometry: new LineString([
                [cc.st_x_m, cc.st_y_m],
                [cc.fc_x_m, cc.fc_y_m],
              ]),
              inspect: ccInspect,
            });
            vecFeat.setStyle(COURSE_VEC_STYLE);
            src.addFeature(vecFeat);

            const dx = cc.fc_x_m - cc.st_x_m;
            const dy = cc.fc_y_m - cc.st_y_m;
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len;
            const uy = dy / len;
            const ah = 24000;
            const headFeat = new Feature({
              geometry: new LineString([
                [
                  cc.fc_x_m - ux * ah - uy * (ah * 0.5),
                  cc.fc_y_m - uy * ah + ux * (ah * 0.5),
                ],
                [cc.fc_x_m, cc.fc_y_m],
                [
                  cc.fc_x_m - ux * ah + uy * (ah * 0.5),
                  cc.fc_y_m - uy * ah - ux * (ah * 0.5),
                ],
              ]),
              inspect: ccInspect,
            });
            headFeat.setStyle(COURSE_HEAD_STYLE);
            src.addFeature(headFeat);
          }

          const ccNodeFeat = new Feature({
            geometry: new Point([cc.fc_x_m, cc.fc_y_m]),
            inspect: ccInspect,
          });
          ccNodeFeat.setStyle(
            new Style({
              image: new CircleStyle({
                radius: 5.8,
                fill: new Fill({ color: "#07090e" }),
                stroke: new Stroke({ color: "#fbbf24", width: 2.4 }),
              }),
              text: new TextStyle({
                text: `${cc.id} ${cc.maneuver}\n-${cc.sic_reduction_pct}% ICE RISK · COG ${cc.cog_deg}°`,
                offsetY: -18,
                font: "600 8.5px 'JetBrains Mono', monospace",
                fill: new Fill({ color: "#fde68a" }),
                stroke: new Stroke({ color: "#07090e", width: 3.2 }),
              }),
            })
          );
          src.addFeature(ccNodeFeat);
        }
      }

      // D. Plot Annotated Avoidance Waypoints (WP-1, WP-2, WP-3) along the calculated route
      const waypoints = fcMetrics?.waypoints || [];
      for (const wp of waypoints) {
        if (wp.code === "WP-0" || wp.code === "WP-4") continue;
        const wpFeat = new Feature({
          geometry: new Point([wp.x_m, wp.y_m]),
          inspect: {
            kind: "Calculated Avoidance Waypoint",
            title: wp.label,
            subtitle: `${Math.abs(wp.lat).toFixed(2)}°S, ${Math.abs(
              wp.lon
            ).toFixed(2)}°E · ETA T+${wp.hour}h (Day +${wp.day}d)`,
            metrics: [
              { label: "Course Over Ground (COG)", value: `${wp.cog_deg}° True` },
              { label: "Vessel Speed", value: `${wp.speed_kmh} km/h` },
              {
                label: "Local Sea-Ice Concentration",
                value: `${(wp.sic * 100).toFixed(1)}% SIC`,
              },
            ],
          },
        });
        wpFeat.setStyle(
          new Style({
            image: new CircleStyle({
              radius: 4.2,
              fill: new Fill({ color: "#083344" }),
              stroke: new Stroke({ color: "#22d3ee", width: 2 }),
            }),
            text: new TextStyle({
              text: `${wp.label}\nT+${Math.round(wp.hour)}h · ${Math.round(
                wp.sic * 100
              )}% SIC`,
              offsetY: 16,
              font: "600 8.5px 'JetBrains Mono', monospace",
              fill: new Fill({ color: "#a5f3fc" }),
              stroke: new Stroke({ color: "#07090e", width: 3 }),
            }),
          })
        );
        src.addFeature(wpFeat);
      }
    }

    if (typeof window !== "undefined") {
      const reductionPct =
        rawPolyVertices > 0
          ? Number(
              (
                ((rawPolyVertices - simplifiedPolyVertices) / rawPolyVertices) *
                100
              ).toFixed(1)
            )
          : 0;
      window.__ARGOS_PERF__ = {
        ...(window.__ARGOS_PERF__ || {}),
        olPolylineToleranceM: polyTolM,
        olPolylineVerticesRaw: rawPolyVertices,
        olPolylineVerticesSimplified: simplifiedPolyVertices,
        olPolylineReductionPct: reductionPct,
      };
    }
  }, [
    routeData,
    showRoutes,
    showCourseCorrections,
    wRisk,
    canvasProfile2d,
  ]);

  // 8a. Dedicated High-Frequency Ship Layer (Wake + Oriented Vessel Hull + Radar Ring)
  // Updates independently without invalidating or re-tessellating static waypoint polylines.
  useEffect(() => {
    const src = shipSourceRef.current;
    src.clear(true);
    const fcXy = routeData?.forecast_aware?.xy;
    if (!showRoutes || !fcXy || fcXy.length < 2) return;

    const fcTelemetry = routeData?.forecast_aware?.metrics?.telemetry || [];
    const segIdx = Math.max(
      0,
      Math.min(fcXy.length - 2, activeShipTelemetry?.segIdx ?? activeShipIdx)
    );
    const idx = Math.max(0, Math.min(fcXy.length - 1, activeShipIdx));
    const shipCoord = activeShipTelemetry
      ? [activeShipTelemetry.x_m, activeShipTelemetry.y_m]
      : fcXy[idx] || fcXy[0];
    const nextCoord = activeShipTelemetry
      ? [activeShipTelemetry.next_x_m, activeShipTelemetry.next_y_m]
      : fcXy[Math.min(fcXy.length - 1, idx + 1)] || shipCoord;
    const tel = activeShipTelemetry ||
      fcTelemetry[idx] || {
        lon: 52.5,
        lat: -56.0,
        hour: 0,
        sic: 0,
        speed_kmh: 22.0,
        cog_deg: 145,
      };

    // Completed vessel wake behind ship (RDP-simplified on mobile)
    const rawWake = [...fcXy.slice(0, segIdx + 1), shipCoord];
    const wakeCoords = simplifyPolyline2D(
      rawWake,
      canvasProfile2d.polylineToleranceM,
      canvasProfile2d.isMobile ? 48 : 160
    );
    if (wakeCoords.length > 1) {
      const wakeFeat = new Feature({
        geometry: new LineString(wakeCoords),
      });
      wakeFeat.setStyle(ROUTE_WAKE_STYLE);
      src.addFeature(wakeFeat);
    }

    const dxShip = nextCoord[0] - shipCoord[0];
    const dyShip = nextCoord[1] - shipCoord[1];
    const lenShip = Math.hypot(dxShip, dyShip) || 1;
    const ux = dxShip / lenShip;
    const uy = dyShip / lenShip;
    const px = -uy;
    const py = ux;

    // 1. Ship Radar / Safety Surveillance Ring (68 km radius; adaptive vertex count on mobile)
    const radarRing = [];
    const radarR = 68000;
    const radarSteps = canvasProfile2d.isMobile ? 16 : 32;
    for (let a = 0; a <= radarSteps; a++) {
      const ang = (a / radarSteps) * 2 * Math.PI;
      radarRing.push([
        shipCoord[0] + radarR * Math.cos(ang),
        shipCoord[1] + radarR * Math.sin(ang),
      ]);
    }
    const radarFeat = new Feature({
      geometry: new Polygon([radarRing]),
    });
    radarFeat.setStyle(RADAR_RING_STYLE);
    src.addFeature(radarFeat);

    // 1b. Target Lock Crosshair Ticks around Ship Location
    const crossInner = 72000;
    const crossOuter = 112000;
    for (const [cxDir, cyDir] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const tickFeat = new Feature({
        geometry: new LineString([
          [shipCoord[0] + cxDir * crossInner, shipCoord[1] + cyDir * crossInner],
          [shipCoord[0] + cxDir * crossOuter, shipCoord[1] + cyDir * crossOuter],
        ]),
      });
      tickFeat.setStyle(CROSSHAIR_TICK_STYLE);
      src.addFeature(tickFeat);
    }

    // 2. Ship Velocity / Heading Leader Line
    const leaderFeat = new Feature({
      geometry: new LineString([
        shipCoord,
        [shipCoord[0] + ux * 145000, shipCoord[1] + uy * 145000],
      ]),
    });
    leaderFeat.setStyle(SHIP_LEADER_STYLE);
    src.addFeature(leaderFeat);

    // 2b. Kelvin V-Wave Stern Wake Arms behind 2D Ship Hull
    const wakeArmLen = 115000;
    const wakeSpread = 46000;
    const sternPt = [shipCoord[0] - ux * 42000, shipCoord[1] - uy * 42000];
    const wakeVFeat = new Feature({
      geometry: new LineString([
        [
          sternPt[0] - ux * wakeArmLen + px * wakeSpread,
          sternPt[1] - uy * wakeArmLen + py * wakeSpread,
        ],
        sternPt,
        [
          sternPt[0] - ux * wakeArmLen - px * wakeSpread,
          sternPt[1] - uy * wakeArmLen - py * wakeSpread,
        ],
      ]),
    });
    wakeVFeat.setStyle(SHIP_WAKE_V_STYLE);
    src.addFeature(wakeVFeat);

    // 3. Enlarged High-Visibility Neon Lime-Chartreuse Icebreaker Ship Hull Polygon
    const hullLen = 78000;
    const hullBeam = 33000;
    const bow = [shipCoord[0] + ux * hullLen, shipCoord[1] + uy * hullLen];
    const stbdMid = [
      shipCoord[0] + ux * (hullLen * 0.18) + px * hullBeam,
      shipCoord[1] + uy * (hullLen * 0.18) + py * hullBeam,
    ];
    const stbdStern = [
      shipCoord[0] - ux * (hullLen * 0.78) + px * (hullBeam * 0.88),
      shipCoord[1] - uy * (hullLen * 0.78) + py * (hullBeam * 0.88),
    ];
    const portStern = [
      shipCoord[0] - ux * (hullLen * 0.78) - px * (hullBeam * 0.88),
      shipCoord[1] - uy * (hullLen * 0.78) - py * (hullBeam * 0.88),
    ];
    const portMid = [
      shipCoord[0] + ux * (hullLen * 0.18) - px * hullBeam,
      shipCoord[1] + uy * (hullLen * 0.18) - py * hullBeam,
    ];

    const shipInspect = {
      kind: "PC6 Ice-Strengthened Research Vessel",
      title: scenario?.ship?.name || "RV Polar Explorer",
      subtitle: `${Math.abs(tel.lat).toFixed(2)}°S, ${Math.abs(
        tel.lon
      ).toFixed(2)}°E · Voyage T+${Math.round(tel.hour)}h`,
      metrics: [
        {
          label: "Course & Speed",
          value: `COG ${tel.cog_deg}° · ${tel.speed_kmh} km/h`,
        },
        {
          label: "Local Sea-Ice Concentration",
          value: `${(tel.sic * 100).toFixed(1)}% SIC (Limit 70%)`,
        },
        {
          label: "Active Guidance",
          value: "Following U-Net A* Avoidance Corridor",
        },
      ],
    };

    const hullFeat = new Feature({
      geometry: new Polygon([[bow, stbdMid, stbdStern, portStern, portMid, bow]]),
      inspect: shipInspect,
    });
    hullFeat.setStyle(SHIP_HULL_STYLE);
    src.addFeature(hullFeat);

    const shipLabelFeat = new Feature({
      geometry: new Point(shipCoord),
      inspect: shipInspect,
    });
    shipLabelFeat.setStyle(
      new Style({
        image: new CircleStyle({
          radius: 6.0,
          fill: new Fill({ color: "#fef08a" }),
          stroke: new Stroke({ color: "#1a2e05", width: 2.2 }),
        }),
        text: new TextStyle({
          text: `SHIP: RV POLAR EXPLORER [${Math.abs(tel.lat).toFixed(1)}°S, ${Math.abs(
            tel.lon
          ).toFixed(1)}°E]\nCOG ${tel.cog_deg}° · ${tel.speed_kmh} km/h · ${Math.round(
            tel.sic * 100
          )}% SIC`,
          offsetY: -34,
          font: "700 11px 'JetBrains Mono', monospace",
          fill: new Fill({ color: "#d9f99d" }),
          stroke: new Stroke({ color: "#07090e", width: 4.0 }),
        }),
      })
    );
    src.addFeature(shipLabelFeat);
  }, [
    routeData,
    showRoutes,
    activeShipIdx,
    activeShipTelemetry,
    scenario,
    canvasProfile2d,
  ]);

  // Sync ship position ref for pulse effect without restarting interval every animation tick
  useEffect(() => {
    activeShipPulseRef.current = {
      idx: activeShipIdx,
      telemetry: activeShipTelemetry,
    };
  }, [activeShipIdx, activeShipTelemetry]);

  // 8b. Real-Time Animated Optimal Path Flow Indicator, Expanding Ship Beacon & Windy.com Comet Streaks
  // Strictly paused when viewing 3D Globe or Landing Page, and throttled on mobile viewports.
  useEffect(() => {
    const src = pulseSourceRef.current;
    if (showLanding || viewMode !== "2d") {
      src.clear(true);
      return;
    }
    const hasRoutePulse = Boolean(routeData?.forecast_aware?.xy && showRoutes);
    const hasWindComets = Boolean(
      showWeatherFigures && weatherOverlays?.flowTracks?.length
    );
    if (!hasRoutePulse && !hasWindComets) {
      src.clear(true);
      return;
    }

    let phase = 0;
    const isMobile2d = canvasProfile2d.isMobile;
    const tickMs = isMobile2d ? 220 : 100;
    const beaconSteps = isMobile2d ? 16 : 28;
    const chevronStride = isMobile2d ? 10 : 6;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      phase = (phase + (isMobile2d ? 0.08 : 0.045)) % 1;
      src.clear(true);

      // A. Short Moving Wind & Current Wisps on 2D Chart (Zero Long Static Purple Lines)
      if (hasWindComets) {
        const tracks = weatherOverlays.flowTracks;
        for (let t = 0; t < tracks.length; t++) {
          const ft = tracks[t];
          const pts = ft.pts;
          if (!pts || pts.length < 4) continue;

          const samplePt = (u) => {
            const scaled = Math.max(
              0,
              Math.min(pts.length - 1.0001, u * (pts.length - 1))
            );
            const i0 = Math.floor(scaled);
            const f = scaled - i0;
            const p0 = pts[i0];
            const p1 = pts[i0 + 1] || p0;
            return [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f];
          };

          for (const shift of [0, 0.5]) {
            const localPhase =
              (phase * ft.speedFactor + ft.phaseOffset + shift) % 1;
            const tailLen = 0.12;
            const headT = localPhase;
            const tailT = Math.max(0, headT - tailLen);
            if (headT - tailT < 0.025) continue;

            const pTail = samplePt(tailT);
            const pMid = samplePt(tailT + (headT - tailT) * 0.55);
            const pHead = samplePt(headT);

            const tailFeat = new Feature({
              geometry: new LineString([pTail, pMid]),
            });
            tailFeat.setStyle(
              new Style({
                stroke: new Stroke({
                  color: ft.isCurrentTrack
                    ? "rgba(14, 165, 233, 0.42)"
                    : "rgba(125, 211, 252, 0.38)",
                  width: 1.4,
                }),
              })
            );
            src.addFeature(tailFeat);

            const headArcFeat = new Feature({
              geometry: new LineString([pMid, pHead]),
            });
            headArcFeat.setStyle(
              new Style({
                stroke: new Stroke({
                  color: ft.isCurrentTrack
                    ? "rgba(125, 211, 252, 0.92)"
                    : "rgba(240, 249, 255, 0.92)",
                  width: 2.2,
                }),
              })
            );
            src.addFeature(headArcFeat);

            const tipFeat = new Feature({
              geometry: new Point(pHead),
            });
            tipFeat.setStyle(
              new Style({
                image: new CircleStyle({
                  radius: 1.8,
                  fill: new Fill({
                    color: ft.isCurrentTrack ? "#7dd3fc" : "#f8fafc",
                  }),
                }),
              })
            );
            src.addFeature(tipFeat);
          }
        }
      }

      if (!hasRoutePulse) return;
      const fcXy = routeData.forecast_aware.xy;
      if (!fcXy || fcXy.length < 2) return;

      const liveShip = activeShipPulseRef.current;
      const shipIdx = Math.max(0, Math.min(fcXy.length - 1, liveShip.idx));
      const shipCoord = liveShip.telemetry
        ? [liveShip.telemetry.x_m, liveShip.telemetry.y_m]
        : fcXy[shipIdx];

      // 1. Dual Expanding Sonar Beacon Rings around Ship Location
      for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
        const ringPhase = (phase + ringIdx * 0.5) % 1;
        const radius = 24000 + ringPhase * 92000;
        const alpha = Math.max(0.05, (1 - ringPhase) * 0.75);
        const pts = [];
        for (let a = 0; a <= beaconSteps; a++) {
          const ang = (a / beaconSteps) * 2 * Math.PI;
          pts.push([
            shipCoord[0] + radius * Math.cos(ang),
            shipCoord[1] + radius * Math.sin(ang),
          ]);
        }
        const ringFeat = new Feature({
          geometry: new Polygon([pts]),
        });
        ringFeat.setStyle(
          new Style({
            stroke: new Stroke({
              color: `rgba(163, 230, 53, ${alpha.toFixed(2)})`,
              width: 2.4 - ringPhase * 0.8,
            }),
          })
        );
        src.addFeature(ringFeat);
      }

      // 2. Real-Time Animated Guidance Chevrons Streaming Along Forward Optimal Navigation Path
      const forwardCoords = fcXy.slice(shipIdx);
      if (forwardCoords.length > 2) {
        const offset = Math.floor(phase * chevronStride);
        for (
          let i = Math.max(1, offset);
          i < forwardCoords.length - 1;
          i += chevronStride
        ) {
          const [x0, y0] = forwardCoords[i - 1];
          const [x1, y1] = forwardCoords[i];
          const dx = x1 - x0;
          const dy = y1 - y0;
          const len = Math.hypot(dx, dy);
          if (len < 1000) continue;
          const ux = dx / len;
          const uy = dy / len;
          const wing = 21000;
          const chevCoords = [
            [x1 - ux * wing - uy * (wing * 0.58), y1 - uy * wing + ux * (wing * 0.58)],
            [x1, y1],
            [x1 - ux * wing + uy * (wing * 0.58), y1 - uy * wing - ux * (wing * 0.58)],
          ];
          const chevFeat = new Feature({
            geometry: new LineString(chevCoords),
          });
          chevFeat.setStyle(PULSE_CHEVRON_STYLE);
          src.addFeature(chevFeat);
        }
      }
    }, tickMs);

    return () => clearInterval(timer);
  }, [
    showLanding,
    viewMode,
    routeData,
    showRoutes,
    showWeatherFigures,
    weatherOverlays,
    canvasProfile2d.isMobile,
  ]);

  // 9. Update Real-World Tabular Icebergs, Past Scatterometer Tracks, 7-Day Predicted Paths & Swept Cones
  useEffect(() => {
    const src = icebergSourceRef.current;
    src.clear();
    if (!showIcebergs || !icebergs?.length) return;

    for (const berg of icebergs) {
      const track = berg.track || [];
      const history = berg.history || [];

      // 1. 5-Day Past Scatterometer Observed Track (D-5..D0)
      if (history.length > 1) {
        const histCoords = history.map((pt) => [pt.x_m, pt.y_m]);
        const histFeat = new Feature({
          geometry: new LineString(histCoords),
        });
        histFeat.setStyle(
          new Style({
            stroke: new Stroke({
              color: "rgba(148, 163, 184, 0.65)",
              width: 1.5,
              lineDash: [2, 4],
            }),
          })
        );
        src.addFeature(histFeat);
      }

      // 2. 7-Day Swept Uncertainty Corridor Envelope Polygon + Forecast Track
      const coords = track.map((pt) => {
        if (pt.x_m != null && pt.y_m != null) return [pt.x_m, pt.y_m];
        return proj4("EPSG:4326", "EPSG:3412", [pt.lon, pt.lat]);
      });

      if (coords.length > 1) {
        // Build swept cone corridor envelope from left/right normals along track
        const leftEdge = [];
        const rightEdge = [];
        for (let i = 0; i < track.length; i++) {
          const [cx, cy] = coords[i];
          const [nx, ny] =
            i < track.length - 1 ? coords[i + 1] : coords[i];
          const [px, py] = i > 0 ? coords[i - 1] : coords[i];
          const dx = nx - px;
          const dy = ny - py;
          const len = Math.hypot(dx, dy) || 1;
          const normX = -dy / len;
          const normY = dx / len;
          const rM = (track[i].cone_km || 15) * 1000;
          leftEdge.push([cx + normX * rM, cy + normY * rM]);
          rightEdge.push([cx - normX * rM, cy - normY * rM]);
        }
        const corridorRing = [...leftEdge, ...rightEdge.reverse(), leftEdge[0]];
        const corridorFeat = new Feature({
          geometry: new Polygon([corridorRing]),
        });
        corridorFeat.setStyle(
          new Style({
            fill: new Fill({ color: "rgba(245, 158, 11, 0.09)" }),
            stroke: new Stroke({
              color: "rgba(245, 158, 11, 0.32)",
              width: 1.0,
              lineDash: [3, 3],
            }),
          })
        );
        src.addFeature(corridorFeat);

        const lineFeat = new Feature({
          geometry: new LineString(coords),
        });
        lineFeat.setStyle(
          new Style({
            stroke: new Stroke({
              color: "#f59e0b",
              width: 2.0,
              lineDash: [5, 4],
            }),
          })
        );
        src.addFeature(lineFeat);
      }

      // 3. +3d and +7d Uncertainty Cones & Daily Forecast Tick Markers
      for (const pt of track) {
        if (
          Math.abs(pt.lead_days - 3) < 0.01 ||
          Math.abs(pt.lead_days - 7) < 0.01
        ) {
          const [cx, cy] = [pt.x_m, pt.y_m];
          const rMeters = (pt.cone_km || 20) * 1000;
          const ring = [];
          for (let a = 0; a <= 28; a++) {
            const ang = (a / 28) * 2 * Math.PI;
            ring.push([
              cx + rMeters * Math.cos(ang),
              cy + rMeters * Math.sin(ang),
            ]);
          }
          const coneFeat = new Feature({
            geometry: new Polygon([ring]),
          });
          coneFeat.setStyle(
            new Style({
              fill: new Fill({ color: "rgba(245, 158, 11, 0.12)" }),
              stroke: new Stroke({
                color: "rgba(251, 191, 36, 0.55)",
                width: 1.2,
              }),
            })
          );
          src.addFeature(coneFeat);

          const tickLbl = new Feature({
            geometry: new Point([cx, cy + rMeters]),
          });
          tickLbl.setStyle(
            new Style({
              text: new TextStyle({
                text: `${berg.id} +${Math.round(pt.lead_days)}d (±${Math.round(
                  pt.cone_km
                )}km)`,
                font: "500 8.5px 'JetBrains Mono', monospace",
                fill: new Fill({ color: "rgba(253, 230, 138, 0.88)" }),
                stroke: new Stroke({ color: "#07090e", width: 2.5 }),
                offsetY: -5,
              }),
            })
          );
          src.addFeature(tickLbl);
        }
      }

      // 4. Active Tabular Iceberg Position at current `timelineStep` (moves along history or forecast track!)
      let activePt = { x_m: berg.x_m, y_m: berg.y_m, lon: berg.lon, lat: berg.lat };
      if (timelineStep < 0 && history.length) {
        const targetLead = Math.max(-5, timelineStep);
        const found = history.reduce((best, cur) =>
          Math.abs(cur.lead_days - targetLead) <
          Math.abs(best.lead_days - targetLead)
            ? cur
            : best
        );
        if (found) activePt = found;
      } else if (timelineStep > 0 && track.length) {
        const found = track.reduce((best, cur) =>
          Math.abs(cur.lead_days - timelineStep) <
          Math.abs(best.lead_days - timelineStep)
            ? cur
            : best
        );
        if (found) activePt = found;
      }

      const [bx, by] = [activePt.x_m, activePt.y_m];
      // Render realistic Tabular Iceberg Polygon Footprint (scaled visible block on chart)
      const halfL = ((berg.length_km || 26) * 900);
      const halfW = ((berg.width_km || 15) * 900);
      const rot = 0.45;
      const cR = Math.cos(rot);
      const sR = Math.sin(rot);
      const corners = [
        [-halfL, -halfW * 0.8],
        [halfL * 0.9, -halfW],
        [halfL, halfW * 0.7],
        [-halfL * 0.85, halfW],
        [-halfL, -halfW * 0.8],
      ].map(([dx, dy]) => [
        bx + dx * cR - dy * sR,
        by + dx * sR + dy * cR,
      ]);

      const mlC = berg.ml_caution;
      const cShort = mlC?.caution_short || "CAUTION";
      const cPct = mlC?.probability_pct ?? 54;
      const cColor = mlC?.caution_color || "#f59e0b";
      const topDrivers = (mlC?.feature_attributions || [])
        .slice(0, 3)
        .map((f) => `${f.feature} (${f.share_pct}%)`)
        .join(" · ");

      const inspectPayload = {
        kind: "ML-Assessed Antarctic Tabular Iceberg (USNIC / BYU)",
        title: `${berg.name || `Tabular Berg ${berg.id}`} · ML ${cShort} (${cPct}%)`,
        subtitle: `${Math.abs(activePt.lat).toFixed(2)}°S, ${Math.abs(
          activePt.lon
        ).toFixed(2)}°E · Dimensions ${berg.size_nm || "15×9 NM"}`,
        metrics: [
          {
            label: "ML Caution Level & Probability",
            value: `${mlC?.caution_level || "MODERATE CAUTION"} (${cPct}% risk · ${
              mlC?.confidence_pct ?? 88
            }% model conf.)`,
          },
          {
            label: "Why Risky (ML Risk Drivers)",
            value:
              mlC?.risk_reasons?.slice(0, 2).join(" · ") ||
              "Active drift cone & marginal sea-ice convergence",
          },
          {
            label: "Top Feature Attributions",
            value: topDrivers || "Proximity & Drift (42%) · Sea Ice (31%)",
          },
          {
            label: "Recommended Navigation Action",
            value:
              mlC?.recommended_action ||
              "Maintain radar watch and route outside 7-day drift cone",
          },
          {
            label: "Predicted Drift Vector",
            value: `${berg.drift_km_day || 11.4} km/day (${
              berg.calved_from || "East Antarctic Shelf"
            })`,
          },
        ],
      };

      const polyFeat = new Feature({
        geometry: new Polygon([corners]),
        inspect: inspectPayload,
      });
      polyFeat.setStyle(
        new Style({
          fill: new Fill({ color: "rgba(224, 242, 254, 0.94)" }),
          stroke: new Stroke({ color: cColor, width: 2.3 }),
        })
      );
      src.addFeature(polyFeat);

      const bergFeat = new Feature({
        geometry: new Point([bx, by]),
        inspect: inspectPayload,
      });
      bergFeat.setStyle(
        new Style({
          text: new TextStyle({
            text: `BERG ${berg.id} · ML ${cShort} (${cPct}%)\n${
              berg.size_nm || "TABULAR"
            } · ${berg.drift_km_day || 11} km/d`,
            offsetY: -18,
            font: "600 9.5px 'JetBrains Mono', monospace",
            fill: new Fill({ color: cColor === "#f43f5e" ? "#fda4af" : "#fcd34d" }),
            stroke: new Stroke({ color: "#07090e", width: 3.2 }),
          }),
        })
      );
      src.addFeature(bergFeat);
    }
  }, [icebergs, showIcebergs, timelineStep]);

  // Render Week 2 SAR CFAR / ResNet-34 U-Net GeoJSON Polygons & 2% Windage Drift Cones on 2D Polar Chart
  useEffect(() => {
    const src = week2SourceRef.current;
    src.clear();
    if (!showWeek2Polygons || !week2Detections?.features?.length) return;
    if (week2Detections.scene?.hemisphere !== "Antarctic") return;

    // Optional SAR scene footprint frame (Week 5 Day 25 [A]: cached SAR overlay bounds)
    const bounds = activeSarBounds || week2Detections.scene?.bbox;
    if (Array.isArray(bounds) && bounds.length === 4) {
      const [minLon, minLat, maxLon, maxLat] = bounds;
      const frameRing = [
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ].map(([lon, lat]) => proj4("EPSG:4326", "EPSG:3412", [lon, lat]));
      const frameFeat = new Feature({
        geometry: new Polygon([frameRing]),
        inspect: {
          kind: "Sentinel-1 EW SAR Overlay Swath",
          title: `Scene ${week2Detections.scene?.id || "ANT-01"} (${week2Detections.scene?.region || "Antarctic"})`,
          subtitle: `Bounds ${minLon.toFixed(1)}°..${maxLon.toFixed(1)}°E, ${minLat.toFixed(1)}°..${maxLat.toFixed(1)}°S`,
          metrics: [
            { label: "Detected Icebergs", value: `${week2Detections.features.length} vectorized polygons` },
            { label: "Calibration & Mask", value: "σ⁰ HH/HV dB · Lee 3×3 · 2 km land mask" },
          ],
        },
      });
      frameFeat.setStyle(
        new Style({
          fill: new Fill({ color: "rgba(34, 211, 238, 0.05)" }),
          stroke: new Stroke({
            color: "rgba(34, 211, 238, 0.55)",
            width: 1.5,
            lineDash: [6, 4],
          }),
        })
      );
      src.addFeature(frameFeat);
    }

    for (const feat of week2Detections.features) {
      const confPct = Math.round(feat.classifierProbBerg * 100);
      const plainConfidence =
        confPct >= 85 && feat.ellipse.lengthM >= 250
          ? `High confidence (${confPct}%) — strong dual-pol SAR return matching a ${feat.ellipse.lengthM} m free-floating iceberg.`
          : confPct >= 65
          ? `Moderate confidence (${confPct}%) — likely a ${feat.ellipse.lengthM} m iceberg or large bergy bit; maintain buffer and verify on radar.`
          : `Low confidence (${confPct}%) — small target (${feat.ellipse.lengthM} m) near Sentinel-1 EW ~120 m resolution limit.`;
      const inspectPayload = {
        kind: `SAR Iceberg Detection (${week2Detections.params?.detectorMode === "unet_resnet34" ? "ResNet-34 U-Net" : "CA-CFAR"})`,
        title: `${feat.id} · ${feat.sizeClass.toUpperCase()} (${feat.ellipse.lengthM}m × ${feat.ellipse.widthM}m)`,
        subtitle: `${Math.abs(feat.centroid[1]).toFixed(3)}°S, ${Math.abs(feat.centroid[0]).toFixed(3)}°${feat.centroid[0] >= 0 ? "E" : "W"} · Scene ${feat.sceneId}`,
        plainConfidence,
        backscatterSignature: {
          hhDb: feat.peakHhDb,
          hvDb: feat.peakHvDb,
          oceanBgDb: -22.5,
          cfarSigma: feat.cfarRatio,
        },
        metrics: [
          {
            label: "Fitted Ellipse Geometry",
            value: `${feat.ellipse.lengthM} m × ${feat.ellipse.widthM} m (Orient ${feat.ellipse.orientationDeg}°, AR ${feat.ellipse.aspectRatio}:1)`,
          },
          {
            label: "Calibrated SAR Backscatter",
            value: `Peak HH ${feat.peakHhDb} dB · HV ${feat.peakHvDb} dB · CFAR ${feat.cfarRatio}σ`,
          },
          {
            label: "C-CORE Iceberg Probability",
            value: `${confPct}% (Label: ${feat.label})`,
          },
          {
            label: "2% Windage Drift Vector & Cone",
            value: `${feat.driftVector.speedKmh} km/h @ ${feat.driftVector.bearingDeg}° → ${feat.driftVector.displacementKm} km (${feat.driftVector.horizonHours}h, ${feat.driftVector.coriolisTurnDeg}° Cor.)`,
          },
        ],
      };

      // 1. 2% windage danger cone polygon
      if (feat.driftConeCoords?.length >= 4) {
        const coneProj = feat.driftConeCoords.map(([lon, lat]) =>
          proj4("EPSG:4326", "EPSG:3412", [lon, lat])
        );
        const coneFeat = new Feature({
          geometry: new Polygon([coneProj]),
          inspect: inspectPayload,
        });
        coneFeat.setStyle(
          new Style({
            fill: new Fill({ color: "rgba(56, 189, 248, 0.14)" }),
            stroke: new Stroke({
              color: "rgba(125, 211, 252, 0.7)",
              width: 1.2,
              lineDash: [5, 4],
            }),
          })
        );
        src.addFeature(coneFeat);
      }

      // 2. Drift center vector line
      const startPt = proj4("EPSG:4326", "EPSG:3412", feat.centroid);
      const endPt = proj4("EPSG:4326", "EPSG:3412", feat.driftVector.endPoint);
      const vecFeat = new Feature({
        geometry: new LineString([startPt, endPt]),
        inspect: inspectPayload,
      });
      vecFeat.setStyle(
        new Style({
          stroke: new Stroke({
            color: feat.colorHex,
            width: 1.6,
            lineDash: [3, 3],
          }),
        })
      );
      src.addFeature(vecFeat);

      // 3. Vectorized fitted-ellipse GeoJSON polygon colored Red / Amber / Cyan by size class
      if (feat.polygonCoords?.length >= 4) {
        const polyProj = feat.polygonCoords.map(([lon, lat]) =>
          proj4("EPSG:4326", "EPSG:3412", [lon, lat])
        );
        const polyFeat = new Feature({
          geometry: new Polygon([polyProj]),
          inspect: inspectPayload,
        });
        polyFeat.setStyle(
          new Style({
            fill: new Fill({ color: `${feat.colorHex}55` }),
            stroke: new Stroke({ color: feat.colorHex, width: 2.2 }),
          })
        );
        src.addFeature(polyFeat);
      }
    }

    // 4. Week 6: Multi-scene iceberg track history polylines & split/merge markers
    const w68TolM = canvasProfile2d.polylineToleranceM;
    const w68MaxPts = canvasProfile2d.isMobile ? 64 : 180;
    for (const trk of week67Tracks || []) {
      if (!trk.points || trk.points.length < 2) continue;
      const lineCoords = simplifyPolyline2D(
        trk.points.map((pt) => proj4("EPSG:4326", "EPSG:3412", [pt.lon, pt.lat])),
        w68TolM,
        w68MaxPts
      );
      const lineFeat = new Feature({
        geometry: new LineString(lineCoords),
        inspect: {
          kind: `Tracked Iceberg (${trk.status})`,
          title: trk.usnicName ? `${trk.trackId} · ${trk.usnicName}` : trk.trackId,
          subtitle: `${trk.points.length} linked Sentinel-1 scenes · Kalman ${trk.kalmanSpeedKmPerDay} km/d`,
          metrics: [
            { label: "Length / Draft", value: `${trk.lengthM} m / ${trk.draftM} m` },
            { label: "Kalman Bearing", value: `${trk.kalmanBearingDeg}°` },
            { label: "Status", value: trk.eventNote || trk.status },
          ],
        },
      });
      lineFeat.setStyle(
        new Style({
          stroke: new Stroke({
            color: trk.status === "SPLIT" ? "#f59e0b" : trk.status === "MERGED" ? "#c084fc" : "#22d3ee",
            width: 2.6,
          }),
        })
      );
      src.addFeature(lineFeat);

      const lastPt = lineCoords[lineCoords.length - 1];
      const headFeat = new Feature({
        geometry: new Point(lastPt),
        inspect: lineFeat.get("inspect"),
      });
      headFeat.setStyle(
        new Style({
          image: new CircleStyle({
            radius: 5.5,
            fill: new Fill({ color: trk.status === "SPLIT" ? "#f59e0b" : "#22d3ee" }),
            stroke: new Stroke({ color: "#07090e", width: 1.5 }),
          }),
          text: new TextStyle({
            text: trk.trackId,
            offsetY: -12,
            font: "700 10px 'JetBrains Mono', monospace",
            fill: new Fill({ color: "#f8fafc" }),
            stroke: new Stroke({ color: "#07090e", width: 3 }),
          }),
        })
      );
      src.addFeature(headFeat);
    }

    // 5. Week 7: RK4 100-Member Ensemble Percentile Ellipses (50% / 75% / 90%) & Mean Track
    if (week67DriftCones?.ellipses?.length) {
      const sortedEllipses = [...week67DriftCones.ellipses]
        .filter((e) => e.horizonHours === 72 || e.horizonHours === 168)
        .sort((a, b) => b.percentile - a.percentile);
      for (const el of sortedEllipses) {
        if (!el.polygonCoords || el.polygonCoords.length < 4) continue;
        const ring = simplifyPolygonRing2D(
          el.polygonCoords.map(([lon, lat]) => proj4("EPSG:4326", "EPSG:3412", [lon, lat])),
          w68TolM
        );
        const elFeat = new Feature({
          geometry: new Polygon([ring]),
          inspect: {
            kind: `RK4 Drift Ensemble (${el.percentile}% Cone · +${el.horizonHours}h)`,
            title: `${week67DriftCones.bergName} (${week67DriftCones.memberCount} Members)`,
            subtitle: `Regime: ${week67DriftCones.regime.replace(/_/g, " ")}`,
            metrics: [
              { label: "Semi-Major / Minor", value: `${el.semiMajorKm} km / ${el.semiMinorKm} km` },
              { label: "Orientation", value: `${el.angleDeg}°` },
              {
                label: "Depth-Avg Current",
                value: `${week67DriftCones.depthAveragedCurrent.uBar}, ${week67DriftCones.depthAveragedCurrent.vBar} m/s`,
              },
            ],
          },
        });
        elFeat.setStyle(
          el.percentile === 90
            ? ELLIPSE_STYLE_90
            : el.percentile === 75
              ? ELLIPSE_STYLE_75
              : ELLIPSE_STYLE_50
        );
        src.addFeature(elFeat);
      }

      if (week67DriftCones.meanTrack?.length >= 2) {
        const meanLine = simplifyPolyline2D(
          week67DriftCones.meanTrack.map((p) =>
            proj4("EPSG:4326", "EPSG:3412", [p.lon, p.lat])
          ),
          w68TolM,
          w68MaxPts
        );
        const meanFeat = new Feature({
          geometry: new LineString(meanLine),
        });
        meanFeat.setStyle(MEAN_TRACK_STYLE);
        src.addFeature(meanFeat);
      }
    }

    // Week 8 Routing v2 Ensemble CVaR Route + User No-Go Polygons on 2D Chart
    if (week8V2Plan?.selectedRoute?.waypoints?.length >= 2) {
      const v2Line = simplifyPolyline2D(
        week8V2Plan.selectedRoute.waypoints.map((p) =>
          proj4("EPSG:4326", "EPSG:3412", [p.lon, p.lat])
        ),
        w68TolM,
        w68MaxPts
      );
      const v2Feat = new Feature({
        geometry: new LineString(v2Line),
        inspectData: {
          title: `Routing v2 Ensemble CVaR (${week8V2Plan.gridSpacingKm} km · 16-Nb Theta*)`,
          subtitle: `${week8V2Plan.selectedRoute.distanceKm} km · ${week8V2Plan.selectedRoute.durationHours} h · CVaR Gain -${week8V2Plan.cvarReductionPct}%`,
          metrics: [
            { label: "Expected / CVaR10", value: `${week8V2Plan.selectedRoute.expectedCost} / ${week8V2Plan.selectedRoute.cvar10Cost}` },
            { label: "Forecast Gate", value: week8V2Plan.forecastGateState },
          ],
        },
      });
      v2Feat.setStyle(WEEK8_V2_ROUTE_STYLE);
      src.addFeature(v2Feat);

      const noGos = week8V2Plan.requestEcho?.constraints?.noGoPolygons || [];
      for (const poly of noGos) {
        if (!poly.vertices || poly.vertices.length < 3) continue;
        const ring = [...poly.vertices, poly.vertices[0]].map((p) =>
          proj4("EPSG:4326", "EPSG:3412", [p.lon, p.lat])
        );
        const ngFeat = new Feature({
          geometry: new Polygon([ring]),
        });
        ngFeat.setStyle(WEEK8_NOGO_STYLE);
        src.addFeature(ngFeat);
      }
    }
  }, [week2Detections, showWeek2Polygons, activeSarBounds, week67Tracks, week67DriftCones, week8V2Plan, canvasProfile2d]);

  // Render Week 3 Time-Dependent 3-Alternative Routes (Fastest / Balanced / Safest) + Berg Buffers on 2D Polar Chart
  useEffect(() => {
    const src = week3RouteSourceRef.current;
    src.clear(true);
    if (!showWeek3Routes || !week3Plan?.alternatives) return;

    // 1. Configurable hard-obstacle iceberg buffer rings (adaptive ring density on mobile)
    const obstacles = week3Plan.obstacles || [];
    const ringSteps = canvasProfile2d.isMobile ? 14 : 24;
    for (const obs of obstacles) {
      const centerProj = proj4("EPSG:4326", "EPSG:3412", [obs.lon, obs.lat]);
      const radiusM = Math.max(obs.bufferNm * 1852, (obs.lengthM || 500) * 0.5 + obs.bufferNm * 1852);
      const ring = [];
      for (let i = 0; i <= ringSteps; i++) {
        const ang = (i / ringSteps) * Math.PI * 2;
        ring.push([
          centerProj[0] + Math.cos(ang) * radiusM,
          centerProj[1] + Math.sin(ang) * radiusM,
        ]);
      }
      const bufFeat = new Feature({
        geometry: new Polygon([ring]),
        inspect: {
          kind: `Week 3 Hard Berg Buffer (${obs.bufferNm} NM)`,
          title: `${obs.name} (${obs.source})`,
          subtitle: `${Math.abs(obs.lat).toFixed(2)}°S, ${Math.abs(obs.lon).toFixed(2)}°${obs.lon >= 0 ? "E" : "W"}`,
          metrics: [
            { label: "Stand-off Buffer", value: `${obs.bufferNm} NM (${(obs.bufferNm * 1.852).toFixed(1)} km)` },
            { label: "Estimated Length", value: `${Math.round(obs.lengthM)} m` },
            { label: "Cost Surface Rule", value: "Hard obstacle (∞ cost) — zero clipping permitted" },
          ],
        },
      });
      bufFeat.setStyle(WEEK3_BUFFER_STYLE);
      src.addFeature(bufFeat);
    }

    // 2. Render all 3 Week 3 route alternatives (Fastest / Balanced / Safest) with RDP simplification
    const presetOrder = ["fastest", "balanced", "safest"];
    const dashMap = {
      fastest: [8, 5],
      balanced: undefined,
      safest: [3, 4],
    };
    const w3TolM = canvasProfile2d.polylineToleranceM;
    const w3MaxPts = canvasProfile2d.isMobile ? 64 : 180;

    for (const presetId of presetOrder) {
      const alt = week3Plan.alternatives[presetId];
      if (!alt?.waypoints?.length) continue;
      const isSelected = week3Plan.selectedPreset === presetId;
      const coords = simplifyPolyline2D(
        alt.waypoints.map((wp) => proj4("EPSG:4326", "EPSG:3412", [wp.lon, wp.lat])),
        w3TolM,
        w3MaxPts
      );
      const lineFeat = new Feature({
        geometry: new LineString(coords),
        inspect: {
          kind: `Week 3 Time-Dependent Route (${alt.label})`,
          title: `${week3Plan.corridorName} · ${alt.label} Preset`,
          subtitle: `${week3Plan.vessel?.name || "Polar Vessel"} · Buffer ${week3Plan.bergBufferNm} NM`,
          metrics: [
            {
              label: "Distance & Detour",
              value: `${alt.summary.distanceNm} NM (+${alt.summary.detourPct}% vs direct)`,
            },
            {
              label: "Transit Time & Fuel",
              value: `${alt.summary.transitHours} h (${alt.summary.transitDays} d) · ${alt.summary.estimatedFuelTonnes} t`,
            },
            {
              label: "Safety Index & Avoidance",
              value: `${alt.summary.safetyIndex}/100 · ${alt.summary.bergsAvoided} bergs avoided · Max SIC ${alt.summary.maxSicPct}%`,
            },
            {
              label: "Invariant Verification",
              value: `Clips land/buffer: ${alt.summary.clippedLandOrBuffer ? "FAIL" : "0 (PASS)"} · Smoothed ≤ Raw: ${alt.summary.smoothedLeqRaw ? "PASS" : "FAIL"}`,
            },
          ],
        },
      });
      lineFeat.setStyle(
        new Style({
          stroke: new Stroke({
            color: alt.colorHex || "#22d3ee",
            width: isSelected ? 4.2 : 2.3,
            lineDash: isSelected ? undefined : dashMap[presetId],
          }),
        })
      );
      src.addFeature(lineFeat);
    }
  }, [week3Plan, showWeek3Routes, canvasProfile2d]);

  // Handler: Train / Fine-Tune the Small U-Net Model live
  async function handleTrainModel(epochs = 5, reset = false) {
    try {
      setIsTraining(true);
      const res = await getJSON("/api/ml/train", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          epochs,
          lr: trainLr,
          edge_weight: trainEdgeWeight,
          reset,
        }),
      });
      setMlStatus((prev) => ({
        ...prev,
        model: res.model,
        iceberg_caution_ml: res.iceberg_caution_ml || prev?.iceberg_caution_ml,
        icebergCautionModel:
          res.icebergCautionModel ||
          res.iceberg_caution_ml ||
          prev?.icebergCautionModel,
        gate: res.gate,
        validation: res.validation,
      }));
      setValidation((prev) =>
        prev
          ? {
              ...prev,
              gate: res.gate,
              validation: res.validation,
            }
          : prev
      );
      if (res.hindcast_summary) {
        setScenario((prev) =>
          prev
            ? {
                ...prev,
                gate: res.gate,
                hindcast_summary: {
                  ...prev.hindcast_summary,
                  ...res.hindcast_summary,
                },
              }
            : prev
        );
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsTraining(false);
    }
  }

  // Handler: Advance +1 Day smoothly along planned route (glides ship along trajectory, or replans at end of window)
  async function handleAdvanceDay() {
    if (!routeData?.forecast_aware?.path?.length) return;
    setIsShipSailing(false);
    setShipStepIdx(null);

    if (timelineStep < 7) {
      setTimelineStep((prev) => Math.min(7, Math.max(1, prev + 1)));
      return;
    }

    const path = routeData.forecast_aware.path;
    const stepIdx = Math.min(path.length - 1, 8);
    const [nextRow, nextCol] = path[stepIdx];
    try {
      setLoadingRoute(true);
      const res = await getJSON("/api/advance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          ship_row: nextRow,
          ship_col: nextCol,
          w_risk: wRisk,
          w_time: wTime,
          forecast_source: forecastSource,
          leg,
          to_row: customDestination ? customDestination.row : null,
          to_col: customDestination ? customDestination.col : null,
          custom_dest_name: customDestination
            ? customDestination.custom_name ||
              customDestination.nearest_feature ||
              "Selected Destination"
            : null,
        }),
      });
      setShipPos({ row: nextRow, col: nextCol });
      setDate(res.date);
      setTimelineStep(1);
      smoothShipRef.current = 0;
      setSmoothShipStep(0);
      if (res.route) setRouteData(res.route);
      if (res.icebergs) setIcebergs(res.icebergs);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoadingRoute(false);
    }
  }

  function handleResetVoyage() {
    setIsShipSailing(false);
    setShipStepIdx(null);
    smoothShipRef.current = 0;
    setSmoothShipStep(0);
    setShipPos(null);
    if (scenario?.d0) setDate(scenario.d0);
    setTimelineStep(1);
  }

  const fcMetrics = routeData?.forecast_aware?.metrics;
  const stMetrics = routeData?.static?.metrics;

  // ML-evaluated Iceberg Drift Forecast Hazards along the currently plotted ship route
  const mlRouteHazardAlerts = useMemo(() => {
    const serverAlerts =
      routeData?.ml_route_assessment?.ml_route_hazard_alerts;
    if (Array.isArray(serverAlerts) && serverAlerts.length > 0) {
      return serverAlerts;
    }
    const fcXy = routeData?.forecast_aware?.xy || [];
    const stXy = routeData?.static?.xy || [];
    if (!icebergs?.length || fcXy.length < 2) return [];

    const computed = icebergs
      .map((b) => {
        const track = b.track || [];
        let minFcKm = 9999;
        let minFcIdx = 0;
        let bestPt = b;
        fcXy.forEach(([xm, ym], idx) => {
          const lead = Math.max(
            1,
            Math.min(7, Math.ceil(((idx + 1) / fcXy.length) * 7))
          );
          const bPt =
            track.reduce(
              (best, cur) =>
                Math.abs((cur.lead_days || 1) - lead) <
                Math.abs((best.lead_days || 1) - lead)
                  ? cur
                  : best,
              track[0]
            ) || b;
          const d =
            Math.hypot(xm - (bPt.x_m ?? b.x_m), ym - (bPt.y_m ?? b.y_m)) /
            1000.0;
          if (d < minFcKm) {
            minFcKm = d;
            minFcIdx = idx;
            bestPt = bPt;
          }
        });

        let minStKm = minFcKm;
        if (stXy.length > 1) {
          minStKm = 9999;
          stXy.forEach(([xm, ym], idx) => {
            const lead = Math.max(
              1,
              Math.min(7, Math.ceil(((idx + 1) / stXy.length) * 7))
            );
            const bPt =
              track.reduce(
                (best, cur) =>
                  Math.abs((cur.lead_days || 1) - lead) <
                  Math.abs((best.lead_days || 1) - lead)
                    ? cur
                    : best,
                track[0]
              ) || b;
            const d =
              Math.hypot(xm - (bPt.x_m ?? b.x_m), ym - (bPt.y_m ?? b.y_m)) /
              1000.0;
            if (d < minStKm) minStKm = d;
          });
        }

        const ml = b.ml_caution || {};
        const probPct = ml.probability_pct ?? 68;
        const coneKm = Math.round(bestPt?.cone_km || 52);
        const recCpa = Math.round(minFcKm);
        const baseCpa = Math.round(minStKm);
        const isExposed = wRisk < 0.25 || recCpa <= coneKm * 1.25;
        const estHour = Math.max(
          12,
          Math.round((minFcIdx / Math.max(1, fcXy.length - 1)) * (fcMetrics?.hours || 120))
        );

        return {
          id: `ml-hazard-${b.id}-${date}`,
          berg_id: b.id,
          berg_name: b.name || `Tabular Berg ${b.id}`,
          size_nm: b.size_nm || "19×10 NM",
          drift_km_day: b.drift_km_day || 12.5,
          cone_km: coneKm,
          lon: bestPt?.lon ?? b.lon,
          lat: bestPt?.lat ?? b.lat,
          x_m: bestPt?.x_m ?? b.x_m,
          y_m: bestPt?.y_m ?? b.y_m,
          intercept_hour: estHour,
          intercept_lead_days: Math.max(1, Math.min(7, Math.ceil(estHour / 24))),
          ml_hazard_prob_pct: probPct,
          plotted_route_prob_pct: isExposed ? probPct : Math.max(14, probPct - 38),
          ml_caution_level: ml.caution_level || "HIGH CAUTION",
          ml_caution_short: ml.caution_short || "HIGH",
          ml_caution_color: ml.caution_color || "#fb923c",
          model_confidence_pct: ml.confidence_pct ?? 89,
          plotted_cpa_km: recCpa,
          baseline_cpa_km: baseCpa,
          cpa_clearance_gain_km: Math.max(0, recCpa - baseCpa),
          is_route_exposed: isExposed,
          status_badge: isExposed
            ? "ACTION REQUIRED · ROUTE NEAR DRIFT CONE"
            : "ML DETOUR ACTIVE · SAFE CLEARANCE",
          dominant_ml_driver:
            ml.risk_reasons?.[0] ||
            "7-Day Drift Cone Proximity & Sea-Ice Compression",
          feature_attributions: (ml.feature_attributions || []).slice(0, 3),
          summary_text: isExposed
            ? `ML model predicts a ${probPct}% drift-corridor hazard from ${
                b.name || b.id
              } (${b.drift_km_day || 12} km/d drift, ±${coneKm} km 7d cone) at T+${estHour}h. Increase λ to widen route clearance.`
            : `ML model detected a ${probPct}% drift-cone hazard from ${
                b.name || b.id
              } along the direct corridor (CPA ${baseCpa} km) and steered Optimal A* to ${recCpa} km CPA.`,
        };
      })
      .filter((a) => a.ml_hazard_prob_pct >= 45 || a.baseline_cpa_km <= 350)
      .sort((a, b) => b.ml_hazard_prob_pct - a.ml_hazard_prob_pct);

    return computed;
  }, [routeData, icebergs, wRisk, date, fcMetrics?.hours]);

  // Re-open top-right ML hazard notification when plotted route or departure date changes
  useEffect(() => {
    if (mlRouteHazardAlerts.length > 0) {
      setActiveHazardIdx(0);
      setShowHazardNotification(true);
    }
  }, [date, leg, customDestination?.row, customDestination?.col]);

  const vesselFuelSummary = useMemo(
    () =>
      computeRouteFuelAndSafety(
        fcMetrics,
        stMetrics,
        vesselProfile,
        activeShipTelemetry?.progressPct ?? 0
      ),
    [fcMetrics, stMetrics, vesselProfile, activeShipTelemetry?.progressPct]
  );

  const currentTimelineLabel = useMemo(() => {
    if (!forecast) return "";
    if (timelineStep <= 0) {
      const idx = Math.max(0, Math.min(6, timelineStep + 6));
      const d = forecast.history_dates?.[idx] || date;
      return timelineStep === 0
        ? `D0 · ${d} · Observed Input`
        : `D${timelineStep} · ${d} · Observed Input`;
    }
    const idx = Math.max(0, Math.min(6, timelineStep - 1));
    const d = forecast.forecast_dates?.[idx] || "";
    return `Lead +${timelineStep}d · ${d}`;
  }, [forecast, timelineStep, date]);

  const modelSummary = mlStatus?.model || scenario?.ml_summary;
  const datasetsList = mlStatus?.datasets || scenario?.datasets || [];

  const [ecdisExportFeedback, setEcdisExportFeedback] = useState(null);
  const ecdisFeedbackTimerRef = useRef(null);

  // Export active ship route, waypoints, own-ship fix, and detected icebergs as offline ECDIS GeoJSON (RFC 7946 / WGS84)
  function handleExportEcdisGeoJson() {
    const corridorLabel = customDestination?.name || leg;
    const geojson = buildEcdisNavigationGeoJson({
      corridorId: corridorLabel,
      forecastDateD0: date,
      vesselName: scenario?.ship?.name || "RV Polar Explorer",
      vesselIceClass: vesselProfile?.code || "PC6",
      riskWeightLambda: wRisk,
      projectXyToLonLat: (xy) => proj4("EPSG:3412", "EPSG:4326", [xy[0], xy[1]]),
      forecastAwareRoute: routeData?.forecast_aware || null,
      week8SelectedRoute: week8V2Plan?.selectedRoute
        ? {
            ...week8V2Plan.selectedRoute,
            corridorId: week8V2Plan.corridorId,
          }
        : null,
      baselineRoute: routeData?.static || null,
      activeShip: activeShipTelemetry || null,
      trackedIcebergs: icebergs || [],
      sarDetections: week2Detections || null,
    });

    const filename = formatEcdisFilename(corridorLabel, date);
    const jsonStr = JSON.stringify(geojson, null, 2);
    const blob = new Blob([jsonStr], {
      type: "application/geo+json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (typeof window !== "undefined") {
      window.__ARGOS_LAST_ECDIS_EXPORT__ = {
        filename,
        featureCounts: geojson.properties.featureCounts,
        bbox: geojson.bbox || null,
      };
    }

    const total = geojson.properties.featureCounts.total;
    setEcdisExportFeedback(`Exported ${total} features (.geojson)`);
    clearTimeout(ecdisFeedbackTimerRef.current);
    ecdisFeedbackTimerRef.current = setTimeout(() => {
      setEcdisExportFeedback(null);
    }, 3500);
  }

  // Export active A* route waypoints as CSV manifest
  function handleExportWaypointsCsv() {
    const wps = fcMetrics?.waypoints || [];
    if (!wps.length) return;
    const header = "Code,Label,Latitude_S,Longitude_E,ETA_Hours,COG_Deg,Speed_kmh,Forecast_SIC_Pct\n";
    const rows = wps
      .map(
        (w) =>
          `${w.code},"${w.label}",${Math.abs(w.lat).toFixed(3)},${w.lon.toFixed(
            3
          )},${Math.round(w.hour)},${w.cog_deg},${w.speed_kmh},${Math.round(
            w.sic * 100
          )}`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `argos_route_manifest_${date}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const gmapsStations = useMemo(() => {
    if (!scenario?.stations) return [];
    return Object.entries(scenario.stations).map(([id, st]) => ({
      id,
      name: st.name || id,
      lat: Number(st.lat),
      lon: Number(st.lon),
      country: st.country,
      elevation_m: st.elevation_m,
      operator: st.role,
    }));
  }, [scenario]);

  const gmapsIcebergs = useMemo(() => {
    if (!Array.isArray(icebergs)) return [];
    return icebergs.map((b) => ({
      id: String(b.id),
      name: b.name || `Berg ${b.id}`,
      lat: Number(b.lat),
      lon: Number(b.lon),
      length_km: b.length_km,
      risk_level: b.ml_caution?.caution_short,
      sector: b.sector,
    }));
  }, [icebergs]);

  const gmapsShip = useMemo(() => {
    if (!activeShipTelemetry) return null;
    return {
      name: scenario?.ship?.name || "RV Polar Explorer",
      lat: Number(activeShipTelemetry.lat),
      lon: Number(activeShipTelemetry.lon),
      heading_deg: activeShipTelemetry.cog_deg,
      speed_kt: activeShipTelemetry.speed_kmh
        ? activeShipTelemetry.speed_kmh / 1.852
        : undefined,
      ice_class: scenario?.ship?.ice_class || "PC5",
    };
  }, [activeShipTelemetry, scenario]);

  const gmapsRoutePath = useMemo(() => {
    const xy = routeData?.forecast_aware?.xy;
    if (!Array.isArray(xy) || xy.length < 2) return [];
    const pts = [];
    const step = Math.max(1, Math.floor(xy.length / 80));
    for (let i = 0; i < xy.length; i += step) {
      const [xm, ym] = xy[i];
      try {
        const [lon, lat] = proj4("EPSG:3412", "EPSG:4326", [xm, ym]);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          pts.push({ lat, lng: lon });
        }
      } catch {
        // ignore out-of-bounds projection point
      }
    }
    const last = xy[xy.length - 1];
    if (last) {
      try {
        const [lon, lat] = proj4("EPSG:3412", "EPSG:4326", last);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          pts.push({ lat, lng: lon });
        }
      } catch {
        // ignore
      }
    }
    return pts;
  }, [routeData]);

  return (
    <>
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{" "}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{" "}
            for instructions to update your account.
          </span>
        </div>
      )}
      {showLanding && (
        <LandingPage
          scenario={scenario}
          routeData={routeData}
          validation={validation}
          hindcast={hindcast}
          leg={leg}
          setLeg={setLeg}
          wRisk={wRisk}
          setWRisk={setWRisk}
          wTime={wTime}
          setWTime={setWTime}
          onEnterConsole={(opts) => {
            setShowLanding(false);
            if (opts?.enableSelectDestination) {
              setIsSelectingDestination(true);
            }
            if (opts?.focusShip) {
              setTimeout(() => handleZoomToShip(true), 80);
            }
          }}
          onLaunchStationDestination={({ lon, lat, name, legPreset }) => {
            setShowLanding(false);
            if (legPreset) setLeg(legPreset);
            const [xm, ym] = proj4("EPSG:4326", "EPSG:3412", [lon, lat]);
            handleFocusMapCoord(xm, ym, true);
            handlePickDestinationPoint({
              lon,
              lat,
              x_m: xm,
              y_m: ym,
              custom_name: name,
              autoRoute: true,
            });
          }}
          onOpenDrawer={(d) => setDrawer(d)}
        />
      )}
      <div className="dss-shell">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="dss-header">
        {/* Zone 1: Single-element Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setDrawer(null);
            setShowLanding(true);
          }}
          className="dss-wordmark"
          title="Return to ARGOS Mission Overview"
        >
          <ArgosLogo size={28} showWordmark={false} />
          <span>{scenario?.title || "ARGOS"}</span>
        </a>

        {/* Zone 2: Executive 5-Item Maritime Command Bar (Preserves 100% of Weeks 1–12) */}
        <nav
          className="dss-topnav"
          ref={topNavRef}
          aria-label="Workspace Views"
        >
          <button
            type="button"
            className={`dss-navlink ${showLanding ? "active" : ""}`}
            onClick={() => {
              setOpenNavMenu(null);
              setDrawer(null);
              setShowLanding(true);
            }}
          >
            Overview
          </button>

          {/* Group 1: Routing & Voyages */}
          <div className="dss-nav-dropdown-wrap">
            <button
              type="button"
              className={`dss-navlink ${
                ["week8", "week3", "week9"].includes(drawer) ||
                openNavMenu === "routing"
                  ? "active"
                  : ""
              }`}
              aria-expanded={openNavMenu === "routing"}
              onClick={() =>
                setOpenNavMenu((m) => (m === "routing" ? null : "routing"))
              }
            >
              Routing <span className="dss-nav-caret" aria-hidden="true">▾</span>
            </button>
            {openNavMenu === "routing" && (
              <div className="dss-nav-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week8" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week8")}
                >
                  <span className="dss-nav-menu-title">Routing v2 · 6.25 km CVaR</span>
                  <span className="dss-nav-menu-sub">Ensemble risk, D* Lite replan &amp; RTZ/GPX</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week3" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week3")}
                >
                  <span className="dss-nav-menu-title">Routing v1 · Theta* &amp; ONNX Gate</span>
                  <span className="dss-nav-menu-sub">Time-dependent baseline router &amp; PolarUNet v2.1</span>
                </button>
                <div className="dss-nav-menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week9" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week9")}
                >
                  <span className="dss-nav-menu-title">
                    {currentUser
                      ? `Account & Voyages (${currentUser.role})`
                      : "Account, Voyages & PDF Briefs"}
                  </span>
                  <span className="dss-nav-menu-sub">Saved corridors, alerts, API keys &amp; admin queue</span>
                </button>
              </div>
            )}
          </div>

          {/* Group 2: Icebergs & SAR */}
          <div className="dss-nav-dropdown-wrap">
            <button
              type="button"
              className={`dss-navlink ${
                ["week10_monitor", "week2", "week67"].includes(drawer) ||
                openNavMenu === "icebergs"
                  ? "active"
                  : ""
              }`}
              aria-expanded={openNavMenu === "icebergs"}
              onClick={() =>
                setOpenNavMenu((m) => (m === "icebergs" ? null : "icebergs"))
              }
            >
              Icebergs &amp; SAR <span className="dss-nav-caret" aria-hidden="true">▾</span>
            </button>
            {openNavMenu === "icebergs" && (
              <div className="dss-nav-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week10_monitor" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week10_monitor")}
                >
                  <span className="dss-nav-menu-title">Iceberg Monitor &amp; LOD (v2.0)</span>
                  <span className="dss-nav-menu-sub">Multi-scene catalog, filters, vector-tile LOD &amp; trails</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week2" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week2")}
                >
                  <span className="dss-nav-menu-title">SAR Detection &amp; Analyst Triage</span>
                  <span className="dss-nav-menu-sub">Sentinel-1 CFAR + U-Net detector &amp; QA chips</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week67" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week67")}
                >
                  <span className="dss-nav-menu-title">POLARIS Risk &amp; RK4 Drift</span>
                  <span className="dss-nav-menu-sub">Ice-class RIO indices, 100-member drift &amp; v2.2 ensembles</span>
                </button>
              </div>
            )}
          </div>

          {/* Group 3: Science, Validation & Hindcast */}
          <div className="dss-nav-dropdown-wrap">
            <button
              type="button"
              className={`dss-navlink ${
                [
                  "week10_studio",
                  "week11_hindcast",
                  "week11_hardening",
                  "ml",
                  "validation",
                  "hindcast",
                ].includes(drawer) || openNavMenu === "science"
                  ? "active"
                  : ""
              }`}
              aria-expanded={openNavMenu === "science"}
              onClick={() =>
                setOpenNavMenu((m) => (m === "science" ? null : "science"))
              }
            >
              Science &amp; Hindcast <span className="dss-nav-caret" aria-hidden="true">▾</span>
            </button>
            {openNavMenu === "science" && (
              <div className="dss-nav-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week10_studio" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week10_studio")}
                >
                  <span className="dss-nav-menu-title">Model Studio (Read-Only Skill)</span>
                  <span className="dss-nav-menu-sub">Lead-day B1–B3 curves, conformal calibration &amp; latency</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week11_hindcast" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week11_hindcast")}
                >
                  <span className="dss-nav-menu-title">100-Departure Hindcast Study</span>
                  <span className="dss-nav-menu-sub">2021–2025 held-out benchmark, sensitivity &amp; CSV</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week11_hardening" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week11_hardening")}
                >
                  <span className="dss-nav-menu-title">Hardening, Security &amp; CI Gates</span>
                  <span className="dss-nav-menu-sub">6 live CI gates, k6 load profile &amp; NCPOR review</span>
                </button>
                <div className="dss-nav-menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "ml" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("ml")}
                >
                  <span className="dss-nav-menu-title">U-Net Architecture &amp; Training Lab</span>
                  <span className="dss-nav-menu-sub">Interactive 2-level Polar U-Net inspection</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "validation" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("validation")}
                >
                  <span className="dss-nav-menu-title">Unseen Window Validation</span>
                  <span className="dss-nav-menu-sub">Per-window SIC skill &amp; edge-weighted MAE</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "hindcast" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("hindcast")}
                >
                  <span className="dss-nav-menu-title">Counterfactual Single-Voyage Eval</span>
                  <span className="dss-nav-menu-sub">Scenario-level forecast vs truth route replay</span>
                </button>
              </div>
            )}
          </div>

          {/* Group 4: Release v2.0, Provenance & API */}
          <div className="dss-nav-dropdown-wrap">
            <button
              type="button"
              className={`dss-navlink ${
                ["week12_release", "week10_provenance", "mvp", "about"].includes(
                  drawer
                ) || openNavMenu === "release"
                  ? "active"
                  : ""
              }`}
              aria-expanded={openNavMenu === "release"}
              onClick={() =>
                setOpenNavMenu((m) => (m === "release" ? null : "release"))
              }
            >
              Release v2.0 <span className="dss-nav-caret" aria-hidden="true">▾</span>
            </button>
            {openNavMenu === "release" && (
              <div className="dss-nav-menu dss-nav-menu-right" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week12_release" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week12_release")}
                >
                  <span className="dss-nav-menu-title">v2.0 Release Hub, Report &amp; Demo</span>
                  <span className="dss-nav-menu-sub">Data lineage, methodology, 5-min demo &amp; Phase 2</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "week10_provenance" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("week10_provenance")}
                >
                  <span className="dss-nav-menu-title">Data, Provenance &amp; Chaos Tests</span>
                  <span className="dss-nav-menu-sub">Live feed outage injection, safe fallback &amp; runbooks</span>
                </button>
                <div className="dss-nav-menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "mvp" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("mvp")}
                >
                  <span className="dss-nav-menu-title">API Sandbox &amp; MVP v1.0</span>
                  <span className="dss-nav-menu-sub">Live /api/v1 tester, custom SAR upload &amp; status</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`dss-nav-menu-item ${drawer === "about" ? "active" : ""}`}
                  onClick={() => selectDrawerFromMenu("about")}
                >
                  <span className="dss-nav-menu-title">Classic Feed Freshness Table</span>
                  <span className="dss-nav-menu-sub">Primary satellite DOI record &amp; SLA summary</span>
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Zone 3: Primary Actions (Departure Selector + System Guide) */}
        <div className="dss-header-actions">
          <label className="dss-field-inline">
            <span>D0</span>
            <select
              value={date}
              onChange={(e) => {
                setShipPos(null);
                setDate(e.target.value);
              }}
            >
              {(scenario?.available_dates || [date]).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className={`dss-video-trigger ${videoStudioOpen ? "active" : ""}`}
            onClick={() => setVideoStudioOpen(true)}
            title="Animate polar expedition photos or map frames into 16:9 / 9:16 video"
            data-testid="open-video-studio"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="20" height="16" rx="2" />
              <polygon points="10 9 15 12 10 15 10 9" />
            </svg>
            <span>Photo → Video</span>
          </button>

          <button
            type="button"
            className={`dss-guide-trigger ${drawer === "guide" ? "active" : ""}`}
            onClick={() => setDrawer(drawer === "guide" ? null : "guide")}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <span>System Guide</span>
          </button>
        </div>
      </header>

      {!showLanding && showQuickBar && (
        <div className="dss-quick-bar" role="region" aria-label="Quick workflow actions" data-testid="quick-action-bar">
          <span className="dss-quick-bar-label">Quick Actions</span>
          <div className="dss-quick-bar-items">
            <button
              type="button"
              className={`dss-quick-btn ${viewMode === "3d" && globeMode ? "active" : ""}`}
              onClick={() => {
                setViewMode("3d");
                setGlobeMode(true);
              }}
            >
              3D Polar Globe
            </button>
            <button
              type="button"
              className={`dss-quick-btn ${viewMode === "gmaps" ? "active" : ""}`}
              onClick={() => setViewMode("gmaps")}
              data-testid="quick-google-maps"
            >
              Google Maps &amp; Intel
            </button>
            <button
              type="button"
              className={`dss-quick-btn ${drawer === "week2" ? "active" : ""}`}
              onClick={() => selectDrawerFromMenu("week2")}
            >
              SAR Radar Scan
            </button>
            <button
              type="button"
              className="dss-quick-btn"
              onClick={() => setVideoStudioOpen(true)}
            >
              Animate Photo → Video
            </button>
            <button
              type="button"
              className="dss-quick-btn"
              onClick={handleExportEcdisGeoJson}
            >
              Export ECDIS GeoJSON
            </button>
          </div>
          <button
            type="button"
            className="dss-quick-dismiss"
            onClick={() => setShowQuickBar(false)}
            title="Dismiss Quick Actions bar"
            aria-label="Dismiss Quick Actions bar"
          >
            ✕
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="dss-toast-error">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Full-Bleed Map-First Scientific Console with Hover-to-Slide Floating Side Drawers */}
      <main
        ref={mainStageRef}
        className={`dss-main ${isLeftVisible ? "left-visible" : ""} ${
          isRightVisible ? "right-visible" : ""
        }`}
      >
        {/* Mobile Tap-Outside Scrim when a floating drawer is open */}
        {(leftPanelOpen || rightPanelOpen) && (
          <div
            className="dss-drawer-mobile-scrim"
            onClick={() => {
              closeLeftDrawer();
              closeRightDrawer();
            }}
            aria-hidden="true"
          />
        )}

        {/* Left Floating Control & Map Layers Drawer (Hover edge to slide over map) */}
        <aside
          className={`dss-sidebar dss-left ${
            isLeftVisible ? "is-visible" : "is-hidden"
          } ${leftPanelOpen ? "is-pinned" : ""}`}
          aria-hidden={!isLeftVisible}
          data-testid="drawer-left"
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") openLeftHover();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") scheduleCloseLeftHover();
          }}
          onFocusCapture={() => setLeftFocusWithin(true)}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setLeftFocusWithin(false);
            }
          }}
        >
          <div className="dss-sidebar-top">
            <div className="dss-sidebar-title-group">
              <span className="dss-sidebar-accent-dot" />
              <span>Map Layers</span>
              <span
                className={`dss-drawer-mode-badge ${
                  leftPanelOpen ? "pinned" : "hover"
                }`}
              >
                {leftPanelOpen ? "Pinned" : "Hover"}
              </span>
            </div>
            <div className="dss-sidebar-top-actions">
              <button
                type="button"
                className={`dss-pin-panel-btn ${leftPanelOpen ? "active" : ""}`}
                onClick={toggleLeftPin}
                data-testid="pin-left-panel"
                title={
                  leftPanelOpen
                    ? "Unpin drawer so it auto-hides when mouse leaves"
                    : "Pin drawer open while working on the map"
                }
              >
                {leftPanelOpen ? "Unpin" : "Pin"}
              </button>
              <button
                type="button"
                className="dss-close-panel-btn"
                onClick={closeLeftDrawer}
                data-testid="close-left-panel"
                aria-label="Close Map Layers drawer"
                title="Close drawer (Esc)"
              >
                ✕
              </button>
            </div>
          </div>

          <section className="dss-panel">
            <div className="dss-panel-head">
              <h2>Polar Risk Map</h2>
            </div>

            <div className="dss-layer-list">
              {[
                {
                  id: "risk_combined",
                  label: "Combined Polar Risk Map",
                },
                {
                  id: "risk_ice",
                  label: "Ice Risk (SIC + Vessel Limit)",
                },
                {
                  id: "risk_iceberg",
                  label: "ML Iceberg Caution Field (Classifier)",
                },
                {
                  id: "risk_weather",
                  label: "Weather Risk (U10 Wind + Katabatic)",
                },
                {
                  id: "risk_ocean",
                  label: "Ocean Risk (Bathymetry + Current)",
                },
              ].map((item) => (
                <label
                  key={item.id}
                  className={`dss-radio-row ${
                    activeLayer === item.id && !swipeEnabled ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="layer"
                    checked={activeLayer === item.id}
                    onChange={() => {
                      setSwipeEnabled(false);
                      setActiveLayer(item.id);
                    }}
                  />
                  <span className="dss-radio-label">{item.label}</span>
                </label>
              ))}
            </div>

            {/* 4-Tier Polar Risk Legend: Safe / Caution / High / No-Go */}
            <div className="dss-risk-legend-strip">
              <span className="risk-pill safe">Safe</span>
              <span className="risk-pill caution">Caution</span>
              <span className="risk-pill high">High</span>
              <span className="risk-pill nogo">No-Go</span>
            </div>
          </section>

          <section className="dss-panel">
            <div className="dss-panel-head">
              <h2>Sea-Ice Field</h2>
            </div>

            <div className="dss-layer-list">
              {[
                {
                  id: "ml",
                  label: "Predicted Sea Ice (U-Net)",
                },
                {
                  id: "obs",
                  label: "Observed Sea Ice (NSIDC)",
                },
                {
                  id: "residual",
                  label: "U-Net Residual |ΔSIC|",
                },
                {
                  id: "error",
                  label: "Absolute Error |ML − Obs|",
                },
                {
                  id: "uncertainty",
                  label: "Validation Uncertainty σ",
                },
              ].map((item) => (
                <label
                  key={item.id}
                  className={`dss-radio-row ${
                    activeLayer === item.id && !swipeEnabled ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="layer"
                    checked={activeLayer === item.id}
                    onChange={() => {
                      setSwipeEnabled(false);
                      setActiveLayer(item.id);
                    }}
                  />
                  <span className="dss-radio-label">{item.label}</span>
                </label>
              ))}
            </div>
          </section>

          {/* Chart Layers & Ice Prediction Checkboxes */}
          <section className="dss-panel">
            <div className="dss-panel-head">
              <h2>Active Map Layers</h2>
            </div>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showIceContours}
                onChange={(e) => setShowIceContours(e.target.checked)}
              />
              <span>Predicted 15% &amp; 40% Ice Contours</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showIceVectors}
                onChange={(e) => setShowIceVectors(e.target.checked)}
              />
              <span>Predicted Sea Ice</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showRoutes}
                onChange={(e) => setShowRoutes(e.target.checked)}
              />
              <span>Optimal Path &amp; Real-Time Flow</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showIcebergs}
                onChange={(e) => setShowIcebergs(e.target.checked)}
              />
              <span>Tabular Bergs (D-28, B-22A, A-74)</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showWeek2Polygons}
                onChange={(e) => setShowWeek2Polygons(e.target.checked)}
              />
              <span>
                SAR CFAR Polygons &amp; 2% Cones{" "}
                {week2Detections?.features?.length ? (
                  <strong className="mono cyan-text">
                    ({week2Detections.features.length})
                  </strong>
                ) : null}
              </span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showWeek3Routes}
                onChange={(e) => setShowWeek3Routes(e.target.checked)}
              />
              <span>
                Week 3 Alternatives (3 Routes){" "}
                {week3Plan?.alternatives ? (
                  <strong className="mono cyan-text">
                    ({week3Plan.bergBufferNm} NM)
                  </strong>
                ) : null}
              </span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showStations}
                onChange={(e) => setShowStations(e.target.checked)}
              />
              <span>Antarctic Stations</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showWeatherFigures}
                onChange={(e) => setShowWeatherFigures(e.target.checked)}
              />
              <span>High Currents, Gale Winds &amp; Swell</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showH3Grid}
                onChange={(e) => setShowH3Grid(e.target.checked)}
              />
              <span>
                Adaptive H3 Grid{" "}
                <strong className="mono cyan-text">(Res {h3Resolution})</strong>
              </span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={swipeEnabled}
                onChange={(e) => setSwipeEnabled(e.target.checked)}
              />
              <span>Split Curtain: Observed vs. U-Net</span>
            </label>

            {swipeEnabled && (
              <div className="dss-slider-block">
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={swipeSplit}
                  onChange={(e) => setSwipeSplit(Number(e.target.value))}
                />
              </div>
            )}

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showCourseCorrections}
                onChange={(e) => setShowCourseCorrections(e.target.checked)}
              />
              <span>Dynamic Course Corrections</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showGraticule}
                onChange={(e) => setShowGraticule(e.target.checked)}
              />
              <span>Polar Graticule &amp; Landmarks</span>
            </label>

            <label className="dss-check-row">
              <input
                type="checkbox"
                checked={showRoads}
                onChange={(e) => setShowRoads(e.target.checked)}
              />
              <span>Overland Traverses &amp; Station Roads</span>
            </label>
          </section>

          {/* Live ML Iceberg Caution Watch (Tracked Tabular Icebergs) */}
          {icebergs?.length > 0 && (
            <section className="dss-panel">
              <div className="dss-panel-head">
                <h2>ML Iceberg Caution Watch</h2>
                <button
                  type="button"
                  className="dss-inline-help"
                  onClick={() => {
                    setSwipeEnabled(false);
                    setActiveLayer("risk_iceberg");
                  }}
                  title="Display the 7-day ML Iceberg Caution probability field on map"
                >
                  Show Caution Field
                </button>
              </div>
              <div className="dss-ml-berg-watch-list">
                {icebergs.map((b, bIdx) => {
                  const ml = b.ml_caution || {};
                  const levelShort = ml.caution_short || ml.short_label || "CAUTION";
                  const probPct = ml.probability_pct ?? ml.caution_pct ?? 55;
                  const confPct = ml.confidence_pct ?? 88;
                  const topReason =
                    ml.risk_reasons?.[0] ||
                    ml.dominant_reason ||
                    `${b.drift_km_day} km/d drift cone`;
                  return (
                    <div
                      key={b.id || `berg-${bIdx}`}
                      className="dss-ml-berg-card"
                      onClick={() => {
                        setShowIcebergs(true);
                        handleFocusMapCoord(b.x_m, b.y_m, true);
                        setSelectedTarget({
                          kind: "ML-Assessed Antarctic Tabular Iceberg",
                          title: `${b.name} · ML ${levelShort} (${probPct}%)`,
                          subtitle: `${Math.abs(b.lat).toFixed(2)}°S, ${Math.abs(
                            b.lon
                          ).toFixed(2)}°E · ${b.size_nm}`,
                          metrics: [
                            {
                              label: "ML Caution Classification",
                              value: `${ml.caution_level || "MODERATE CAUTION"} (${probPct}% prob · ${confPct}% conf)`,
                            },
                            {
                              label: "Primary ML Risk Factor",
                              value: topReason,
                            },
                            {
                              label: "Recommended Action",
                              value:
                                ml.recommended_action ||
                                "Route clear of 7-day drift envelope",
                            },
                          ],
                        });
                      }}
                    >
                      <div className="dss-ml-berg-top">
                        <strong>
                          {b.id}{" "}
                          <span className="mono muted-text">({b.size_nm})</span>
                        </strong>
                        <span
                          className={`dss-caution-pill level-${levelShort.toLowerCase()}`}
                        >
                          {levelShort} · {probPct}%
                        </span>
                      </div>
                      <div className="dss-ml-berg-reason">{topReason}</div>
                      <div className="dss-ml-berg-meta mono">
                        <span>Drift: {b.drift_km_day} km/d</span>
                        <span>Conf: {confPct}%</span>
                        <span className="cyan-text">Focus ↗</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Compact Sea-Ice Scale */}
          <section className="dss-panel dss-panel-last">
            <div className="dss-panel-head">
              <h2>Sea-Ice Concentration</h2>
              <button
                type="button"
                className="dss-inline-help"
                onClick={() => setShowMapLegend(!showMapLegend)}
              >
                {showMapLegend ? "Hide Key" : "Map Key"}
              </button>
            </div>
            <div className="dss-colorbar-group">
              <div className="dss-colorbar-sic" />
              <div className="dss-colorbar-ticks">
                <span>0%</span>
                <span>15%</span>
                <span>40%</span>
                <span>70%</span>
              </div>
            </div>
          </section>
        </aside>

        {/* Full-Bleed Polar Map Viewport (3D Interactive Polar Globe / Terrain + 2D Chart + Google Maps) */}
        <section className="dss-map-wrap">
          {/* Left Hover-to-Slide Edge Dock Rail */}
          <div
            className={`dss-edge-rail dss-edge-rail-left ${
              isLeftVisible ? "is-drawer-open" : ""
            }`}
            data-testid="edge-rail-left"
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") openLeftHover();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") scheduleCloseLeftHover();
            }}
          >
            <div className="dss-edge-glow" aria-hidden="true" />
            <button
              type="button"
              className="dss-edge-tab"
              onClick={toggleLeftPin}
              data-testid="edge-tab-left"
              aria-label={isLeftVisible ? "Hide Map Layers drawer" : "Open Map Layers drawer"}
              title="Hover to slide Map Layers over map · Click to pin"
            >
              <span className="dss-edge-tab-label">Layers</span>
              <span className="dss-edge-chevron" aria-hidden="true">›</span>
            </button>
          </div>

          {/* Right Hover-to-Slide Edge Dock Rail */}
          <div
            className={`dss-edge-rail dss-edge-rail-right ${
              isRightVisible ? "is-drawer-open" : ""
            }`}
            data-testid="edge-rail-right"
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") openRightHover();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") scheduleCloseRightHover();
            }}
          >
            <div className="dss-edge-glow" aria-hidden="true" />
            <button
              type="button"
              className="dss-edge-tab"
              onClick={toggleRightPin}
              data-testid="edge-tab-right"
              aria-label={isRightVisible ? "Hide Route Planner drawer" : "Open Route Planner drawer"}
              title="Hover to slide Route Planner over map · Click to pin"
            >
              <span className="dss-edge-chevron" aria-hidden="true">‹</span>
              <span className="dss-edge-tab-label">Route</span>
            </button>
          </div>

          {/* Primary Map Control Panel: 3D Globe / 3D Sector / 2D Chart, Satellite/Terrain View, Search & Fullscreen Toggle */}
          <div ref={mapControlBarRef} className="dss-map-control-bar">
            {/* 1. 3D Globe / 3D Terrain / 2D Chart Toggle */}
            <div className="dss-ctrl-group" role="group" aria-label="3D Globe or 2D Map Mode">
              <button
                type="button"
                className={`dss-ctrl-btn ${
                  viewMode === "3d" && globeMode ? "active" : ""
                }`}
                onClick={() => {
                  setViewMode("3d");
                  setGlobeMode(true);
                }}
                title="Interactive 3D Polar Globe with Antarctic curvature & orbital context"
              >
                3D Globe
              </button>
              <button
                type="button"
                className={`dss-ctrl-btn ${
                  viewMode === "3d" && !globeMode ? "active" : ""
                }`}
                onClick={() => {
                  setViewMode("3d");
                  setGlobeMode(false);
                }}
                title="Planar 3D Sector DEM Terrain Block"
              >
                3D Terrain
              </button>
              <button
                type="button"
                className={`dss-ctrl-btn ${viewMode === "2d" ? "active" : ""}`}
                onClick={() => setViewMode("2d")}
                title="2D EPSG:3412 South Polar Stereographic Chart"
              >
                2D Chart
              </button>
              <button
                type="button"
                className={`dss-ctrl-btn dss-ctrl-btn-gmaps ${viewMode === "gmaps" ? "active" : ""}`}
                onClick={() => setViewMode("gmaps")}
                title="Live Google Maps Satellite & Gemini Maps Grounding Intelligence"
                data-testid="viewmode-gmaps"
              >
                Google Maps
              </button>
            </div>

            {/* 2. Satellite / Terrain DEM / Scientific View Selector (3D/2D modes) */}
            {viewMode !== "gmaps" && (
              <div className="dss-ctrl-group" role="group" aria-label="Satellite or Terrain Imagery Mode">
                <button
                  type="button"
                  className={`dss-ctrl-btn ${
                    basemapStyle === "satellite" ? "active" : ""
                  }`}
                  onClick={() => setBasemapStyle("satellite")}
                  title="Sentinel-2 / NASA MODIS & GIBS True-Color Satellite View"
                >
                  Satellite
                </button>
                <button
                  type="button"
                  className={`dss-ctrl-btn ${
                    basemapStyle === "terrain" ? "active" : ""
                  }`}
                  onClick={() => setBasemapStyle("terrain")}
                  title="BedMachine v3 / REMA 3D Hypsometric Elevation & IBCSO Bathymetry"
                >
                  Terrain DEM
                </button>
                <button
                  type="button"
                  className={`dss-ctrl-btn ${
                    basemapStyle === "scientific" ? "active" : ""
                  }`}
                  onClick={() => setBasemapStyle("scientific")}
                  title="High-Contrast Scientific NSIDC Sea-Ice Concentration Raster"
                >
                  Scientific SIC
                </button>
              </div>
            )}

            {/* 3. Location Search & Navigation Input */}
            <div className="dss-search-wrap">
              <input
                type="text"
                className="dss-search-input"
                placeholder="Search station, mountain, shelf, berg or lat,lon..."
                value={searchQuery}
                onFocus={() => {
                  if (!searchResults.length) {
                    setSearchResults(
                      scenario?.searchable_locations?.slice(0, 8) || []
                    );
                  }
                  setShowSearchDropdown(true);
                }}
                onChange={(e) => {
                  handleSearchInput(e.target.value);
                  setShowSearchDropdown(true);
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="dss-search-clear"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchResults(
                      scenario?.searchable_locations?.slice(0, 8) || []
                    );
                  }}
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}

              {showSearchDropdown && searchResults.length > 0 && (
                <div className="dss-search-dropdown">
                  <div className="dss-search-drop-head">
                    <span>ANTARCTIC GAZETTEER &amp; COORDINATE NAVIGATOR</span>
                    <button
                      type="button"
                      onClick={() => setShowSearchDropdown(false)}
                    >
                      Close
                    </button>
                  </div>
                  {searchResults.map((item, sIdx) => (
                    <div
                      key={item.id || `${item.name || "loc"}-${sIdx}`}
                      className="dss-search-item"
                    >
                      <div
                        className="dss-search-item-main"
                        onClick={() => {
                          handleFocusMapCoord(item.x_m, item.y_m, true);
                          setShowSearchDropdown(false);
                        }}
                      >
                        <strong>{item.name}</strong>
                        <span>
                          {item.category} · {Math.abs(item.lat).toFixed(2)}°S,{" "}
                          {Math.abs(item.lon).toFixed(2)}°
                          {item.lon >= 0 ? "E" : "W"}
                          {item.elevation_m
                            ? ` · +${item.elevation_m}m`
                            : ""}
                        </span>
                      </div>
                      <div className="dss-search-item-actions">
                        <button
                          type="button"
                          onClick={() => {
                            handleFocusMapCoord(item.x_m, item.y_m, true);
                            setShowSearchDropdown(false);
                          }}
                        >
                          Fly To
                        </button>
                        <button
                          type="button"
                          className="route-btn"
                          onClick={() => {
                            handleFocusMapCoord(item.x_m, item.y_m, false);
                            handlePickDestinationPoint({
                              lon: item.lon,
                              lat: item.lat,
                              x_m: item.x_m,
                              y_m: item.y_m,
                              custom_name: item.name,
                              autoRoute: true,
                            });
                            setShowSearchDropdown(false);
                          }}
                        >
                          Route Here
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4. Quick Camera & Fullscreen Map Controls */}
            <div className="dss-ctrl-group">
              {viewMode !== "gmaps" && (
                <>
                  <button
                    type="button"
                    className="dss-ctrl-btn"
                    onClick={() => handleZoomToShip(true)}
                    title="Zoom to RV Polar Explorer"
                  >
                    Ship
                  </button>
                  <button
                    type="button"
                    className={`dss-ctrl-btn ${isShipSailing ? "active" : ""}`}
                    onClick={() => {
                      setShipStepIdx(null);
                      setIsShipSailing((s) => !s);
                    }}
                    title="Toggle smooth continuous ship navigation animation along optimal route"
                  >
                    {isShipSailing ? "⏸ Sailing" : "▶ Sail Ship"}
                  </button>
                  <button
                    type="button"
                    className={`dss-ctrl-btn ${showPipelineBar ? "active" : ""}`}
                    onClick={() => setShowPipelineBar((p) => !p)}
                    title="Show or hide the ML Iceberg Caution Pipeline bar"
                  >
                    {showPipelineBar ? "Hide ML Bar" : "ML Pipeline"}
                  </button>
                  {mlRouteHazardAlerts.length > 0 && (
                    <button
                      type="button"
                      className={`dss-ctrl-btn dss-ctrl-alert-btn ${
                        showHazardNotification ? "active" : ""
                      }`}
                      onClick={() => setShowHazardNotification((h) => !h)}
                      title="Show or hide Top-Right ML Iceberg Drift Hazard Notification"
                    >
                      ⚠ ML Alert ({mlRouteHazardAlerts[0].ml_hazard_prob_pct}%)
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className="dss-ctrl-btn"
                onClick={handleExportEcdisGeoJson}
                disabled={!routeData && !icebergs?.length && !week2Detections?.features?.length}
                aria-label="Export ECDIS GeoJSON"
                title="Download active ship route and detected icebergs as RFC 7946 GeoJSON for offline ECDIS navigation"
              >
                {ecdisExportFeedback ? "✓ ECDIS" : "ECDIS"}
              </button>
              {viewMode !== "gmaps" && (
                <button
                  type="button"
                  className={`dss-ctrl-btn ${showMapLegend ? "active" : ""}`}
                  onClick={() => setShowMapLegend(!showMapLegend)}
                  title="Toggle Map Legend"
                >
                  Legend
                </button>
              )}
              <button
                type="button"
                className={`dss-ctrl-btn ${
                  leftPanelOpen || rightPanelOpen ? "active" : ""
                }`}
                data-testid="toggle-pin-panels"
                onClick={() => {
                  if (leftPanelOpen || rightPanelOpen) {
                    closeLeftDrawer();
                    closeRightDrawer();
                  } else {
                    setLeftPanelOpen(true);
                    setRightPanelOpen(true);
                  }
                }}
                title="Pin or hide both floating side drawers (hover screen edges anytime for live slide-over)"
              >
                {leftPanelOpen || rightPanelOpen ? "Hide Panels" : "Pin Panels"}
              </button>
            </div>
          </div>

          {/* Collapsible ML Iceberg Caution & Navigation Decision-Support Pipeline Strip (Never overlaps control bar) */}
          {showPipelineBar && routeData?.ml_route_assessment && (
            <div className="dss-ml-pipeline-bar">
              <div className="dss-mlp-steps">
                <div className="dss-mlp-step">
                  <span className="dss-mlp-tag">1. INPUTS</span>
                  <strong>
                    NSIDC SIC + {icebergs?.length || 4} USNIC Bergs + Wind/Current
                  </strong>
                </div>
                <span className="dss-mlp-arrow" aria-hidden="true">
                  →
                </span>
                <div className="dss-mlp-step">
                  <span className="dss-mlp-tag">2. ML CAUTION ASSESSMENT</span>
                  <strong>
                    Baseline:{" "}
                    <span className="warn-text">
                      {routeData.ml_route_assessment.baseline_caution_short ||
                        routeData.ml_route_assessment.baseline_short ||
                        "HIGH"}{" "}
                      (
                      {routeData.ml_route_assessment.baseline_max_prob_pct ??
                        routeData.ml_route_assessment.baseline_peak_prob_pct ??
                        76}
                      %)
                    </span>{" "}
                    · Conf{" "}
                    {routeData.ml_route_assessment.model_confidence_pct ?? 89}%
                  </strong>
                </div>
                <span className="dss-mlp-arrow" aria-hidden="true">
                  →
                </span>
                <div className="dss-mlp-step">
                  <span className="dss-mlp-tag">3. RECOMMENDED ROUTE</span>
                  <strong>
                    Optimal A*:{" "}
                    <span
                      style={{
                        color:
                          routeData.ml_route_assessment
                            .recommended_caution_color ||
                          routeData.ml_route_assessment.recommended_color ||
                          "#10b981",
                      }}
                    >
                      {routeData.ml_route_assessment
                        .recommended_caution_short ||
                        routeData.ml_route_assessment.recommended_short ||
                        "LOW"}{" "}
                      (
                      {routeData.ml_route_assessment.recommended_max_prob_pct ??
                        routeData.ml_route_assessment
                          .recommended_peak_prob_pct ??
                        18}
                      %)
                    </span>{" "}
                    · CPA{" "}
                    {routeData.ml_route_assessment.min_cpa_fc_km ??
                      routeData.ml_route_assessment.min_cpa_recommended_km ??
                      112}{" "}
                    km (
                    {routeData.ml_route_assessment.cpa_berg_id ||
                      routeData.ml_route_assessment.primary_berg_id ||
                      "D-28"}
                    )
                  </strong>
                </div>
              </div>
              <div className="dss-mlp-actions">
                <button
                  type="button"
                  className={`dss-mlp-btn ${
                    activeLayer === "risk_iceberg" ? "active" : ""
                  }`}
                  onClick={() => {
                    setSwipeEnabled(false);
                    setActiveLayer(
                      activeLayer === "risk_iceberg" ? "ml" : "risk_iceberg"
                    );
                  }}
                  title="Toggle 7-day ML Iceberg Caution Probability Heatmap on Globe/Chart"
                >
                  {activeLayer === "risk_iceberg"
                    ? "Showing ML Caution Field"
                    : "ML Caution Field"}
                </button>
                <button
                  type="button"
                  className={`dss-mlp-btn ${showShipBridge ? "active" : ""}`}
                  onClick={() => setShowShipBridge((s) => !s)}
                  title="Toggle Live Ship Tactical Ice & Iceberg Radar HUD"
                >
                  Ship Radar
                </button>
                <button
                  type="button"
                  className="dss-mlp-close"
                  onClick={() => setShowPipelineBar(false)}
                  title="Hide ML Pipeline Bar"
                  aria-label="Hide ML Pipeline Bar"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {/* Top-Right ML Iceberg Drift Forecast Hazard Notification Component */}
          {viewMode !== "gmaps" && showHazardNotification && mlRouteHazardAlerts.length > 0 && (() => {
            const safeIdx = Math.min(
              activeHazardIdx,
              mlRouteHazardAlerts.length - 1
            );
            const alert = mlRouteHazardAlerts[safeIdx];
            if (!alert) return null;
            return (
              <div
                className={`dss-ml-hazard-toast ${
                  showPipelineBar ? "with-pipeline-open" : ""
                } ${alert.is_route_exposed ? "is-exposed" : "is-mitigated"}`}
                role="alert"
                aria-live="polite"
              >
                <div className="dss-mht-top">
                  <div className="dss-mht-title-wrap">
                    <span className="dss-mht-pulse" />
                    <span className="dss-mht-eyebrow mono">
                      ML ICEBERG DRIFT FORECAST ALERT
                    </span>
                  </div>
                  <div className="dss-mht-top-right">
                    <span className="dss-mht-conf mono">
                      Conf {alert.model_confidence_pct}%
                    </span>
                    <button
                      type="button"
                      className="dss-mht-close"
                      onClick={() => setShowHazardNotification(false)}
                      title="Dismiss hazard notification (re-open anytime from top bar)"
                      aria-label="Dismiss hazard notification"
                    >
                      ×
                    </button>
                  </div>
                </div>

                {mlRouteHazardAlerts.length > 1 && (
                  <div className="dss-mht-tabs">
                    {mlRouteHazardAlerts.slice(0, 3).map((item, idx) => (
                      <button
                        key={item.id || `${item.berg_id || "hazard"}-${idx}`}
                        type="button"
                        className={`dss-mht-tab ${
                          idx === safeIdx ? "active" : ""
                        }`}
                        onClick={() => setActiveHazardIdx(idx)}
                      >
                        {item.berg_id} ({item.ml_hazard_prob_pct}%)
                      </button>
                    ))}
                  </div>
                )}

                <div className="dss-mht-header-row">
                  <div>
                    <h4>{alert.berg_name}</h4>
                    <span className="mono dss-mht-sub">
                      Intercept T+{alert.intercept_hour}h (Lead +
                      {alert.intercept_lead_days}d) · Drift{" "}
                      {alert.drift_km_day} km/d · ±{alert.cone_km} km Cone
                    </span>
                  </div>
                  <span
                    className={`dss-caution-pill level-${(
                      alert.ml_caution_short || "high"
                    ).toLowerCase()}`}
                  >
                    {alert.ml_caution_short} · {alert.ml_hazard_prob_pct}%
                  </span>
                </div>

                <p className="dss-mht-summary">{alert.summary_text}</p>

                <div className="dss-mht-metrics mono">
                  <div>
                    <span>DRIFT CONE RISK</span>
                    <strong className="warn-text">
                      {alert.ml_hazard_prob_pct}% (±{alert.cone_km} km)
                    </strong>
                  </div>
                  <div>
                    <span>SHIP PATH RISK</span>
                    <strong className="cyan-text">
                      {alert.plotted_route_prob_pct ??
                        routeData?.ml_route_assessment?.recommended_mean_prob_pct ??
                        16}
                      % ({alert.plotted_cpa_km} km CPA)
                    </strong>
                  </div>
                  <div>
                    <span>SHIP ROUTE VERDICT</span>
                    <strong
                      className={
                        alert.is_route_exposed ? "warn-text" : "pos"
                      }
                    >
                      {alert.is_route_exposed
                        ? "CAUTION · NEAR CONE"
                        : "SAFE TO TRAVEL ✓"}
                    </strong>
                  </div>
                </div>

                <div className="dss-mht-driver">
                  <span className="mono">TOP ML DRIVER:</span>{" "}
                  <strong>{alert.dominant_ml_driver}</strong>
                </div>

                <div className="dss-mht-actions">
                  <button
                    type="button"
                    className="dss-mht-btn primary"
                    onClick={() => {
                      setShowIcebergs(true);
                      handleFocusMapCoord(alert.x_m, alert.y_m, true);
                    }}
                  >
                    Inspect {alert.berg_id} on Map
                  </button>
                  <button
                    type="button"
                    className={`dss-mht-btn ${
                      activeLayer === "risk_iceberg" ? "active" : ""
                    }`}
                    onClick={() => {
                      setSwipeEnabled(false);
                      setActiveLayer(
                        activeLayer === "risk_iceberg" ? "ml" : "risk_iceberg"
                      );
                    }}
                  >
                    {activeLayer === "risk_iceberg"
                      ? "Hide ML Field"
                      : "View ML Caution Field"}
                  </button>
                  {(alert.is_route_exposed || wRisk < 0.65) && (
                    <button
                      type="button"
                      className="dss-mht-btn warn"
                      onClick={() => {
                        setWRisk(0.85);
                        setShowCourseCorrections(true);
                      }}
                    >
                      Boost Detour (λ=0.85)
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Active "Select Destination" Mode Banner */}
          {isSelectingDestination && (
            <div className="dss-dest-mode-banner">
              <span>
                Click anywhere on the map to place your destination pin.
              </span>
              <button
                type="button"
                onClick={() => setIsSelectingDestination(false)}
              >
                Cancel
              </button>
            </div>
          )}

          {/* 3D Interactive Polar Globe & Satellite Map vs. 2D OpenLayers Polar Chart */}
          {viewMode === "3d" && (
            <Map3DView
              ref={map3DRef}
              scenario={scenario}
              forecast={forecast}
              activeSlice={activeSliceState || activeSliceRef.current}
              elevationSlice={elevationGrid}
              surfaceTypeSlice={surfaceTypeGrid}
              timelineStep={timelineStep}
              basemapStyle={basemapStyle}
              globeMode={globeMode}
              onToggleGlobeMode={() => setGlobeMode((g) => !g)}
              verticalExaggeration={verticalExaggeration}
              showIceContours={showIceContours}
              showIceVectors={showIceVectors}
              showRoutes={showRoutes}
              showCourseCorrections={showCourseCorrections}
              showIcebergs={showIcebergs}
              showStations={showStations}
              showGraticule={showGraticule}
              showRoads={showRoads}
              showWeatherFigures={showWeatherFigures}
              weatherOverlays={weatherOverlays}
              showH3Grid={showH3Grid}
              h3Cells={h3Cells}
              h3Resolution={h3Resolution}
              selectedH3Index={selectedTarget?.h3Index || null}
              onCameraZoomChange={(r) => setCameraRadius3d(r)}
              routeData={routeData}
              week8V2Plan={week8V2Plan}
              week67Tracks={week67Tracks}
              icebergs={icebergs}
              activeShipTelemetry={activeShipTelemetry}
              selectedDestination={selectedDestination}
              isSelectingDestination={isSelectingDestination}
              onToggleSelectDestination={() =>
                setIsSelectingDestination((s) => !s)
              }
              onSelectDestinationPoint={(pt) =>
                handlePickDestinationPoint({ ...pt, autoRoute: true })
              }
              onClearDestination={handleClearDestination}
              onInspectFeature={(info) => setSelectedTarget(info)}
              probeTextRef={probeTextRef}
              paused={showLanding}
            />
          )}

          {viewMode === "gmaps" && (
            <GoogleMapsPolarView
              stations={gmapsStations}
              icebergs={gmapsIcebergs}
              ship={gmapsShip}
              routePath={gmapsRoutePath}
            />
          )}

          <div
            ref={mapContainerRef}
            className="dss-map"
            style={{
              display: viewMode === "2d" ? "block" : "none",
            }}
          />

          {/* 2D Chart On-Map Destination Controls when in 2D mode */}
          {viewMode === "2d" && (
            <div className="dss-map2d-dest-bar">
              <button
                type="button"
                className={`dss-onmap-dest-btn ${
                  isSelectingDestination ? "active" : ""
                }`}
                onClick={() => setIsSelectingDestination((s) => !s)}
              >
                {isSelectingDestination
                  ? "Click Map to Place Pin..."
                  : selectedDestination
                  ? "Move Destination Pin"
                  : "Choose Destination"}
              </button>
              {selectedDestination && (
                <button type="button" onClick={handleClearDestination}>
                  Clear Pin
                </button>
              )}
            </div>
          )}

          {/* "Choose Where I Want to Go" — Selected Destination Telemetry & Route Confirmation Card */}
          {selectedDestination && (
            <div className="dss-dest-card">
              <div className="dss-dest-card-head">
                <div>
                  <span className="dss-dest-badge">
                    SELECTED DESTINATION PIN{" "}
                    {loadingDestInfo ? "(UPDATING...)" : ""}
                  </span>
                  <h3>
                    {selectedDestination.custom_name ||
                      selectedDestination.nearest_feature ||
                      "Custom Polar Coordinates"}
                  </h3>
                  <p className="mono">
                    Lat {Math.abs(selectedDestination.lat).toFixed(3)}°S, Lon{" "}
                    {Math.abs(selectedDestination.lon).toFixed(3)}°
                    {selectedDestination.lon >= 0 ? "E" : "W"} · Grid Cell (
                    {selectedDestination.row}, {selectedDestination.col})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearDestination}
                  aria-label="Clear selected destination"
                  title="Remove destination pin"
                >
                  ×
                </button>
              </div>

              <div className="dss-dest-grid">
                <div>
                  <span>SURFACE TYPE</span>
                  <strong>{selectedDestination.surface_type}</strong>
                </div>
                <div>
                  <span>ELEVATION / DEPTH</span>
                  <strong className="mono">
                    {selectedDestination.elevation_m >= 0 ? "+" : ""}
                    {selectedDestination.elevation_m} m
                  </strong>
                </div>
                <div>
                  <span>LOCAL SEA ICE</span>
                  <strong
                    className={`mono ${
                      selectedDestination.sic_pct >= 40
                        ? "warn-text"
                        : "cyan-text"
                    }`}
                  >
                    {selectedDestination.is_land
                      ? "Land / Shelf"
                      : `${selectedDestination.sic_pct}% SIC`}
                  </strong>
                </div>
                <div>
                  <span>DISTANCE &amp; ETA</span>
                  <strong className="mono">
                    {selectedDestination.direct_distance_km} km (
                    {selectedDestination.direct_distance_nm} NM) · ~
                    {selectedDestination.estimated_transit_hours}h
                  </strong>
                </div>
              </div>

              {selectedDestination.is_land && (
                <p className="dss-dest-note">
                  Inland / Ice-Shelf target: A* routes ship to nearest navigable
                  coastal anchorage ({Math.abs(selectedDestination.nav_lat).toFixed(
                    2
                  )}
                  °S, {Math.abs(selectedDestination.nav_lon).toFixed(2)}°E) +
                  overland traverse link.
                </p>
              )}

              <div className="dss-dest-actions">
                <button
                  type="button"
                  className="dss-btn-primary dss-dest-primary-btn"
                  disabled={loadingRoute || loadingDestInfo}
                  onClick={() =>
                    handleActivateRouteToDestination(selectedDestination)
                  }
                >
                  {loadingRoute
                    ? "Computing Optimal A* Route..."
                    : customDestination &&
                      customDestination.row === selectedDestination.row &&
                      customDestination.col === selectedDestination.col
                    ? `Route Active (${
                        fcMetrics?.distance_km ?? selectedDestination.direct_distance_km
                      } km · ${fcMetrics?.hours ?? selectedDestination.estimated_transit_hours}h) — Focus`
                    : "Use This Location (Route Ship Here)"}
                </button>
                <div className="dss-dest-sub-actions">
                  <button
                    type="button"
                    className={`dss-btn-secondary ${
                      isSelectingDestination ? "selecting" : ""
                    }`}
                    onClick={() =>
                      setIsSelectingDestination(!isSelectingDestination)
                    }
                  >
                    {isSelectingDestination ? "Click Map..." : "Move Pin"}
                  </button>
                  <button
                    type="button"
                    className="dss-btn-secondary"
                    onClick={() =>
                      handleFocusMapCoord(
                        selectedDestination.x_m,
                        selectedDestination.y_m,
                        true
                      )
                    }
                  >
                    Zoom To Pin
                  </button>
                  <button
                    type="button"
                    className="dss-btn-secondary"
                    onClick={handleClearDestination}
                  >
                    Clear Pin
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Understandable On-Map Visual Legend Card Explaining Every Surface, Feature & Route Element */}
          {showMapLegend && (
            <div className="dss-map-legend-overlay">
              <div className="dss-ml-head">
                <strong>3D / 2D POLAR MAP VISUAL LEGEND</strong>
                <button
                  type="button"
                  onClick={() => setShowMapLegend(false)}
                  aria-label="Close legend"
                >
                  ×
                </button>
              </div>
              <div className="dss-ml-cols">
                <div className="dss-ml-col">
                  <span className="dss-ml-sub">SURFACE &amp; TERRAIN</span>
                  <div className="dss-ml-item">
                    <span className="swatch-box ocean" /> Southern Ocean &amp; Bathymetry
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-box marginal-ice" /> Marginal Sea Ice (15–40% SIC)
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-box pack-ice" /> Heavy Pack Ice Ridge (≥40% SIC)
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-box shelf" /> Floating Glacial Ice Shelf
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-box rock" /> Coastal Bedrock Oasis (Land)
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-box mountain" /> 3D Mountains &amp; Ice Plateau
                  </div>
                </div>
                <div className="dss-ml-col">
                  <span className="dss-ml-sub">NAVIGATION &amp; MARKERS</span>
                  <div className="dss-ml-item">
                    <span className="swatch-dot ship" /> RV Polar Explorer (Live Ship)
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-line optimal" /> Optimal A* Path + Flow Chevrons
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-line cc" /> Course Correction (CC) &amp; Hazard
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-dot station" /> Research Station (Bharati, Maitri)
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-dot berg" /> 3D Tabular Iceberg + 7d Cone
                  </div>
                  <div className="dss-ml-item">
                    <span className="swatch-dot dest" /> Selected Destination Pin + Road
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live Ship Location & Tactical Local Ice Radar HUD */}
          {showShipBridge && activeShipTelemetry && (
            <div className="dss-ship-bridge-hud">
              <div className="dss-sb-head">
                <div>
                  <span className="dss-sb-tag">
                    LIVE VESSEL LOCATION &amp; TACTICAL RADAR
                  </span>
                  <h3>
                    {scenario?.ship?.name || "RV Polar Explorer"}{" "}
                    <span className="mono">
                      ({Math.abs(activeShipTelemetry.lat).toFixed(2)}°S,{" "}
                      {Math.abs(activeShipTelemetry.lon).toFixed(2)}°E)
                    </span>
                  </h3>
                </div>
                <div className="dss-sb-actions">
                  <button
                    type="button"
                    className={isShipSailing ? "active" : ""}
                    onClick={() => {
                      setShipStepIdx(null);
                      setIsShipSailing((s) => !s);
                    }}
                    title="Animate or pause live ship navigation"
                  >
                    {isShipSailing ? "⏸ Pause" : "▶ Sail"}
                  </button>
                  <button
                    type="button"
                    className={autoFollowShip ? "active" : ""}
                    onClick={() => setAutoFollowShip((f) => !f)}
                    title="Lock camera onto moving ship"
                  >
                    {autoFollowShip ? "Following" : "Follow"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoomToShip(true)}
                    title="Center and zoom map onto ship"
                  >
                    Center Map
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowShipBridge(false)}
                    aria-label="Minimize ship radar HUD"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="dss-sb-body">
                <ShipBridgeScope
                  shipTel={activeShipTelemetry}
                  fcPath={routeData?.forecast_aware?.xy}
                  stPath={routeData?.static?.xy}
                  activeSlice={activeSliceRef.current}
                  extent={scenario?.extent}
                  shape={scenario?.shape}
                  icebergs={icebergs}
                  timelineStep={timelineStep}
                />

                <div className="dss-sb-readout">
                  <div className="dss-sb-grid">
                    <div>
                      <span>GEOGRAPHIC POS</span>
                      <strong className="mono">
                        {Math.abs(activeShipTelemetry.lat).toFixed(2)}°S,{" "}
                        {Math.abs(activeShipTelemetry.lon).toFixed(2)}°E
                      </strong>
                    </div>
                    <div>
                      <span>HEADING / SPEED</span>
                      <strong className="mono">
                        COG {activeShipTelemetry.cog_deg}° ·{" "}
                        {activeShipTelemetry.speed_kmh} km/h
                      </strong>
                    </div>
                    <div>
                      <span>LOCAL ICE (SIC)</span>
                      <strong
                        className={`mono ${
                          activeShipTelemetry.sic >= 0.35
                            ? "warn-text"
                            : "cyan-text"
                        }`}
                      >
                        {(activeShipTelemetry.sic * 100).toFixed(1)}% SIC
                      </strong>
                    </div>
                    <div>
                      <span>ML ICEBERG CAUTION</span>
                      <strong
                        className="mono"
                        style={{
                          color: activeShipTelemetry.caution_color || "#10b981",
                        }}
                      >
                        {activeShipTelemetry.caution_short || "LOW"} (
                        {Math.round(
                          (activeShipTelemetry.ml_caution_prob ?? 0.14) * 100
                        )}
                        %) · {activeShipTelemetry.nearest_iceberg_id}{" "}
                        {activeShipTelemetry.nearest_iceberg_km}km
                      </strong>
                    </div>
                  </div>

                  {/* Interactive Ship Location Scrubber along Optimal Path */}
                  <div className="dss-sb-scrubber">
                    <div className="dss-sb-scrub-head">
                      <span>Scrub Ship Position Along Optimal Path</span>
                      {shipStepIdx !== null && (
                        <button
                          type="button"
                          onClick={() => setShipStepIdx(null)}
                        >
                          Sync to Timeline
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, activeShipTelemetry.totalSteps - 1)}
                      step={0.1}
                      value={activeShipTelemetry.smoothStep ?? activeShipTelemetry.idx}
                      onChange={(e) => {
                        setIsShipSailing(false);
                        const v = Number(e.target.value);
                        smoothShipRef.current = v;
                        setSmoothShipStep(v);
                        setShipStepIdx(v);
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Interactive Click-to-Inspect Feature Telemetry Card */}
          {selectedTarget && (
            <div className="dss-map-inspect-card">
              <div className="dss-inspect-head">
                <div>
                  <span className="dss-inspect-kind">{selectedTarget.kind}</span>
                  <h3>{selectedTarget.title}</h3>
                  <p>{selectedTarget.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTarget(null)}
                  aria-label="Close target inspector"
                >
                  ×
                </button>
              </div>
              <div className="dss-inspect-metrics">
                {selectedTarget.metrics?.map((m, i) => (
                  <div key={i} className="dss-inspect-row">
                    <span>{m.label}</span>
                    <strong className="mono">{m.value}</strong>
                  </div>
                ))}
              </div>
              {selectedTarget.backscatterSignature && (
                <div className="mvp-inspect-sar">
                  <div className="mvp-inspect-sar-head">
                    <span>Backscatter Signature (σ⁰ dB)</span>
                    <strong className="mono">
                      CFAR {selectedTarget.backscatterSignature.cfarSigma}σ
                    </strong>
                  </div>
                  <div className="mvp-inspect-bars">
                    {[
                      {
                        label: "Peak HH",
                        db: selectedTarget.backscatterSignature.hhDb,
                        color: "#f59e0b",
                      },
                      {
                        label: "Peak HV",
                        db: selectedTarget.backscatterSignature.hvDb,
                        color: "#22d3ee",
                      },
                      {
                        label: "Ocean BG",
                        db: selectedTarget.backscatterSignature.oceanBgDb,
                        color: "#64748b",
                      },
                    ].map((b) => {
                      const pct = Math.max(8, Math.min(100, ((b.db + 28) / 26) * 100));
                      return (
                        <div key={b.label} className="mvp-bar-row">
                          <span>{b.label}</span>
                          <div className="mvp-bar-track">
                            <div
                              className="mvp-bar-fill"
                              style={{ width: `${pct}%`, background: b.color }}
                            />
                          </div>
                          <strong className="mono">{b.db} dB</strong>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {selectedTarget.plainConfidence && (
                <p className="mvp-inspect-confidence">
                  {selectedTarget.plainConfidence}
                </p>
              )}
              {selectedTarget.h3FactorBreakdown && (
                <div className="mvp-inspect-sar">
                  <div className="mvp-inspect-sar-head">
                    <span>H3 Four-Layer Risk Attribution</span>
                    <strong className="mono" style={{ color: "#f59e0b" }}>
                      Top: {selectedTarget.h3FactorBreakdown.topFactor}
                    </strong>
                  </div>
                  <div className="mvp-inspect-bars">
                    {selectedTarget.h3FactorBreakdown.factors.map((f) => (
                      <div key={f.label} className="mvp-bar-row">
                        <span>{f.label}</span>
                        <div className="mvp-bar-track">
                          <div
                            className="mvp-bar-fill"
                            style={{ width: `${Math.max(6, f.score)}%`, background: f.color }}
                          />
                        </div>
                        <strong className="mono">{f.score}%</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right Floating Telemetry & Route Planner Drawer (Hover edge to slide over map) */}
        <aside
          className={`dss-sidebar dss-right ${
            isRightVisible ? "is-visible" : "is-hidden"
          } ${rightPanelOpen ? "is-pinned" : ""}`}
          aria-hidden={!isRightVisible}
          data-testid="drawer-right"
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") openRightHover();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") scheduleCloseRightHover();
          }}
          onFocusCapture={() => setRightFocusWithin(true)}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setRightFocusWithin(false);
            }
          }}
        >
          <div className="dss-sidebar-top">
            <div className="dss-sidebar-title-group">
              <span className="dss-sidebar-accent-dot" />
              <span>Route Planner</span>
              <span
                className={`dss-drawer-mode-badge ${
                  rightPanelOpen ? "pinned" : "hover"
                }`}
              >
                {rightPanelOpen ? "Pinned" : "Hover"}
              </span>
            </div>
            <div className="dss-sidebar-top-actions">
              <button
                type="button"
                className={`dss-pin-panel-btn ${rightPanelOpen ? "active" : ""}`}
                onClick={toggleRightPin}
                data-testid="pin-right-panel"
                title={
                  rightPanelOpen
                    ? "Unpin drawer so it auto-hides when mouse leaves"
                    : "Pin drawer open while working on the map"
                }
              >
                {rightPanelOpen ? "Unpin" : "Pin"}
              </button>
              <button
                type="button"
                className="dss-close-panel-btn"
                onClick={closeRightDrawer}
                data-testid="close-right-panel"
                aria-label="Close Route Planner drawer"
                title="Close drawer (Esc)"
              >
                ✕
              </button>
            </div>
          </div>

          <section className="dss-panel">
            <label className="dss-field">
              <span>Active Route Destination</span>
              <select
                value={leg}
                onChange={(e) => {
                  setShipPos(null);
                  setCustomDestination(null);
                  setSelectedDestination(null);
                  setLeg(e.target.value);
                }}
              >
                <option value="bharati->maitri">
                  Bharati Station to Maitri Station
                </option>
                <option value="ice_entry->bharati">
                  Ice Entry (56°S, 52.5°E) to Bharati Station
                </option>
                <option value="ice_entry->maitri">
                  Ice Entry (56°S, 52.5°E) to Maitri Station
                </option>
              </select>
            </label>

            {/* On-Map Custom Destination Controls */}
            <div className="dss-dest-planner-box">
              {customDestination ? (
                <div className="dss-dest-active-pill">
                  <div>
                    <span className="dss-dest-pill-tag">CUSTOM DESTINATION</span>
                    <strong>
                      {customDestination.custom_name ||
                        customDestination.nearest_feature}
                    </strong>
                    <span className="mono">
                      {Math.abs(customDestination.lat).toFixed(2)}°S,{" "}
                      {Math.abs(customDestination.lon).toFixed(2)}°
                      {customDestination.lon >= 0 ? "E" : "W"}
                    </span>
                  </div>
                  <div className="dss-dest-pill-btns">
                    <button
                      type="button"
                      className={isSelectingDestination ? "active" : ""}
                      onClick={() =>
                        setIsSelectingDestination(!isSelectingDestination)
                      }
                    >
                      {isSelectingDestination ? "Click Map..." : "Move Pin"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleFocusMapCoord(
                          customDestination.x_m,
                          customDestination.y_m,
                          true
                        )
                      }
                    >
                      Zoom
                    </button>
                    <button type="button" onClick={handleClearDestination}>
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className={`dss-btn-secondary dss-btn-full ${
                    isSelectingDestination ? "selecting" : ""
                  }`}
                  onClick={() =>
                    setIsSelectingDestination(!isSelectingDestination)
                  }
                >
                  {isSelectingDestination
                    ? "Click anywhere on Map..."
                    : "Choose Destination on Map"}
                </button>
              )}
            </div>

            <div className="dss-slider-block">
              <div className="dss-slider-title">
                <span>Ice-Risk Weight (λ)</span>
                <strong className="mono">{wRisk.toFixed(2)}</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={wRisk}
                onChange={(e) => setWRisk(Number(e.target.value))}
              />
            </div>

            {/* Live Ship Navigation Animator Card (Well-Spaced Multi-Row Interactive Controller) */}
            <div className="dss-ship-anim-box">
              <div className="dss-ship-anim-top">
                <div className="dss-ship-anim-status">
                  <span
                    className={`dss-anim-dot ${
                      isShipSailing ? "sailing" : "paused"
                    }`}
                  />
                  <span className="mono">SHIP NAVIGATION ANIMATOR</span>
                </div>
                <span className="mono dss-ship-anim-badge">
                  {activeShipTelemetry
                    ? `${activeShipTelemetry.progressPct}% · T+${Math.round(
                        activeShipTelemetry.hour
                      )}h`
                    : "Ready"}
                </span>
              </div>

              {/* Live Sub-Waypoint Telemetry Readout Strip */}
              {activeShipTelemetry && (
                <div className="dss-ship-anim-telemetry">
                  <div>
                    <span>HEADING</span>
                    <strong className="mono">
                      {activeShipTelemetry.cog_deg}°
                    </strong>
                  </div>
                  <div>
                    <span>SPEED</span>
                    <strong className="mono">
                      {activeShipTelemetry.speed_kmh} km/h
                    </strong>
                  </div>
                  <div>
                    <span>LOCAL ICE</span>
                    <strong
                      className={`mono ${
                        activeShipTelemetry.sic >= 0.35
                          ? "warn-text"
                          : "cyan-text"
                      }`}
                    >
                      {Math.round(activeShipTelemetry.sic * 100)}% SIC
                    </strong>
                  </div>
                  <div>
                    <span>SHIP POS RISK</span>
                    <strong
                      className="mono"
                      style={{
                        color: activeShipTelemetry.caution_color || "#10b981",
                      }}
                    >
                      {activeShipTelemetry.caution_short || "SAFE"}{" "}
                      {Math.round(
                        (activeShipTelemetry.ml_caution_prob ?? 0.14) * 100
                      )}
                      %
                    </strong>
                  </div>
                </div>
              )}

              {/* Interactive Route Progress Scrubber Bar */}
              {routeData?.forecast_aware?.xy?.length > 1 && (
                <div className="dss-ship-anim-scrubber">
                  <div className="dss-ship-anim-scrub-labels">
                    <span>Start</span>
                    <span className="mono">
                      Drag to Scrub Corridor Position
                    </span>
                    <span>Goal</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={routeData.forecast_aware.xy.length - 1}
                    step={0.1}
                    value={smoothShipStep}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setIsShipSailing(false);
                      smoothShipRef.current = val;
                      setSmoothShipStep(val);
                      setShipStepIdx(Math.round(val));
                    }}
                  />
                </div>
              )}

              {/* Primary Action Row: Play/Pause + Camera Follow Lock */}
              <div className="dss-ship-anim-primary-row">
                <button
                  type="button"
                  className={`dss-sail-toggle ${
                    isShipSailing ? "sailing" : ""
                  }`}
                  onClick={() => {
                    setShipStepIdx(null);
                    setIsShipSailing((s) => !s);
                  }}
                >
                  {isShipSailing ? "⏸ Pause Ship" : "▶ Animate Ship"}
                </button>

                <button
                  type="button"
                  className={`dss-sail-follow ${
                    autoFollowShip ? "active" : ""
                  }`}
                  onClick={() => {
                    const next = !autoFollowShip;
                    setAutoFollowShip(next);
                    if (next) handleZoomToShip(false);
                  }}
                  title="Lock camera onto moving ship"
                >
                  {autoFollowShip ? "◎ Camera Lock: ON" : "◎ Follow Ship"}
                </button>
              </div>

              {/* Speed Cadence Segmented Selector */}
              <div className="dss-ship-anim-speed-row">
                <span className="mono dss-speed-label">SPEED</span>
                <div className="dss-sail-speeds">
                  {[0.5, 1, 2, 3].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      className={shipSailSpeed === sp ? "active" : ""}
                      onClick={() => {
                        setShipSailSpeed(sp);
                        if (!isShipSailing) setIsShipSailing(true);
                      }}
                      title={`Set ship sailing speed to ${sp}x`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="dss-action-row">
              <button
                type="button"
                className="dss-btn-secondary"
                onClick={handleAdvanceDay}
                disabled={loadingRoute}
                style={{ flex: 1 }}
              >
                {loadingRoute ? "Replanning..." : "Step Voyage +1 Day"}
              </button>
              <button
                type="button"
                className="dss-btn-secondary"
                onClick={handleResetVoyage}
              >
                Reset
              </button>
            </div>

            <div className="dss-action-row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="dss-btn-secondary"
                onClick={handleExportEcdisGeoJson}
                disabled={!routeData && !icebergs?.length && !week2Detections?.features?.length}
                style={{
                  flex: 1,
                  borderColor: "rgba(34, 211, 238, 0.45)",
                  color: "#a5f3fc",
                }}
                title="Download active ship route, waypoints, and detected icebergs as WGS84 GeoJSON for offline ECDIS"
              >
                {ecdisExportFeedback || "Export ECDIS GeoJSON"}
              </button>
              <button
                type="button"
                className="dss-btn-secondary"
                onClick={handleExportWaypointsCsv}
                disabled={!fcMetrics?.waypoints?.length}
                title="Download waypoint schedule as CSV"
              >
                CSV
              </button>
            </div>
          </section>

          {/* Compact Route Metrics Summary */}
          <section className="dss-panel">
            <div className="dss-panel-head">
              <h2>Route Summary</h2>
            </div>

            {fcMetrics?.ok && stMetrics?.ok ? (
              <>
                <div className="dss-metric-grid dss-metric-highlight">
                  <div className="dss-metric-cell">
                    <span className="dss-metric-label">Heavy-Ice Saved</span>
                    <div
                      className={`dss-metric-val ${
                        stMetrics.heavy_ice_hours - fcMetrics.heavy_ice_hours >= 0
                          ? "pos"
                          : "neg"
                      }`}
                    >
                      {stMetrics.heavy_ice_hours - fcMetrics.heavy_ice_hours >= 0
                        ? "+"
                        : ""}
                      {(
                        stMetrics.heavy_ice_hours - fcMetrics.heavy_ice_hours
                      ).toFixed(1)}
                      <small>h</small>
                    </div>
                  </div>
                  <div className="dss-metric-cell">
                    <span className="dss-metric-label">Time Saved</span>
                    <div
                      className={`dss-metric-val ${
                        stMetrics.hours - fcMetrics.hours >= 0 ? "pos" : "neg"
                      }`}
                    >
                      {stMetrics.hours - fcMetrics.hours >= 0 ? "+" : ""}
                      {(stMetrics.hours - fcMetrics.hours).toFixed(1)}
                      <small>h</small>
                    </div>
                  </div>
                </div>

                <div className="dss-route-comparison-table">
                  <div className="dss-rc-header">
                    <span>Metric</span>
                    <span className="cyan-text">Optimal A*</span>
                    <span className="muted-text">Baseline</span>
                  </div>
                  <div className="dss-rc-row">
                    <span>Duration</span>
                    <strong className="mono">{vesselFuelSummary.adjustedHours} h</strong>
                    <span className="mono">{stMetrics.hours} h</span>
                  </div>
                  <div className="dss-rc-row">
                    <span>Distance</span>
                    <strong className="mono">{fcMetrics.distance_km} km</strong>
                    <span className="mono">{stMetrics.distance_km} km</span>
                  </div>
                  <div className="dss-rc-row">
                    <span>Heavy Ice</span>
                    <strong className="mono accent">
                      {fcMetrics.heavy_ice_hours} h
                    </strong>
                    <span className="mono">{stMetrics.heavy_ice_hours} h</span>
                  </div>
                  {routeData?.ml_route_assessment && (
                    <>
                      <div className="dss-rc-row">
                        <span>Path Mean Risk</span>
                        <strong className="mono pos">
                          {
                            routeData.ml_route_assessment
                              .recommended_mean_prob_pct
                          }
                          % (Safe)
                        </strong>
                        <span className="mono warn-text">
                          {routeData.ml_route_assessment.baseline_mean_prob_pct}
                          %
                        </span>
                      </div>
                      <div className="dss-rc-row">
                        <span>Path Peak Risk</span>
                        <strong
                          className="mono"
                          style={{
                            color:
                              routeData.ml_route_assessment
                                .recommended_caution_color || "#10b981",
                          }}
                        >
                          {
                            routeData.ml_route_assessment
                              .recommended_caution_short
                          }{" "}
                          (
                          {
                            routeData.ml_route_assessment
                              .recommended_max_prob_pct
                          }
                          %)
                        </strong>
                        <span className="mono warn-text">
                          {routeData.ml_route_assessment.baseline_caution_short}{" "}
                          ({routeData.ml_route_assessment.baseline_max_prob_pct}
                          %)
                        </span>
                      </div>
                      <div className="dss-rc-row">
                        <span>Iceberg CPA</span>
                        <strong className="mono cyan-text">
                          {routeData.ml_route_assessment.min_cpa_fc_km} km
                        </strong>
                        <span className="mono">
                          {routeData.ml_route_assessment.min_cpa_st_km} km (
                          {routeData.ml_route_assessment.cpa_berg_id})
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* Integrated ML Iceberg Caution & Route Decision Explainability Block */}
                {routeData?.ml_route_assessment && (
                  <div className="dss-ml-route-decision-box">
                    <div className="dss-ml-rd-head">
                      <div>
                        <span className="dss-ml-rd-eyebrow">
                          ML ICEBERG CAUTION DECISION SUPPORT
                        </span>
                        <h3>
                          {
                            routeData.ml_route_assessment
                              .recommended_caution_level
                          }{" "}
                          Corridor
                        </h3>
                      </div>
                      <span
                        className="dss-ml-rd-conf mono"
                        title="Calibrated ML model classification confidence along route"
                      >
                        Conf{" "}
                        {routeData.ml_route_assessment.model_confidence_pct}%
                      </span>
                    </div>

                    <p className="dss-ml-rd-explain">
                      {routeData.ml_route_assessment.how_ml_steered_route}
                    </p>

                    <div className="dss-ml-rd-kpis">
                      <div>
                        <span>ML Risk Reduction</span>
                        <strong className="mono pos">
                          -
                          {
                            routeData.ml_route_assessment
                              .caution_risk_reduction_pct
                          }
                          % Peak Prob
                        </strong>
                      </div>
                      <div>
                        <span>Caution Zone Saved</span>
                        <strong className="mono pos">
                          +{routeData.ml_route_assessment.caution_hours_saved} h
                        </strong>
                      </div>
                      <div>
                        <span>Iceberg Clearance</span>
                        <strong className="mono cyan-text">
                          +
                          {Math.max(
                            0,
                            routeData.ml_route_assessment.cpa_clearance_gain_km
                          )}{" "}
                          km CPA
                        </strong>
                      </div>
                    </div>

                    {/* Why the Direct/Baseline Area is Risky — Real Model Feature Attributions */}
                    {routeData.ml_route_assessment.feature_attributions
                      ?.length > 0 && (
                      <div className="dss-ml-attr-block">
                        <div className="dss-ml-attr-title">
                          <span>
                            Why Area Is Risky (ML Feature Attribution)
                          </span>
                          <span className="mono">Share</span>
                        </div>
                        {routeData.ml_route_assessment.feature_attributions
                          .slice(0, 4)
                          .map((fa, idx) => {
                            const featLabel =
                              fa.feature || fa.name || `Factor ${idx + 1}`;
                            const sharePct = fa.share_pct ?? fa.sharePct ?? 25;
                            return (
                              <div
                                key={`${featLabel}-${idx}`}
                                className="dss-ml-attr-row"
                              >
                                <div className="dss-ml-attr-label">
                                  <span>{featLabel}</span>
                                  <strong className="mono">{sharePct}%</strong>
                                </div>
                                <div className="dss-ml-attr-bar">
                                  <div
                                    className="dss-ml-attr-fill"
                                    style={{
                                      width: `${Math.max(6, sharePct)}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {/* Actionable ML Course Corrections */}
                    {routeData.course_corrections?.length > 0 && (
                      <div className="dss-ml-cc-list">
                        <span className="dss-ml-attr-title">
                          Recommended ML Avoidance Maneuvers
                        </span>
                        {routeData.course_corrections
                          .slice(0, 2)
                          .map((cc, ccIdx) => (
                            <button
                              key={cc.id || `cc-${ccIdx}`}
                              type="button"
                              className="dss-ml-cc-item"
                              onClick={() => {
                                setShowCourseCorrections(true);
                                handleFocusMapCoord(cc.fc_x_m, cc.fc_y_m, true);
                              }}
                            >
                            <div className="dss-ml-cc-top">
                              <strong>
                                {cc.id}: {cc.maneuver} (T+{cc.hour}h)
                              </strong>
                              <span className="mono pos">
                                -{cc.ml_caution_avoided_pct ?? cc.sic_reduction_pct}% Risk
                              </span>
                            </div>
                            <span className="dss-ml-cc-sub">
                              {cc.ml_why_risky || cc.reason} · Click to inspect on map
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="dss-meta-line">Computing route...</p>
            )}
          </section>

          {/* Vessel Profile & Fuel Capacity Section */}
          <section className="dss-panel dss-panel-last">
            <div className="dss-panel-head">
              <h2>Vessel Profile &amp; Fuel</h2>
              <span className="mono cyan-text" style={{ fontSize: "10px" }}>
                {vesselProfile.iceClass.split(" ")[0]}{" "}
                {vesselProfile.iceClass.split(" ")[2] || ""}
              </span>
            </div>

            {/* Vessel Preset / Model Selector */}
            <label className="dss-field">
              <span>Vessel Type / Model</span>
              <select
                value={vesselProfile.id}
                onChange={(e) => {
                  const nextPreset = VESSEL_PRESETS[e.target.value];
                  if (nextPreset) setVesselProfile({ ...nextPreset });
                }}
              >
                {Object.values(VESSEL_PRESETS).map((vp) => (
                  <option key={vp.id} value={vp.id}>
                    {vp.name} — {vp.model}
                  </option>
                ))}
              </select>
            </label>

            {/* Editable Vessel Parameters Grid */}
            <div className="dss-vessel-inputs-grid">
              <label className="dss-field-compact">
                <span>Speed (km/h)</span>
                <input
                  type="number"
                  min={8}
                  max={36}
                  step={0.5}
                  value={vesselProfile.speedKmh}
                  onChange={(e) =>
                    setVesselProfile((prev) => ({
                      ...prev,
                      speedKmh: Math.max(8, Number(e.target.value) || 22),
                    }))
                  }
                />
              </label>

              <label className="dss-field-compact">
                <span>Max Safe SIC (%)</span>
                <input
                  type="number"
                  min={25}
                  max={95}
                  step={5}
                  value={vesselProfile.maxSicPct}
                  onChange={(e) =>
                    setVesselProfile((prev) => ({
                      ...prev,
                      maxSicPct: Math.max(
                        25,
                        Math.min(95, Number(e.target.value) || 70)
                      ),
                    }))
                  }
                />
              </label>

              <label className="dss-field-compact">
                <span>Max Ice Thick (m)</span>
                <input
                  type="number"
                  min={0.4}
                  max={3.5}
                  step={0.1}
                  value={vesselProfile.maxIceThicknessM}
                  onChange={(e) =>
                    setVesselProfile((prev) => ({
                      ...prev,
                      maxIceThicknessM: Math.max(
                        0.4,
                        Number(e.target.value) || 1.2
                      ),
                    }))
                  }
                />
              </label>

              <label className="dss-field-compact">
                <span>Fuel Burn (t/day)</span>
                <input
                  type="number"
                  min={5}
                  max={80}
                  step={0.5}
                  value={vesselProfile.baseFuelTonsPerDay}
                  onChange={(e) =>
                    setVesselProfile((prev) => ({
                      ...prev,
                      baseFuelTonsPerDay: Math.max(
                        5,
                        Number(e.target.value) || 18.5
                      ),
                    }))
                  }
                />
              </label>

              <label className="dss-field-compact">
                <span>Fuel Capacity (t)</span>
                <input
                  type="number"
                  min={100}
                  max={6000}
                  step={50}
                  value={vesselProfile.fuelCapacityTons}
                  onChange={(e) => {
                    const cap = Math.max(100, Number(e.target.value) || 1250);
                    setVesselProfile((prev) => ({
                      ...prev,
                      fuelCapacityTons: cap,
                      initialFuelTons: Math.min(prev.initialFuelTons, cap),
                    }));
                  }}
                />
              </label>

              <label className="dss-field-compact">
                <span>Start Fuel (t)</span>
                <input
                  type="number"
                  min={50}
                  max={vesselProfile.fuelCapacityTons}
                  step={25}
                  value={vesselProfile.initialFuelTons}
                  onChange={(e) =>
                    setVesselProfile((prev) => ({
                      ...prev,
                      initialFuelTons: Math.min(
                        prev.fuelCapacityTons,
                        Math.max(50, Number(e.target.value) || 1100)
                      ),
                    }))
                  }
                />
              </label>
            </div>

            {/* Ice Capability & Hull Damage Tolerance Assessment */}
            <div
              className={`dss-vessel-capability-box status-${vesselFuelSummary.capabilityStatus.toLowerCase()}`}
            >
              <div className="dss-vc-top">
                <span>ICE CAPABILITY &amp; DAMAGE TOLERANCE</span>
                <strong>{vesselFuelSummary.capabilityStatus}</strong>
              </div>
              <p className="dss-vc-detail">{vesselFuelSummary.capabilityDetail}</p>
              <div className="dss-vc-meta mono">
                <span>Class: {vesselProfile.iceClass}</span>
                <span>·</span>
                <span>
                  Limit: ≤{vesselProfile.maxSicPct}% SIC /{" "}
                  {vesselProfile.maxIceThicknessM.toFixed(2)} m
                </span>
              </div>
            </div>

            {/* Fuel Capacity, Consumption & Remaining Range Telemetry */}
            <div className="dss-fuel-telemetry-box">
              <div className="dss-fuel-bar-head">
                <span>Voyage Fuel Reserve (After Route)</span>
                <strong className="mono">
                  {vesselFuelSummary.remainingFuelTons} /{" "}
                  {vesselFuelSummary.fuelCapacityTons} t (
                  {vesselFuelSummary.remainingFuelPct}%)
                </strong>
              </div>
              <div className="dss-fuel-progress-track">
                <div
                  className="dss-fuel-progress-fill"
                  style={{
                    width: `${Math.max(
                      4,
                      Math.min(100, vesselFuelSummary.remainingFuelPct)
                    )}%`,
                  }}
                />
              </div>

              <div className="dss-fuel-metrics-grid">
                <div>
                  <span>Fuel Capacity</span>
                  <strong className="mono">
                    {vesselFuelSummary.fuelCapacityTons} t
                  </strong>
                </div>
                <div>
                  <span>Current / Rem. Fuel</span>
                  <strong className="mono cyan-text">
                    {vesselFuelSummary.remainingFuelTons} t
                  </strong>
                </div>
                <div>
                  <span>Est. Consumption</span>
                  <strong className="mono">
                    {vesselFuelSummary.estimatedBurnTons} t
                    {vesselFuelSummary.fuelSavedTons > 0
                      ? ` (-${vesselFuelSummary.fuelSavedTons}t)`
                      : ""}
                  </strong>
                </div>
                <div>
                  <span>Est. Rem. Range</span>
                  <strong className="mono">
                    {vesselFuelSummary.estimatedRangeKm.toLocaleString()} km (
                    {vesselFuelSummary.estimatedRangeNm.toLocaleString()} NM)
                  </strong>
                </div>
              </div>
            </div>
          </section>
        </aside>
      </main>

      {/* Bottom Time-Series & Lead-Day Skill Tray */}
      <footer className="dss-Timeline">
        <div className="dss-timeline-controls">
          <button
            type="button"
            className="dss-play-btn"
            onClick={() => setIsPlaying(!isPlaying)}
          >
            {isPlaying ? "Pause" : "Play Sequence"}
          </button>
          <div className="dss-step-pills" role="group" aria-label="Timeline Day Selector">
            {[-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7].map((st) => (
              <button
                type="button"
                key={st}
                className={`dss-step-pill ${
                  timelineStep === st ? "active" : ""
                } ${st <= 0 ? "hist" : "fut"}`}
                onClick={() => {
                  setIsPlaying(false);
                  setIsShipSailing(false);
                  setShipStepIdx(null);
                  setTimelineStep(st);
                }}
              >
                {st === 0 ? "D0" : st < 0 ? `D${st}` : `+${st}d`}
              </button>
            ))}
          </div>
        </div>

        {forecast?.per_lead_mae && (
          <div className="dss-skill-mini">
            <span className="dss-skill-caption">
              Lead +1..7d MAE (Cyan: U-Net · Slate: B1)
            </span>
            <div className="dss-skill-bars">
              {forecast.per_lead_mae.ml.map((mVal, i) => {
                const b1Val = forecast.per_lead_mae.b1[i];
                return (
                  <div
                    key={i}
                    className={`dss-skill-col ${
                      timelineStep === i + 1 ? "current" : ""
                    }`}
                    title={`Lead +${i + 1}d: U-Net MAE ${(mVal * 100).toFixed(
                      2
                    )}% vs B1 ${(b1Val * 100).toFixed(2)}%`}
                  >
                    <div className="bar-pair">
                      <div
                        className="bar-ml"
                        style={{ height: `${Math.min(100, mVal * 1200)}%` }}
                      />
                      <div
                        className="bar-b1"
                        style={{ height: `${Math.min(100, b1Val * 1200)}%` }}
                      />
                    </div>
                    <small>+{i + 1}d</small>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </footer>

      {/* Modal / Drawer Overlay */}
      {drawer && (
        <div className="dss-drawer-backdrop" onClick={() => setDrawer(null)}>
          <div
            className="dss-drawer-modal dss-drawer-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dss-drawer-top">
              <h2>
                {drawer === "guide" &&
                  "System Operational Guide & Interactive Walkthrough"}
                {drawer === "ml" &&
                  "Small ML Model Studio (2-Level Polar U-Net) & Free Satellite Datasets"}
                {drawer === "validation" &&
                  "Model Validation & Baseline Comparison (Unseen Windows)"}
                {drawer === "hindcast" &&
                  "Counterfactual Hindcast Route Evaluation"}
                {drawer === "week2" &&
                  "Week 2: Sentinel-1 SAR Iceberg Detection, PolarUNet v2.0 & Theta* Routing"}
                {drawer === "week3" &&
                  "Week 3: Time-Dependent Routing Engine, ONNX Tile-Gate & PolarUNet v2.1"}
                {drawer === "mvp" &&
                  "ARGOS v1.0-mvp: Sandbox, Custom SAR Upload, Direct vs ARGOS & Operational Status"}
                {drawer === "week67" &&
                  "Weeks 6–7: Iceberg Tracking, Momentum Drift v2 (RK4), POLARIS Risk & v2.2 Ensembles"}
                {drawer === "week8" &&
                  (UI_TRANSLATIONS[uiLang]?.routingV2Title || UI_TRANSLATIONS.en.routingV2Title)}
                {drawer === "week9" &&
                  (UI_TRANSLATIONS[uiLang]?.productTitle || UI_TRANSLATIONS.en.productTitle)}
                {drawer === "week10_monitor" &&
                  "Iceberg Monitor, Multi-Scene Tracks & Vector-Tile LOD (v2.0)"}
                {drawer === "week10_studio" &&
                  "Model Studio — Read-Only Forecast Skill, Calibration & Detector Telemetry"}
                {drawer === "week10_provenance" &&
                  "Data Provenance, Feed Freshness & Live Chaos Failure Injection"}
                {drawer === "week11_hindcast" &&
                  "100-Departure Historical Hindcast Study (2021–2025 Held-Out Test Years)"}
                {drawer === "week11_hardening" &&
                  "Hardening Audit: k6 Load Profile, Security, NCPOR Science Review & CI Gates"}
                {drawer === "week12_release" &&
                  "ARGOS v2.0.0 Release Hub — Final Report, Methodology, Live Demo & Phase 2"}
                {drawer === "about" && "Data Provenance, Feed Freshness & Operational Disclaimer"}
              </h2>
              <button type="button" onClick={() => setDrawer(null)}>
                Close [Esc]
              </button>
            </div>

            {/* Interactive System Guide & Help Modal */}
            {drawer === "guide" && (
              <div className="dss-drawer-body">
                <div className="dss-subtabs">
                  <button
                    type="button"
                    className={guideTab === "overview" ? "active" : ""}
                    onClick={() => setGuideTab("overview")}
                  >
                    01. Mission &amp; Interactive Tour
                  </button>
                  <button
                    type="button"
                    className={guideTab === "layers" ? "active" : ""}
                    onClick={() => setGuideTab("layers")}
                  >
                    02. Polar Map &amp; Raster Layers
                  </button>
                  <button
                    type="button"
                    className={guideTab === "model" ? "active" : ""}
                    onClick={() => setGuideTab("model")}
                  >
                    03. How the Small U-Net Works
                  </button>
                  <button
                    type="button"
                    className={guideTab === "routing" ? "active" : ""}
                    onClick={() => setGuideTab("routing")}
                  >
                    04. Live A* &amp; Counterfactual Scoring
                  </button>
                </div>

                {guideTab === "overview" && (
                  <div className="dss-guide-grid">
                    <div className="dss-guide-col">
                      <h3>What is ARGOS?</h3>
                      <p className="dss-drawer-lead">
                        <strong>ARGOS (Antarctic Route Guidance &amp; Operational Sea-Ice DSS)</strong> is an Antarctic sea-ice
                        forecasting and vessel route-planning decision support
                        prototype designed for resupply missions to Indian
                        Antarctic research stations (<strong>Bharati</strong> in
                        Prydz Bay at 69.41°S, 76.19°E and{" "}
                        <strong>Maitri</strong> at 70.77°S, 11.73°E).
                      </p>
                      <p className="dss-drawer-lead">
                        Instead of routing ships across static historical
                        climatology, the system ingests{" "}
                        <strong>7 days of passive-microwave satellite Sea Ice Concentration (SIC)</strong>{" "}
                        on a native 25 km South Polar Stereographic grid (
                        <code>EPSG:3412</code>), runs a{" "}
                        <strong>2-Level Residual Spatial-Temporal U-Net</strong>{" "}
                        to predict the next 7 days of pack-ice evolution, and
                        computes an optimal time-dependent <strong>A* corridor</strong>{" "}
                        that avoids emerging heavy-ice ridges.
                      </p>

                      <div className="dss-guide-callout">
                        <h4>Three-Column Console Layout</h4>
                        <ul>
                          <li>
                            <strong>Left Column (Controls &amp; ML Engine):</strong>{" "}
                            Switch between satellite observations, U-Net
                            predictions, neural residuals, and error layers, or
                            trigger live on-server SGD training epochs.
                          </li>
                          <li>
                            <strong>Center Viewport (EPSG:3412 Polar Stage):</strong>{" "}
                            Interactive polar-stereographic map with live cursor
                            coordinate/SIC probe, station markers, iceberg drift
                            cones, and planned trajectories.
                          </li>
                          <li>
                            <strong>Right Column (A* Planner &amp; Scoring):</strong>{" "}
                            Adjust ice-risk penalty (<code>λ</code>), step the
                            vessel forward day-by-day, and compare the U-Net
                            route against static climatology on real observed
                            sea ice.
                          </li>
                        </ul>
                      </div>
                    </div>

                    <div className="dss-guide-col">
                      <h3>Interactive 5-Step Demo Walkthrough</h3>
                      <p className="dss-drawer-lead">
                        Click any action below to jump directly to that feature
                        in the workspace:
                      </p>
                      <div className="dss-walkthrough-list">
                        <div className="dss-walk-item">
                          <div>
                            <strong>1. Compare Observed vs. U-Net Forecast</strong>
                            <span>
                              Enable the split-screen curtain on Lead +5d to
                              compare satellite ground truth against the U-Net
                              prediction.
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dss-btn-secondary"
                            onClick={() => {
                              setTimelineStep(5);
                              setSwipeEnabled(true);
                              setSwipeSplit(50);
                              setDrawer(null);
                            }}
                          >
                            Activate Swipe
                          </button>
                        </div>

                        <div className="dss-walk-item">
                          <div>
                            <strong>2. Inspect Raw Neural Residual |ΔSIC|</strong>
                            <span>
                              Visualize the exact 7-day sea-ice change predicted
                              by the U-Net readout head along the marginal ice
                              zone.
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dss-btn-secondary"
                            onClick={() => {
                              setSwipeEnabled(false);
                              setTimelineStep(4);
                              setActiveLayer("residual");
                              setDrawer(null);
                            }}
                          >
                            View Residual
                          </button>
                        </div>

                        <div className="dss-walk-item">
                          <div>
                            <strong>3. Train the Small U-Net Live (+5 Epochs)</strong>
                            <span>
                              Open the ML Studio to run on-server gradient
                              descent and inspect internal 3×3 convolutional
                              feature maps.
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dss-btn-secondary"
                            onClick={() => {
                              setMlTab("architecture");
                              setDrawer("ml");
                            }}
                          >
                            Open ML Studio
                          </button>
                        </div>

                        <div className="dss-walk-item">
                          <div>
                            <strong>4. Test High Ice-Risk Aversion (λ = 1.10)</strong>
                            <span>
                              Increase the safety weight λ so the A* router
                              detours around Prydz Bay pack-ice ridges.
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dss-btn-secondary"
                            onClick={() => {
                              setSwipeEnabled(false);
                              setActiveLayer("ml");
                              setWRisk(1.1);
                              setDrawer(null);
                            }}
                          >
                            Set λ = 1.10
                          </button>
                        </div>

                        <div className="dss-walk-item">
                          <div>
                            <strong>5. Browse Free Satellite Datasets</strong>
                            <span>
                              View the 6 free satellite &amp; reanalysis
                              archives (NSIDC, AMSR2, ERA5, CMEMS, USNIC) used
                              for polar ML.
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dss-btn-secondary"
                            onClick={() => {
                              setMlTab("datasets");
                              setDrawer("ml");
                            }}
                          >
                            View Datasets
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {guideTab === "layers" && (
                  <div className="dss-drawer-section">
                    <p className="dss-drawer-lead">
                      Every map layer is projected onto the native{" "}
                      <strong>NSIDC 25 km South Polar Stereographic grid (EPSG:3412)</strong>{" "}
                      cropped to the Indian Ocean / East Antarctic sector (
                      <code>160 × 184</code> cells covering 10°W–100°E,
                      55°S–78°S).
                    </p>
                    <table className="dss-table">
                      <thead>
                        <tr>
                          <th>Layer Name</th>
                          <th>Category</th>
                          <th>What It Shows &amp; How to Interpret</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="highlight">U-Net 7-Day Forecast</td>
                          <td>Model Output</td>
                          <td>
                            Predicted Sea Ice Concentration (0–100%) for lead
                            days +1d to +7d produced by the 2-level residual
                            U-Net from causal inputs (D-6..D0).
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Observed Sea Ice (NSIDC)</td>
                          <td>Satellite Truth</td>
                          <td>
                            Daily passive-microwave sea-ice concentration (NOAA/NSIDC
                            G02202 V6). Used as input for D-6..D0 and as ground
                            truth for scoring +1d..+7d.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">U-Net Residual |ΔSIC|</td>
                          <td>Neural Activation</td>
                          <td>
                            Magnitude of the raw neural change{" "}
                            <code>|Ŷ_k − SIC(D0)|</code> before clipping.
                            Highlights where the U-Net predicts active melt,
                            polynya opening, or wind-driven pack advance.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">U-Net Encoder Ice-Edge</td>
                          <td>Feature Map</td>
                          <td>
                            Channel 6 of Encoder Level 1:{" "}
                            <code>4 · SIC · (1 − SIC)</code>, which peaks along
                            the dynamic 50% marginal ice zone where routing
                            decisions are most sensitive.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Seasonal Tendency (B1)</td>
                          <td>Baseline</td>
                          <td>
                            Climatological baseline that adds the historical
                            average daily melt/freeze tendency to the last
                            observed day: <code>SIC(D0) + (Clim_k − Clim_0)</code>.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Persistence (B0)</td>
                          <td>Baseline</td>
                          <td>
                            Zero-change baseline assuming sea ice remains frozen
                            in its D0 state for the next 7 days:{" "}
                            <code>Ŷ_k = SIC(D0)</code>.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Absolute Error |ML − Obs|</td>
                          <td>Verification</td>
                          <td>
                            Cell-by-cell absolute discrepancy between the U-Net
                            forecast and actual satellite observation at the
                            selected lead day.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Validation Uncertainty σ</td>
                          <td>Risk Weighting</td>
                          <td>
                            Historical per-cell, per-lead Mean Absolute Error on
                            the validation split. Fed directly into the A* cost
                            function to penalize uncertain ice-edge zones.
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}

                {guideTab === "model" && (
                  <div className="dss-drawer-section">
                    <h3>Compact 2-Level Spatial-Temporal U-Net Architecture</h3>
                    <p className="dss-drawer-lead">
                      Because daily Antarctic sea-ice changes slowly in the
                      interior pack but rapidly along coastal polynyas and the
                      15% ice edge, training a network to predict raw SIC wastes
                      capacity. Instead, <strong>PolarUNet</strong> is
                      formulated as a <strong>residual forecaster</strong>:
                    </p>
                    <div className="dss-guide-callout">
                      <code>
                        Ŷ(d0 + k) = clip( SIC(d0) + U-Net(X_d0)_k , 0.0, 1.0 ) ×
                        OceanMask
                      </code>
                    </div>
                    <table className="dss-table">
                      <thead>
                        <tr>
                          <th>Component</th>
                          <th>Specification</th>
                          <th>Purpose</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="highlight">Input Tensor (10ch)</td>
                          <td>
                            <code>[10, 160, 184]</code>
                          </td>
                          <td>
                            7 daily SIC maps (D-6..D0) + 1 static ocean mask + 2
                            cyclical season channels (<code>sin/cos DOY</code>).
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Encoder Level 1</td>
                          <td>
                            <code>3×3 Conv + GELU → [8, 160, 184]</code>
                          </td>
                          <td>
                            Extracts 1d/3d/6d temporal tendencies, Sobel{" "}
                            <code>∇x/∇y</code> drift gradients, and Laplacian{" "}
                            <code>∇²</code> edge diffusion at 25 km resolution.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Bottleneck Level 2</td>
                          <td>
                            <code>2×2 AvgPool → 3×3 Conv → [6, 80, 92]</code>
                          </td>
                          <td>
                            Captures 50 km–150 km synoptic wind-driven wave and
                            coastal lead patterns across Prydz Bay and Enderby
                            Land.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Decoder + Skip</td>
                          <td>
                            <code>2×2 Bilinear Upsample + Skip Concat</code>
                          </td>
                          <td>
                            Combines sharp 25 km coastal boundaries from the
                            input/encoder with broad synoptic tendencies from
                            the bottleneck.
                          </td>
                        </tr>
                        <tr>
                          <td className="highlight">Ice-Edge Loss</td>
                          <td>
                            <code>
                              L = Ocean · (1 + 2·1_[|y−0.15|&lt;0.15]) · |ŷ − y|
                            </code>
                          </td>
                          <td>
                            Upweights errors near the 15% ice-edge contour by
                            3× so the model prioritizes navigable boundary
                            accuracy (minimizing IIEE km²).
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}

                {guideTab === "routing" && (
                  <div className="dss-drawer-section">
                    <h3>Time-Dependent A* &amp; Counterfactual Scoring</h3>
                    <p className="dss-drawer-lead">
                      As the vessel moves across the 8-connected 25 km grid, the
                      ice field evolves with elapsed voyage time{" "}
                      <code>t (hours)</code>. At step day{" "}
                      <code>k = floor(t / 24)</code>, vessel speed{" "}
                      <code>v(SIC)</code> drops linearly from{" "}
                      <strong>22 km/h</strong> in open water ({"<15% SIC"}) down
                      to <strong>4.4 km/h</strong> at the PC6 operational limit
                      (<strong>70% SIC</strong>), and cells above 70% SIC are
                      impassable.
                    </p>
                    <div className="dss-guide-callout">
                      <h4>Why Counterfactual Scoring Matters</h4>
                      <p>
                        A route planner can look artificially good if evaluated
                        on its own forecast. To guarantee a fair scientific
                        benchmark:
                      </p>
                      <ol>
                        <li>
                          <strong>Route A (Forecast-Aware Cyan Line)</strong> is
                          planned using only the 7-day U-Net forecast and
                          validation uncertainty map available on departure day{" "}
                          <code>D0</code>.
                        </li>
                        <li>
                          <strong>Route B (Static Climatology Dashed Line)</strong>{" "}
                          is planned using historical seasonal climatology.
                        </li>
                        <li>
                          <strong>Post-Hoc Scoring:</strong> Both fixed paths
                          are then sailed through the{" "}
                          <strong>true observed NSIDC satellite sea-ice fields</strong>{" "}
                          of days D+1..D+14 to measure actual transit hours,
                          heavy-ice exposure (hours spent in ≥40% SIC), and fuel
                          resistance proxy.
                        </li>
                      </ol>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Small ML Model & Datasets Studio */}
            {drawer === "ml" && (
              <div className="dss-drawer-body">
                <div className="dss-subtabs">
                  <button
                    type="button"
                    className={mlTab === "architecture" ? "active" : ""}
                    onClick={() => setMlTab("architecture")}
                  >
                    01. Live U-Net &amp; ML Iceberg Caution Engine
                  </button>
                  <button
                    type="button"
                    className={mlTab === "features" ? "active" : ""}
                    onClick={() => setMlTab("features")}
                  >
                    02. Internal Feature Maps &amp; Residual Inspector ({date})
                  </button>
                  <button
                    type="button"
                    className={mlTab === "datasets" ? "active" : ""}
                    onClick={() => setMlTab("datasets")}
                  >
                    03. Free Satellite Datasets Catalog ({datasetsList.length})
                  </button>
                </div>

                {mlTab === "architecture" && modelSummary && (
                  <div className="dss-ml-grid">
                    <div className="dss-ml-col">
                      <h3>{modelSummary.architecture}</h3>
                      <p className="dss-drawer-lead">
                        Predicts 7-day Sea Ice Concentration residuals{" "}
                        <code>ΔSIC(d+1..d+7)</code> from 7 daily NSIDC
                        passive-microwave satellite maps + static ocean mask +
                        seasonal encoding:
                        <br />
                        <code>
                          Ŷ_k = clip(SIC(d0) + U-Net(X)_k, 0, 1) × ocean_mask
                        </code>
                      </p>

                      <table className="dss-table">
                        <thead>
                          <tr>
                            <th>Stage</th>
                            <th>Operation</th>
                            <th>Tensor Shape</th>
                          </tr>
                        </thead>
                        <tbody>
                          {modelSummary.layers?.map((ly, i) => (
                            <tr key={i}>
                              <td className="highlight">{ly.name}</td>
                              <td>{ly.op}</td>
                              <td>
                                <code>{ly.shape}</code>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div className="dss-train-controls-box">
                        <h4>Interactive On-Server SGD Optimization</h4>
                        <div className="dss-train-sliders">
                          <label>
                            <span>Learning Rate: {trainLr.toFixed(2)}</span>
                            <input
                              type="range"
                              min={0.01}
                              max={0.2}
                              step={0.01}
                              value={trainLr}
                              onChange={(e) =>
                                setTrainLr(Number(e.target.value))
                              }
                            />
                          </label>
                          <label>
                            <span>
                              15% Ice-Edge Loss Weight:{" "}
                              {trainEdgeWeight.toFixed(1)}×
                            </span>
                            <input
                              type="range"
                              min={0.0}
                              max={5.0}
                              step={0.5}
                              value={trainEdgeWeight}
                              onChange={(e) =>
                                setTrainEdgeWeight(Number(e.target.value))
                              }
                            />
                          </label>
                        </div>
                        <div className="dss-action-row">
                          <button
                            type="button"
                            className="dss-btn-primary"
                            onClick={() => handleTrainModel(5, false)}
                            disabled={isTraining}
                          >
                            {isTraining
                              ? "Running SGD..."
                              : "Run +5 Training Epochs"}
                          </button>
                          <button
                            type="button"
                            className="dss-btn-secondary"
                            onClick={() => handleTrainModel(1, true)}
                            disabled={isTraining}
                          >
                            Reset Weights &amp; Train 1 Epoch
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="dss-ml-col">
                      <h3>
                        Training Telemetry ({modelSummary.totalEpochs} Epochs
                        Completed)
                      </h3>
                      <p className="dss-drawer-lead">
                        Loss function:{" "}
                        <code>
                          L = ocean_mask · (1 + λ_edge · 1_[|y - 0.15| &lt;
                          0.15]) · |ŷ - y|
                        </code>
                      </p>
                      <div className="dss-log-scroll">
                        <table className="dss-table">
                          <thead>
                            <tr>
                              <th>Epoch</th>
                              <th>Train MAE</th>
                              <th>Val MAE (U-Net)</th>
                              <th>Val MAE (B1)</th>
                              <th>Val MAE (B0)</th>
                              <th>Ice-Edge IIEE</th>
                              <th>Step Time</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(modelSummary.trainingHistory || [])
                              .slice()
                              .reverse()
                              .map((log) => (
                                <tr key={log.epoch}>
                                  <td>#{log.epoch}</td>
                                  <td>{(log.trainMae * 100).toFixed(2)}%</td>
                                  <td className="highlight">
                                    {(log.valMae * 100).toFixed(2)}%
                                  </td>
                                  <td>{(log.b1ValMae * 100).toFixed(2)}%</td>
                                  <td>{(log.b0ValMae * 100).toFixed(2)}%</td>
                                  <td>
                                    {log.edgeIieeKm2.toLocaleString()} km²
                                  </td>
                                  <td>{log.durationMs} ms</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>

                      {mlStatus?.icebergCautionModel && (
                        <div className="dss-train-controls-box" style={{ marginTop: "14px" }}>
                          <h4>
                            {mlStatus.icebergCautionModel.name} (SIH 26059)
                          </h4>
                          <p className="dss-drawer-lead" style={{ marginBottom: "8px" }}>
                            {mlStatus.icebergCautionModel.architecture} trained on{" "}
                            <strong>
                              {mlStatus.icebergCautionModel.trainingSamples.toLocaleString()}
                            </strong>{" "}
                            spatio-temporal Antarctic ocean-iceberg-route cells.
                          </p>
                          <div className="dss-fuel-metrics-grid">
                            <div>
                              <span>Validation Accuracy</span>
                              <strong className="mono cyan-text">
                                {(
                                  mlStatus.icebergCautionModel.valAccuracy * 100
                                ).toFixed(1)}
                                %
                              </strong>
                            </div>
                            <div>
                              <span>Brier Calibration</span>
                              <strong className="mono">
                                {mlStatus.icebergCautionModel.valBrierScore.toFixed(
                                  4
                                )}
                              </strong>
                            </div>
                            <div>
                              <span>Training Epochs</span>
                              <strong className="mono">
                                {mlStatus.icebergCautionModel.totalEpochs}
                              </strong>
                            </div>
                            <div>
                              <span>Cross-Entropy Loss</span>
                              <strong className="mono">
                                {mlStatus.icebergCautionModel.trainLoss.toFixed(
                                  4
                                )}
                              </strong>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {mlTab === "features" && (
                  <div className="dss-fmap-section">
                    <p className="dss-drawer-lead">
                      Live intermediate feature maps extracted from the{" "}
                      <strong>PolarUNet</strong> forward pass for departure{" "}
                      <strong>{date}</strong> (forward latency:{" "}
                      <strong>{mlInspect?.inference_ms ?? 4.1} ms</strong>):
                    </p>
                    {mlInspect?.feature_maps && forecast?.rawLandPack ? (
                      <div className="dss-fmap-grid">
                        <FeatureMapCanvas
                          gridPack={mlInspect.feature_maps.enc_tend3}
                          landPack={forecast.rawLandPack}
                          mode="normalized"
                          title="Encoder Ch1: 3×3 Smoothed 3-Day Tendency"
                          subtitle="Captures synoptic polynya opening & pack drift"
                        />
                        <FeatureMapCanvas
                          gridPack={mlInspect.feature_maps.enc_edge_zone}
                          landPack={forecast.rawLandPack}
                          mode="normalized"
                          title="Encoder Ch6: Marginal Ice Zone Detector"
                          subtitle="4 · SIC(d0) · (1 − SIC(d0)) peaks at 50% pack boundary"
                        />
                        <FeatureMapCanvas
                          gridPack={mlInspect.feature_maps.enc_gelu_advect}
                          landPack={forecast.rawLandPack}
                          mode="normalized"
                          title="Encoder Ch7: GELU Advection + Gradient"
                          subtitle="Non-linear combination of Sobel ∇x, ∇y & tendency"
                        />
                        <FeatureMapCanvas
                          gridPack={mlInspect.feature_maps.residual_lead3}
                          landPack={forecast.rawLandPack}
                          mode="normalized"
                          title="Readout Head: Predicted |ΔSIC| at Lead +3d"
                          subtitle="Raw residual added to SIC(d0) before [0,1] clip"
                        />
                        <FeatureMapCanvas
                          gridPack={mlInspect.feature_maps.residual_lead7}
                          landPack={forecast.rawLandPack}
                          mode="normalized"
                          title="Readout Head: Predicted |ΔSIC| at Lead +7d"
                          subtitle="7-day cumulative melt & wind-drift correction"
                        />
                      </div>
                    ) : (
                      <p>Loading feature maps...</p>
                    )}
                  </div>
                )}

                {mlTab === "datasets" && (
                  <div className="dss-datasets-list">
                    <p className="dss-drawer-lead">
                      Below are the{" "}
                      <strong>
                        free, publicly accessible satellite and reanalysis
                        datasets
                      </strong>{" "}
                      best suited to train and operate this compact polar
                      sea-ice &amp; routing ML model:
                    </p>
                    <div className="dss-dataset-cards">
                      {datasetsList.map((ds) => (
                        <div key={ds.id} className="dss-ds-card">
                          <div className="dss-ds-top">
                            <span className="dss-ds-role">{ds.role}</span>
                            <span aria-hidden="true">·</span>
                            <span className="dss-ds-agency">{ds.agency}</span>
                          </div>
                          <h3>{ds.name}</h3>
                          <div className="dss-ds-meta">
                            <div>
                              <strong>Resolution &amp; Grid:</strong>{" "}
                              {ds.resolution}
                            </div>
                            <div>
                              <strong>Coverage:</strong> {ds.coverage}
                            </div>
                            <div>
                              <strong>Key Variables:</strong>{" "}
                              <code>{ds.variables.join(", ")}</code>
                            </div>
                            <div>
                              <strong>Free Access:</strong> {ds.access}
                            </div>
                          </div>
                          <p className="dss-ds-why">
                            <strong>Why Best Suitable:</strong> {ds.whyBest}
                          </p>
                          <div className="dss-ds-links">
                            <a
                              href={ds.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open Data Archive ↗
                            </a>
                            <a
                              href={ds.doi}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Reference / DOI ↗
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {drawer === "validation" && validation && (
              <div className="dss-drawer-body">
                <p className="dss-drawer-lead">{validation.gate?.note}</p>
                <table className="dss-table">
                  <thead>
                    <tr>
                      <th>Lead Day</th>
                      <th>U-Net MAE (Dec–Mar)</th>
                      <th>B1 Seasonal MAE</th>
                      <th>B0 Persistence MAE</th>
                      <th>U-Net IIEE (km²)</th>
                      <th>B1 IIEE (km²)</th>
                      <th>B0 IIEE (km²)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validation.validation?.per_lead?.map((r) => (
                      <tr key={r.lead}>
                        <td>+{r.lead}d</td>
                        <td className="highlight">
                          {(r.mae_ml_decmar * 100).toFixed(2)}%
                        </td>
                        <td>{(r.mae_b1_decmar * 100).toFixed(2)}%</td>
                        <td>{(r.mae_b0_decmar * 100).toFixed(2)}%</td>
                        <td className="highlight">
                          {r.iiee_ml_decmar.toLocaleString()}
                        </td>
                        <td>{r.iiee_b1_decmar.toLocaleString()}</td>
                        <td>{r.iiee_b0_decmar.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {drawer === "hindcast" && hindcast && (
              <div className="dss-drawer-body">
                <p className="dss-drawer-lead">{hindcast.note}</p>
                <table className="dss-table">
                  <thead>
                    <tr>
                      <th>Departure Date</th>
                      <th>Forecast Route Hours</th>
                      <th>Static Route Hours</th>
                      <th>Forecast Heavy Ice (h)</th>
                      <th>Static Heavy Ice (h)</th>
                      <th>Heavy-Ice Saved (h)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hindcast.rows?.map((r) => (
                      <tr key={r.date}>
                        <td>{r.date}</td>
                        <td>{r.forecast_aware?.hours} h</td>
                        <td>{r.static?.hours} h</td>
                        <td className="highlight">
                          {r.forecast_aware?.heavy_ice_hours} h
                        </td>
                        <td>{r.static?.heavy_ice_hours} h</td>
                        <td
                          className={
                            r.delta_heavy_hours >= 0 ? "pos" : "neg"
                          }
                        >
                          {r.delta_heavy_hours >= 0
                            ? `+${r.delta_heavy_hours}`
                            : r.delta_heavy_hours}{" "}
                          h
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {drawer === "week2" && (
              <Week2DetectionDrawer
                activeDetections={week2Detections}
                onDetectionsChange={(det) => setWeek2Detections(det)}
                onProjectTo2DMap={(det) => {
                  setWeek2Detections(det);
                  setShowWeek2Polygons(true);
                  setViewMode("2d");
                  setDrawer(null);
                  if (
                    det?.scene?.hemisphere === "Antarctic" &&
                    det?.scene?.center &&
                    mapRef.current
                  ) {
                    const targetPt = proj4(
                      "EPSG:4326",
                      "EPSG:3412",
                      det.scene.center
                    );
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({
                        center: targetPt,
                        zoom: 3.4,
                        duration: 450,
                      });
                    }, 120);
                  }
                }}
              />
            )}

            {drawer === "week3" && (
              <Week3RoutingDrawer
                activeDetections={week2Detections}
                activeWeek3Plan={week3Plan}
                onPlanChange={(nextPlan) => setWeek3Plan(nextPlan)}
                onProjectPlanTo2DMap={(projectedPlan) => {
                  setWeek3Plan(projectedPlan);
                  setShowWeek3Routes(true);
                  setViewMode("2d");
                  setDrawer(null);
                  const selectedAlt =
                    projectedPlan?.alternatives?.[
                      projectedPlan.selectedPreset || "balanced"
                    ];
                  if (selectedAlt?.waypoints?.length && mapRef.current) {
                    const midWp =
                      selectedAlt.waypoints[
                        Math.floor(selectedAlt.waypoints.length / 2)
                      ];
                    const targetPt = proj4("EPSG:4326", "EPSG:3412", [
                      midWp.lon,
                      midWp.lat,
                    ]);
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({
                        center: targetPt,
                        zoom: 2.8,
                        duration: 450,
                      });
                    }, 120);
                  }
                }}
              />
            )}

            {drawer === "mvp" && (
              <MvpReleaseDrawer
                onLoadDemoScene={(scene) => {
                  if (scene?.detectionResult) {
                    setWeek2Detections(scene.detectionResult);
                    setActiveSarBounds(scene.sarOverlayBounds || scene.bbox || null);
                    setShowWeek2Polygons(true);
                  }
                  if (scene?.hemisphere === "Antarctic") {
                    setViewMode("2d");
                    setDrawer(null);
                    if (scene?.center && mapRef.current) {
                      const targetPt = proj4("EPSG:4326", "EPSG:3412", scene.center);
                      setTimeout(() => {
                        mapRef.current?.updateSize();
                        mapRef.current?.getView().animate({
                          center: targetPt,
                          zoom: 3.3,
                          duration: 450,
                        });
                      }, 120);
                    }
                  } else {
                    setDrawer("week2");
                  }
                }}
                onProjectRoutePlan={(projectedPlan) => {
                  setWeek3Plan(projectedPlan);
                  setShowWeek3Routes(true);
                  setViewMode("2d");
                  setDrawer(null);
                  const selectedAlt =
                    projectedPlan?.alternatives?.[
                      projectedPlan.selectedPreset || "balanced"
                    ];
                  if (selectedAlt?.waypoints?.length && mapRef.current) {
                    const midWp =
                      selectedAlt.waypoints[
                        Math.floor(selectedAlt.waypoints.length / 2)
                      ];
                    const targetPt = proj4("EPSG:4326", "EPSG:3412", [
                      midWp.lon,
                      midWp.lat,
                    ]);
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({
                        center: targetPt,
                        zoom: 2.6,
                        duration: 450,
                      });
                    }, 120);
                  }
                }}
              />
            )}

            {drawer === "week67" && (
              <Week67Drawer
                onProjectTracksToMap={(tracks) => {
                  setWeek67Tracks(tracks || []);
                  setShowWeek2Polygons(true);
                  setViewMode("2d");
                  setDrawer(null);
                  const first = tracks?.[0];
                  if (first && mapRef.current) {
                    const targetPt = proj4("EPSG:4326", "EPSG:3412", [first.latestLon, first.latestLat]);
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({ center: targetPt, zoom: 3.1, duration: 450 });
                    }, 120);
                  }
                }}
                onProjectDriftConesToMap={(driftRes) => {
                  setWeek67DriftCones(driftRes || null);
                  setShowWeek2Polygons(true);
                  setViewMode("2d");
                  setDrawer(null);
                  const start = driftRes?.meanTrack?.[0];
                  if (start && mapRef.current) {
                    const targetPt = proj4("EPSG:4326", "EPSG:3412", [start.lon, start.lat]);
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({ center: targetPt, zoom: 3.4, duration: 450 });
                    }, 120);
                  }
                }}
              />
            )}

            {drawer === "week8" && (
              <Week8RoutingDrawer
                lang={uiLang}
                jwtToken={jwtToken}
                onProjectV2RouteToMap={(planRes) => {
                  setWeek8V2Plan(planRes || null);
                  setShowWeek2Polygons(true);
                  setViewMode("2d");
                  setDrawer(null);
                  const wps = planRes?.selectedRoute?.waypoints;
                  const mid = wps?.[Math.floor((wps?.length || 0) / 2)];
                  if (mid && mapRef.current) {
                    const targetPt = proj4("EPSG:4326", "EPSG:3412", [mid.lon, mid.lat]);
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({ center: targetPt, zoom: 2.8, duration: 450 });
                    }, 120);
                  }
                }}
              />
            )}

            {drawer === "week9" && (
              <Week9ProductDrawer
                lang={uiLang}
                onToggleLang={setUiLang}
                jwtToken={jwtToken}
                currentUser={currentUser}
                onAuthChange={(tok, usr) => {
                  setJwtToken(tok || "");
                  setCurrentUser(usr || null);
                }}
              />
            )}

            {(drawer === "week10_monitor" ||
              drawer === "week10_studio" ||
              drawer === "week10_provenance") && (
              <Week10DashboardDrawer
                key={drawer}
                initialTab={
                  drawer === "week10_studio"
                    ? "studio"
                    : drawer === "week10_provenance"
                    ? "provenance"
                    : "monitor"
                }
                onProjectMonitorTracksToMap={(bergs) => {
                  const mapped = (bergs || []).map((b) => ({
                    trackId: b.trackId,
                    sizeClass: b.sizeClass,
                    status: b.status,
                    observations: (b.history || []).map((h) => ({
                      lat: h.lat,
                      lon: h.lon,
                      timestamp: h.date,
                      lengthM: b.lengthM,
                    })),
                  }));
                  setWeek67Tracks(mapped);
                  setShowWeek2Polygons(true);
                  setDrawer(null);
                  const first = bergs?.[0];
                  if (first && viewMode === "2d" && mapRef.current) {
                    const pt = proj4("EPSG:4326", "EPSG:3412", [first.lon, first.lat]);
                    setTimeout(() => {
                      mapRef.current?.updateSize();
                      mapRef.current?.getView().animate({ center: pt, zoom: 3.3, duration: 450 });
                    }, 120);
                  }
                }}
                onOpenRoutingV2={() => setDrawer("week8")}
              />
            )}

            {(drawer === "week11_hindcast" || drawer === "week11_hardening") && (
              <Week11ValidationDrawer
                key={drawer}
                initialTab={drawer === "week11_hardening" ? "hardening" : "hindcast"}
              />
            )}

            {drawer === "week12_release" && (
              <Week12ReleaseDrawer
                onNavigateDrawer={(target) => {
                  setOpenNavMenu(null);
                  setDrawer(target);
                }}
              />
            )}

            {drawer === "about" && scenario && (
              <div className="dss-drawer-body">
                <p className="dss-drawer-lead">
                  <strong>Primary Satellite Record:</strong> {scenario.dataset}{" "}
                  (
                  <a href={scenario.doi} target="_blank" rel="noreferrer">
                    {scenario.doi}
                  </a>
                  )
                </p>

                {liveApiStatus?.feeds && (
                  <div className="w2-card" style={{ marginBottom: 14 }}>
                    <div className="w2-card-head">
                      <strong>
                        Live Feed Freshness &amp; Provenance Status (GET /api/v1/status ·{" "}
                        {liveApiStatus.version})
                      </strong>
                      <span
                        className="mono"
                        style={{
                          color: liveApiStatus.stalenessFallbackActive
                            ? "#f59e0b"
                            : "#34d399",
                        }}
                      >
                        {liveApiStatus.stalenessFallbackActive
                          ? "STALE FALLBACK (×1.35 σ)"
                          : "ALL FEEDS FRESH"}
                      </span>
                    </div>
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Data Feed</th>
                          <th>Age</th>
                          <th>SLA</th>
                          <th>Status</th>
                          <th>Operational Rule</th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveApiStatus.feeds.map((f) => (
                          <tr key={f.id}>
                            <td className="highlight">{f.name}</td>
                            <td className="mono">{f.ageHours} h</td>
                            <td className="mono">{f.maxAllowedAgeHours} h</td>
                            <td
                              className="mono"
                              style={{
                                color: f.status === "FRESH" ? "#34d399" : "#f59e0b",
                              }}
                            >
                              {f.status}
                            </td>
                            <td>{f.fallbackAction}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <table className="dss-table">
                  <thead>
                    <tr>
                      <th>Subsystem</th>
                      <th>Category</th>
                      <th>Implementation &amp; Provenance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenario.provenance?.map((p, idx) => (
                      <tr key={idx}>
                        <td className="highlight">{p.layer}</td>
                        <td className="mono">{p.badge}</td>
                        <td>{p.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="dss-disclaimer-box">{scenario.disclaimer}</p>
              </div>
            )}
          </div>
        </div>
      )}
      <PolarVideoStudioDrawer
        open={videoStudioOpen}
        onClose={() => setVideoStudioOpen(false)}
      />
    </div>
    </>
  );
}
