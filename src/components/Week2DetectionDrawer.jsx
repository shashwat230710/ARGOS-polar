import React, { useEffect, useRef, useState } from "react";
import {
  computeRadarSweepState,
  computeTargetPingIntensity,
} from "../lib/sarRadarSweep";

const LABEL_STORAGE_KEY = "argos_week2_manual_labels_v1";

function loadSavedLabels() {
  try {
    const raw = window.localStorage.getItem(LABEL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export default function Week2DetectionDrawer({
  activeDetections,
  onDetectionsChange,
  onProjectTo2DMap,
}) {
  const [tab, setTab] = useState("detect"); // detect | eval | unet | routing

  // --- Tab 1: Detection State ---
  const [scenes, setScenes] = useState([]);
  const [hemisphereFilter, setHemisphereFilter] = useState("ALL");
  const [regimeFilter, setRegimeFilter] = useState("ALL");
  const [selectedSceneId, setSelectedSceneId] = useState(
    activeDetections?.scene?.id || "ANT-01"
  );
  const [detectorMode, setDetectorMode] = useState(
    activeDetections?.params?.detectorMode || "cfar"
  );
  const [channel, setChannel] = useState(
    activeDetections?.params?.channel || "dual"
  );
  const [guardRadius, setGuardRadius] = useState(
    activeDetections?.params?.guardRadius ?? 2
  );
  const [bgRadius, setBgRadius] = useState(
    activeDetections?.params?.bgRadius ?? 6
  );
  const [kSigma, setKSigma] = useState(
    activeDetections?.params?.kSigma ?? 3.6
  );
  const [horizonHours, setHorizonHours] = useState(
    activeDetections?.params?.horizonHours ?? 72
  );
  const [windSpeedMs, setWindSpeedMs] = useState(
    activeDetections?.params?.windSpeedMs ?? 11.5
  );
  const [detectResult, setDetectResult] = useState(activeDetections || null);
  const [selectedFeatureId, setSelectedFeatureId] = useState(
    activeDetections?.features?.[0]?.id || null
  );
  const [runningDetect, setRunningDetect] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [manualLabels, setManualLabels] = useState(loadSavedLabels);
  const [liveRadarSweep, setLiveRadarSweep] = useState(true);
  const sarCanvasRef = useRef(null);
  const baseLayerCanvasRef = useRef(null);
  const targetMetaRef = useRef([]);

  // --- Tab 2: Evaluation State ---
  const [evalReport, setEvalReport] = useState(null);

  // --- Tab 3: PolarUNet v2.0 State ---
  const [unetReport, setUnetReport] = useState(null);

  // --- Tab 4: Routing v2 State ---
  const [routingData, setRoutingData] = useState(null);
  const [brush, setBrush] = useState("berg_buffer");
  const [showPaths, setShowPaths] = useState({
    dijkstra: true,
    aStar: true,
    thetaStar: true,
    smoothed: true,
  });
  const [routingBusy, setRoutingBusy] = useState(false);

  // Load 50-scene index & initial run
  useEffect(() => {
    let alive = true;
    fetch("/api/v1/detect/scenes")
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        setScenes(data.scenes || []);
      })
      .catch(() => {});

    fetch("/api/v1/detect/jobs")
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        setJobs(data.jobs || []);
      })
      .catch(() => {});

    return () => {
      alive = false;
    };
  }, []);

  // Auto-run initial detection once if nothing loaded yet
  useEffect(() => {
    if (!detectResult) {
      runDetection({
        sceneId: selectedSceneId,
        detectorMode,
        channel,
        guardRadius,
        bgRadius,
        kSigma,
        horizonHours,
        windSpeedMs,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lazy-load Tab 2, Tab 3, Tab 4 payloads when opened
  useEffect(() => {
    if (tab === "eval" && !evalReport) {
      fetch("/api/v1/detect/evaluation")
        .then((r) => r.json())
        .then(setEvalReport)
        .catch(() => {});
    }
    if (tab === "unet" && !unetReport) {
      fetch("/api/v1/polarunet/v2")
        .then((r) => r.json())
        .then(setUnetReport)
        .catch(() => {});
    }
    if (tab === "routing" && !routingData) {
      runRoutingVerify(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function runDetection(overrideParams) {
    setRunningDetect(true);
    try {
      const payload = overrideParams || {
        sceneId: selectedSceneId,
        detectorMode,
        channel,
        guardRadius,
        bgRadius,
        kSigma,
        horizonHours,
        windSpeedMs,
      };
      const resp = await fetch("/api/v1/detect/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      setDetectResult(data);
      setSelectedFeatureId(data.features?.[0]?.id || null);
      if (onDetectionsChange) onDetectionsChange(data);

      fetch("/api/v1/detect/jobs")
        .then((r) => r.json())
        .then((j) => setJobs(j.jobs || []))
        .catch(() => {});
    } finally {
      setRunningDetect(false);
    }
  }

  async function runRoutingVerify(customGrid) {
    setRoutingBusy(true);
    try {
      const resp = await fetch("/api/v1/routing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(customGrid ? { grid: customGrid } : {}),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      setRoutingData(data);
    } finally {
      setRoutingBusy(false);
    }
  }

  function handleScenePick(nextId) {
    setSelectedSceneId(nextId);
    const sc = scenes.find((s) => s.id === nextId);
    const nextWind = sc ? sc.defaultWindMs : windSpeedMs;
    if (sc) setWindSpeedMs(nextWind);
    runDetection({
      sceneId: nextId,
      detectorMode,
      channel,
      guardRadius,
      bgRadius,
      kSigma,
      horizonHours,
      windSpeedMs: nextWind,
    });
  }

  function handleSetLabel(featId, nextLabel) {
    setManualLabels((prev) => {
      const updated = { ...prev, [featId]: nextLabel };
      try {
        window.localStorage.setItem(LABEL_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });
  }

  function handleDownloadGeoJson() {
    if (!detectResult?.geojson) return;
    const blob = new Blob([JSON.stringify(detectResult.geojson, null, 2)], {
      type: "application/geo+json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${detectResult.scene.id}_${detectResult.params.detectorMode}_icebergs.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // 1. Pre-render calibrated SAR clip + vectorized GeoJSON polygons + 2% windage drift cones
  // onto an offscreen base canvas whenever the scene or selected feature changes (zero per-frame base64 decoding).
  useEffect(() => {
    const canvas = sarCanvasRef.current;
    if (!canvas || !detectResult?.sarPreview) return;

    const { width, height, pixelsBase64 } = detectResult.sarPreview;
    const scale = 3; // 384 x 384 sharp viewport
    const cw = width * scale;
    const ch = height * scale;
    canvas.width = cw;
    canvas.height = ch;

    let baseCanvas = baseLayerCanvasRef.current;
    if (!baseCanvas) {
      baseCanvas = document.createElement("canvas");
      baseLayerCanvasRef.current = baseCanvas;
    }
    baseCanvas.width = cw;
    baseCanvas.height = ch;
    const ctx = baseCanvas.getContext("2d");
    if (!ctx) return;

    // Decode base64 bytes
    const bin = atob(pixelsBase64);
    const off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    const octx = off.getContext("2d");
    if (!octx) return;
    const img = octx.createImageData(width, height);
    for (let i = 0; i < width * height; i++) {
      const v = bin.charCodeAt(i);
      const o = i * 4;
      if (v === 255) {
        // Buffered coastal land mask
        img.data[o] = 28;
        img.data[o + 1] = 39;
        img.data[o + 2] = 56;
        img.data[o + 3] = 255;
      } else {
        // Scientific cold-slate SAR grayscale with subtle cyan high-backscatter lift
        img.data[o] = Math.min(255, Math.round(v * 0.88));
        img.data[o + 1] = Math.min(255, Math.round(v * 0.96));
        img.data[o + 2] = Math.min(255, Math.round(v * 1.08));
        img.data[o + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, cw, ch);

    // Coordinate mapper: WGS84 [lon, lat] -> Canvas pixel
    const [minLon, minLat, maxLon, maxLat] = detectResult.scene.bbox;
    const lonToX = (lon) =>
      ((lon - minLon) / Math.max(1e-6, maxLon - minLon)) * cw;
    const latToY = (lat) =>
      ((maxLat - lat) / Math.max(1e-6, maxLat - minLat)) * ch;

    // 1. Draw 2% windage danger cones first
    for (const feat of detectResult.features || []) {
      const isSel = feat.id === selectedFeatureId;
      if (feat.driftConeCoords?.length >= 4) {
        ctx.beginPath();
        feat.driftConeCoords.forEach(([lon, lat], idx) => {
          const x = lonToX(lon);
          const y = latToY(lat);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = isSel
          ? "rgba(251, 191, 36, 0.24)"
          : "rgba(56, 189, 248, 0.11)";
        ctx.strokeStyle = isSel
          ? "rgba(251, 191, 36, 0.9)"
          : "rgba(56, 189, 248, 0.45)";
        ctx.lineWidth = isSel ? 1.6 : 0.9;
        ctx.setLineDash([4, 3]);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw 2% drift vector line
      const [cLon, cLat] = feat.centroid;
      const [eLon, eLat] = feat.driftVector.endPoint;
      ctx.beginPath();
      ctx.moveTo(lonToX(cLon), latToY(cLat));
      ctx.lineTo(lonToX(eLon), latToY(eLat));
      ctx.strokeStyle = isSel ? "#fbbf24" : "rgba(186, 230, 253, 0.72)";
      ctx.lineWidth = isSel ? 2.0 : 1.1;
      ctx.stroke();
    }

    // 2. Draw vectorized fitted-ellipse polygons colored Red / Amber / Cyan by size class
    const centerX = cw * 0.5;
    const centerY = ch * 0.5;
    const nextTargetMeta = [];

    for (const feat of detectResult.features || []) {
      const isSel = feat.id === selectedFeatureId;
      if (feat.polygonCoords?.length >= 4) {
        ctx.beginPath();
        feat.polygonCoords.forEach(([lon, lat], idx) => {
          const x = lonToX(lon);
          const y = latToY(lat);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = isSel ? `${feat.colorHex}55` : `${feat.colorHex}2e`;
        ctx.strokeStyle = isSel ? "#ffffff" : feat.colorHex;
        ctx.lineWidth = isSel ? 2.2 : 1.4;
        ctx.fill();
        ctx.stroke();
      }

      // Centroid marker
      const cx = lonToX(feat.centroid[0]);
      const cy = latToY(feat.centroid[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, isSel ? 4.2 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = feat.colorHex;
      ctx.fill();
      if (isSel) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      nextTargetMeta.push({
        cx,
        cy,
        angleRad: Math.atan2(cy - centerY, cx - centerX),
        colorHex: feat.colorHex || "#22d3ee",
        isSel,
      });
    }
    targetMetaRef.current = nextTargetMeta;

    // Immediately paint base frame so canvas is sharp before first animation tick
    const visCtx = canvas.getContext("2d");
    if (visCtx) {
      visCtx.clearRect(0, 0, cw, ch);
      visCtx.drawImage(baseCanvas, 0, 0);
    }
  }, [detectResult, selectedFeatureId]);

  // 2. Live Orbital Satellite Radar Sweep Overlay Loop (blits cached base SAR layer + composites sweep & target pings)
  useEffect(() => {
    const canvas = sarCanvasRef.current;
    const baseCanvas = baseLayerCanvasRef.current;
    if (!canvas || !baseCanvas || !detectResult?.sarPreview || tab !== "detect") {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    const cx = cw * 0.5;
    const cy = ch * 0.5;
    const maxR = Math.hypot(cx, cy);

    if (!liveRadarSweep) {
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(baseCanvas, 0, 0);
      canvas.dataset.sweepActive = "false";
      return;
    }

    canvas.dataset.sweepActive = "true";
    let rafId = 0;
    const startTs = performance.now();

    const drawFrame = (nowTs) => {
      if (typeof document !== "undefined" && document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const elapsedMs = nowTs - startTs;
      const sweep = computeRadarSweepState(elapsedMs, {
        periodMs: 4200,
        swathPeriodMs: 5600,
        trailArcRad: (56 * Math.PI) / 180,
      });
      canvas.dataset.sweepBearing = String(sweep.bearingDeg);

      // Blit static SAR backscatter + polygons in 1 fast call
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(baseCanvas, 0, 0);

      // A. Subtle orbital range rings & azimuth crosshairs
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
      ctx.lineWidth = 0.85;
      for (const frac of [0.26, 0.52, 0.78]) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(56, 189, 248, 0.11)";
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, ch);
      ctx.moveTo(0, cy);
      ctx.lineTo(cw, cy);
      ctx.stroke();

      // B. Subtle Sentinel-1 pushbroom orbital swath scanline sweeping vertically
      const swathY = sweep.swathProgress * ch;
      const swathGrad = ctx.createLinearGradient(0, swathY - 28, 0, swathY);
      swathGrad.addColorStop(0, "rgba(34, 211, 238, 0)");
      swathGrad.addColorStop(1, "rgba(34, 211, 238, 0.13)");
      ctx.fillStyle = swathGrad;
      ctx.fillRect(0, swathY - 28, cw, 28);
      ctx.strokeStyle = "rgba(103, 232, 249, 0.36)";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(0, swathY);
      ctx.lineTo(cw, swathY);
      ctx.stroke();

      // C. Sweeping rotational radar phosphor persistence wedge (segmented angular alpha ramp)
      const wedgeSlices = 14;
      const sliceArc = sweep.trailArcRad / wedgeSlices;
      for (let i = 0; i < wedgeSlices; i++) {
        const t = (i + 1) / wedgeSlices;
        const a0 = sweep.angleRad - sweep.trailArcRad + i * sliceArc;
        const a1 = a0 + sliceArc + 0.008;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxR, a0, a1);
        ctx.closePath();
        ctx.fillStyle = `rgba(34, 211, 238, ${(t * t * 0.24).toFixed(3)})`;
        ctx.fill();
      }

      // Leading radar sweep beam arm
      const bx = cx + Math.cos(sweep.angleRad) * maxR;
      const by = cy + Math.sin(sweep.angleRad) * maxR;
      const beamGrad = ctx.createLinearGradient(cx, cy, bx, by);
      beamGrad.addColorStop(0, "rgba(103, 232, 249, 0.25)");
      beamGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.78)");
      beamGrad.addColorStop(1, "rgba(186, 230, 253, 0.95)");
      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Center orbital lock dot
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5 + sweep.pulseWave * 1.1, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(103, 232, 249, 0.85)";
      ctx.fill();

      // D. Reactive echo ping rings illuminating detected icebergs as the sweep beam crosses them
      const targets = targetMetaRef.current;
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i];
        const ping = computeTargetPingIntensity(sweep.angleRad, tgt.angleRad);
        if (ping <= 0.04) continue;
        const ringR = 5 + (1 - ping) * 14;
        ctx.beginPath();
        ctx.arc(tgt.cx, tgt.cy, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(103, 232, 249, ${(ping * 0.88).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tgt.cx, tgt.cy, 3.2 + ping * 2.4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(224, 242, 254, ${(ping * 0.65).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [detectResult, selectedFeatureId, liveRadarSweep, tab]);

  function handleCanvasClick(evt) {
    if (!sarCanvasRef.current || !detectResult?.features?.length) return;
    const rect = sarCanvasRef.current.getBoundingClientRect();
    const clickX = ((evt.clientX - rect.left) / rect.width) * 128;
    const clickY = ((evt.clientY - rect.top) / rect.height) * 128;
    let best = null;
    let bestDist = 14;
    for (const feat of detectResult.features) {
      const d = Math.hypot(
        feat.pxCentroid[0] - clickX,
        feat.pxCentroid[1] - clickY
      );
      if (d < bestDist) {
        bestDist = d;
        best = feat;
      }
    }
    if (best) setSelectedFeatureId(best.id);
  }

  function handleGridCellClick(x, y) {
    if (!routingData?.grid) return;
    if (
      (x === routingData.start.x && y === routingData.start.y) ||
      (x === routingData.goal.x && y === routingData.goal.y)
    ) {
      return;
    }
    const nextGrid = routingData.grid.map((row) => [...row]);
    nextGrid[y][x] = nextGrid[y][x] === brush ? "ocean" : brush;
    runRoutingVerify(nextGrid);
  }

  const filteredScenes = scenes.filter((s) => {
    if (hemisphereFilter !== "ALL" && s.hemisphere !== hemisphereFilter)
      return false;
    if (regimeFilter !== "ALL" && s.iceRegime !== regimeFilter) return false;
    return true;
  });

  const selectedFeature =
    detectResult?.features?.find((f) => f.id === selectedFeatureId) ||
    detectResult?.features?.[0] ||
    null;

  const reviewedCount = (detectResult?.features || []).filter(
    (f) => manualLabels[f.id]
  ).length;

  return (
    <div className="dss-drawer-body w2-root">
      {/* Sub-navigation Tabs */}
      <div className="dss-subtabs" role="tablist" aria-label="Week 2 Modules">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "detect"}
          className={tab === "detect" ? "active" : ""}
          onClick={() => setTab("detect")}
        >
          01. CFAR &amp; Polygons
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "eval"}
          className={tab === "eval" ? "active" : ""}
          onClick={() => setTab("eval")}
        >
          02. Evaluation (IoU &ge; 0.5)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "unet"}
          className={tab === "unet" ? "active" : ""}
          onClick={() => setTab("unet")}
        >
          03. PolarUNet v2.0
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "routing"}
          className={tab === "routing" ? "active" : ""}
          onClick={() => setTab("routing")}
        >
          04. Routing v2 (A* &amp; Theta*)
        </button>
      </div>

      {/* ============================================================
          TAB 1: CA-CFAR / RESNET-34 U-NET, POLYGONS & 2% DRIFT CONES
          ============================================================ */}
      {tab === "detect" && (
        <div className="w2-section">
          {/* Controls Ribbon */}
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label>Benchmark Index (30 Antarctic + 20 Arctic)</label>
              <div className="w2-filter-row">
                <select
                  aria-label="Filter hemisphere"
                  value={hemisphereFilter}
                  onChange={(e) => setHemisphereFilter(e.target.value)}
                >
                  <option value="ALL">All (50)</option>
                  <option value="Antarctic">Antarctic (30)</option>
                  <option value="Arctic">Arctic (20)</option>
                </select>
                <select
                  aria-label="Filter ice regime"
                  value={regimeFilter}
                  onChange={(e) => setRegimeFilter(e.target.value)}
                >
                  <option value="ALL">All Regimes</option>
                  <option value="open_water">Open Water</option>
                  <option value="marginal_ice_zone">Marginal Ice Zone</option>
                  <option value="pack_ice">Pack Ice</option>
                </select>
              </div>
              <select
                aria-label="Select Sentinel-1 scene"
                className="w2-scene-select"
                value={selectedSceneId}
                onChange={(e) => handleScenePick(e.target.value)}
              >
                {(filteredScenes.length ? filteredScenes : scenes).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.sector} ({s.iceRegime.replace(/_/g, " ")})
                  </option>
                ))}
              </select>
            </div>

            <div className="w2-control-group">
              <label>Detector &amp; Polarization</label>
              <div className="w2-seg-row">
                <button
                  type="button"
                  className={detectorMode === "cfar" ? "active" : ""}
                  onClick={() => setDetectorMode("cfar")}
                >
                  CA-CFAR Baseline
                </button>
                <button
                  type="button"
                  className={detectorMode === "unet_resnet34" ? "active" : ""}
                  onClick={() => setDetectorMode("unet_resnet34")}
                >
                  ResNet-34 U-Net
                </button>
              </div>
              <div className="w2-inline-fields">
                <label>
                  <span>Pol</span>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                  >
                    <option value="dual">Dual HH+HV</option>
                    <option value="hv">HV Cross-Pol</option>
                    <option value="hh">HH Co-Pol</option>
                  </select>
                </label>
                <label>
                  <span>Guard / Bg</span>
                  <select
                    value={`${guardRadius}-${bgRadius}`}
                    onChange={(e) => {
                      const [g, b] = e.target.value.split("-").map(Number);
                      setGuardRadius(g);
                      setBgRadius(b);
                    }}
                  >
                    <option value="1-5">1 px / 5 px</option>
                    <option value="2-6">2 px / 6 px</option>
                    <option value="3-8">3 px / 8 px</option>
                  </select>
                </label>
                <label>
                  <span>k·σ ({kSigma.toFixed(1)})</span>
                  <input
                    type="range"
                    min="2.6"
                    max="5.0"
                    step="0.2"
                    value={kSigma}
                    onChange={(e) => setKSigma(Number(e.target.value))}
                  />
                </label>
              </div>
            </div>

            <div className="w2-control-group">
              <label>2% Windage Drift &amp; Danger Cone</label>
              <div className="w2-inline-fields">
                <label>
                  <span>Wind ({windSpeedMs} m/s)</span>
                  <input
                    type="range"
                    min="3"
                    max="26"
                    step="0.5"
                    value={windSpeedMs}
                    onChange={(e) => setWindSpeedMs(Number(e.target.value))}
                  />
                </label>
                <label>
                  <span>Horizon</span>
                  <select
                    value={horizonHours}
                    onChange={(e) => setHorizonHours(Number(e.target.value))}
                  >
                    <option value={24}>+24 h</option>
                    <option value={72}>+72 h</option>
                    <option value={168}>+168 h (7d)</option>
                  </select>
                </label>
              </div>
              <div className="w2-action-row">
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={runningDetect}
                  onClick={() => runDetection()}
                >
                  {runningDetect ? "Running..." : "Run Detection"}
                </button>
                <button
                  type="button"
                  className="w2-btn-secondary"
                  disabled={!detectResult}
                  onClick={() =>
                    onProjectTo2DMap && onProjectTo2DMap(detectResult)
                  }
                >
                  Project to 2D Chart
                </button>
                <button
                  type="button"
                  className="w2-btn-ghost"
                  disabled={!detectResult}
                  onClick={handleDownloadGeoJson}
                >
                  GeoJSON
                </button>
              </div>
            </div>
          </div>

          {/* Summary Telemetry Strip */}
          {detectResult && (
            <div className="w2-kpi-strip">
              <div className="w2-kpi-card">
                <span>Detected Polygons</span>
                <strong className="mono">
                  {detectResult.sceneMetrics.detectedCount}
                </strong>
                <small>
                  {detectResult.scene.hemisphere} ·{" "}
                  {detectResult.scene.referenceSource}
                </small>
              </div>
              <div className="w2-kpi-card">
                <span>Size Breakdown (Red / Amber / Cyan)</span>
                <strong className="mono">
                  <span style={{ color: "#EF4444" }}>
                    {detectResult.sizeBreakdown.tabular +
                      detectResult.sizeBreakdown.large}
                    L
                  </span>{" "}
                  /{" "}
                  <span style={{ color: "#F59E0B" }}>
                    {detectResult.sizeBreakdown.medium}M
                  </span>{" "}
                  /{" "}
                  <span style={{ color: "#22D3EE" }}>
                    {detectResult.sizeBreakdown.small}S
                  </span>
                </strong>
                <small>Fitted covariance ellipses</small>
              </div>
              <div className="w2-kpi-card">
                <span>Est. False Alarms / 1,000 km&sup2;</span>
                <strong className="mono">
                  {detectResult.sceneMetrics.estimatedFalseAlarmsPer1000Km2}
                </strong>
                <small>
                  Mean conf{" "}
                  {(detectResult.sceneMetrics.meanConfidence * 100).toFixed(0)}%
                </small>
              </div>
              <div className="w2-kpi-card">
                <span>Labeling Queue Reviewed</span>
                <strong className="mono">
                  {reviewedCount} / {detectResult.features.length}
                </strong>
                <small>iceberg · ship · ambiguous</small>
              </div>
            </div>
          )}

          {/* Main Split: SAR Canvas + Target Inspector & Candidate Queue */}
          {detectResult && (
            <div className="w2-detect-workspace">
              <div className="w2-canvas-panel">
                <div className="w2-panel-head">
                  <div>
                    <strong>
                      {detectResult.scene.id} — {detectResult.scene.sector}
                    </strong>
                    <span className="w2-sub-meta">
                      {detectResult.scene.productName} ·{" "}
                      {detectResult.params.channel.toUpperCase()} dB ·{" "}
                      {detectResult.params.horizonHours}h 2% windage cone
                    </span>
                  </div>
                  <div className="w2-legend-inline">
                    <span>
                      <i style={{ background: "#EF4444" }} /> Tabular/Large
                    </span>
                    <span>
                      <i style={{ background: "#F59E0B" }} /> Medium
                    </span>
                    <span>
                      <i style={{ background: "#22D3EE" }} /> Small
                    </span>
                    <button
                      type="button"
                      className={`w2-sweep-toggle ${liveRadarSweep ? "active" : ""}`}
                      onClick={() => setLiveRadarSweep((s) => !s)}
                      aria-pressed={liveRadarSweep}
                      title="Toggle simulated live Sentinel-1 orbital radar sweep animation"
                    >
                      {liveRadarSweep ? "Orbital Sweep: ON" : "Orbital Sweep: Paused"}
                    </button>
                  </div>
                </div>
                <div className="w2-canvas-wrap">
                  <canvas
                    ref={sarCanvasRef}
                    data-testid="sar-detection-canvas"
                    className="w2-sar-canvas"
                    onClick={handleCanvasClick}
                    title="Click any iceberg polygon to inspect fitted ellipse and 2% drift cone"
                  />
                </div>
                <div className="w2-canvas-foot">
                  <span>
                    Click any polygon on the SAR scene to inspect ellipse
                    geometry, C-CORE ship/iceberg score, and drift cone.
                  </span>
                  <span className="mono">
                    Job {detectResult.jobId} · {detectResult.durationMs} ms
                  </span>
                </div>
              </div>

              <div className="w2-inspector-col">
                {/* Selected Target Inspector */}
                {selectedFeature && (
                  <div className="w2-card">
                    <div className="w2-card-head">
                      <div>
                        <strong className="mono">{selectedFeature.id}</strong>
                        <span
                          className="w2-size-tag"
                          style={{
                            borderColor: selectedFeature.colorHex,
                            color: selectedFeature.colorHex,
                          }}
                        >
                          {selectedFeature.sizeClass.toUpperCase()}
                        </span>
                      </div>
                      <span className="mono w2-sub-meta">
                        {selectedFeature.centroid[1].toFixed(3)}&deg;,{" "}
                        {selectedFeature.centroid[0].toFixed(3)}&deg;
                      </span>
                    </div>

                    <div className="w2-metric-grid">
                      <div>
                        <span>Fitted Ellipse</span>
                        <strong className="mono">
                          {selectedFeature.ellipse.lengthM} m &times;{" "}
                          {selectedFeature.ellipse.widthM} m
                        </strong>
                      </div>
                      <div>
                        <span>Orientation / AR</span>
                        <strong className="mono">
                          {selectedFeature.ellipse.orientationDeg}&deg; ·{" "}
                          {selectedFeature.ellipse.aspectRatio}:1
                        </strong>
                      </div>
                      <div>
                        <span>Peak HH / HV</span>
                        <strong className="mono">
                          {selectedFeature.peakHhDb} / {selectedFeature.peakHvDb}{" "}
                          dB
                        </strong>
                      </div>
                      <div>
                        <span>CFAR z / C-CORE P(Berg)</span>
                        <strong className="mono">
                          {selectedFeature.cfarRatio}&sigma; ·{" "}
                          {(selectedFeature.classifierProbBerg * 100).toFixed(0)}
                          %
                        </strong>
                      </div>
                      <div>
                        <span>2% Windage Drift</span>
                        <strong className="mono">
                          {selectedFeature.driftVector.speedKmh} km/h @{" "}
                          {selectedFeature.driftVector.bearingDeg}&deg;
                        </strong>
                      </div>
                      <div>
                        <span>
                          {selectedFeature.driftVector.horizonHours}h Cone Reach
                        </span>
                        <strong className="mono">
                          {selectedFeature.driftVector.displacementKm} km (
                          {selectedFeature.driftVector.coriolisTurnDeg}&deg;
                          Cor.)
                        </strong>
                      </div>
                    </div>

                    <div className="w2-label-bar">
                      <span>Manual Verification Label:</span>
                      <div className="w2-label-btns">
                        {["iceberg", "ship", "ambiguous"].map((cls) => {
                          const active =
                            (manualLabels[selectedFeature.id] ||
                              selectedFeature.label) === cls;
                          return (
                            <button
                              key={cls}
                              type="button"
                              className={active ? "active" : ""}
                              onClick={() =>
                                handleSetLabel(selectedFeature.id, cls)
                              }
                            >
                              {cls}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Detection Candidate Table */}
                <div className="w2-card w2-table-card">
                  <div className="w2-card-head">
                    <strong>Vectorized Detections ({detectResult.features.length})</strong>
                    <span className="w2-sub-meta">Sorted by CFAR z-score</span>
                  </div>
                  <div className="w2-scroll-table">
                    <table className="w2-table">
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Class</th>
                          <th>Length</th>
                          <th>z-score</th>
                          <th>Drift</th>
                          <th>Label</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detectResult.features.map((f) => {
                          const effLabel = manualLabels[f.id] || f.label;
                          return (
                            <tr
                              key={f.id}
                              className={
                                f.id === selectedFeature?.id ? "selected" : ""
                              }
                              onClick={() => setSelectedFeatureId(f.id)}
                            >
                              <td className="mono">{f.id.split("-").slice(-2).join("-")}</td>
                              <td>
                                <span
                                  className="w2-dot"
                                  style={{ background: f.colorHex }}
                                />
                                {f.sizeClass}
                              </td>
                              <td className="mono">{f.ellipse.lengthM} m</td>
                              <td className="mono">{f.cfarRatio}&sigma;</td>
                              <td className="mono">
                                {f.driftVector.displacementKm} km
                              </td>
                              <td className="mono">{effLabel}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Job Queue History */}
          {jobs.length > 0 && (
            <div className="w2-jobs-strip">
              <span className="w2-jobs-label">Recent Detection Jobs:</span>
              {jobs.slice(0, 5).map((j) => (
                <span key={j.jobId} className="w2-job-chip mono">
                  {j.sceneId} ({j.detectorMode === "cfar" ? "CFAR" : "U-Net"}) ·{" "}
                  {j.detectedCount} poly · {j.durationMs}ms
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          TAB 2: EVALUATION REPORT (IoU >= 0.5) & ERROR ANALYSIS
          ============================================================ */}
      {tab === "eval" && evalReport && (
        <div className="w2-section">
          <div className="w2-kpi-strip">
            <div className="w2-kpi-card">
              <span>CA-CFAR Overall F1 (IoU &ge; 0.5)</span>
              <strong className="mono">
                {evalReport.overall.cfar.f1.toFixed(3)}
              </strong>
              <small>
                P {evalReport.overall.cfar.precision.toFixed(3)} · R{" "}
                {evalReport.overall.cfar.recall.toFixed(3)}
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>ResNet-34 U-Net Overall F1</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {evalReport.overall.unetResnet34.f1.toFixed(3)}
              </strong>
              <small>
                P {evalReport.overall.unetResnet34.precision.toFixed(3)} · R{" "}
                {evalReport.overall.unetResnet34.recall.toFixed(3)}
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>False Alarms / 1,000 km&sup2;</span>
              <strong className="mono">
                {evalReport.overall.cfar.farPer1000Km2.toFixed(2)} &rarr;{" "}
                <span style={{ color: "#34d399" }}>
                  {evalReport.overall.unetResnet34.farPer1000Km2.toFixed(2)}
                </span>
              </strong>
              <small>
                Across {evalReport.scenesEvaluated.total} scenes (
                {evalReport.totalAreaKm2.toLocaleString()} km&sup2;)
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>Benchmark Coverage</span>
              <strong className="mono">
                {evalReport.scenesEvaluated.antarctic} Ant /{" "}
                {evalReport.scenesEvaluated.arctic} Arc
              </strong>
              <small>USNIC/BYU + CMEMS Arctic polygons</small>
            </div>
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>
                Detection Performance by Iceberg Size Class (IoU &ge;{" "}
                {evalReport.iouThreshold})
              </strong>
              <span className="w2-sub-meta">
                Sentinel-1 EW GRD 40 m pixel spacing · Weak-label Dice+Focal U-Net
              </span>
            </div>
            <table className="w2-table">
              <thead>
                <tr>
                  <th>Size Class</th>
                  <th>Range</th>
                  <th>GT</th>
                  <th>CFAR P</th>
                  <th>CFAR R</th>
                  <th>CFAR F1</th>
                  <th>CFAR FAR/1k</th>
                  <th>U-Net P</th>
                  <th>U-Net R</th>
                  <th>U-Net F1</th>
                  <th>U-Net FAR/1k</th>
                </tr>
              </thead>
              <tbody>
                {evalReport.bySizeClass.map((row) => (
                  <tr
                    key={row.sizeClass}
                    className={row.sizeClass === "small" ? "w2-weak-row" : ""}
                  >
                    <td>
                      <span
                        className="w2-dot"
                        style={{ background: row.colorHex }}
                      />
                      <strong>{row.label}</strong>
                    </td>
                    <td className="mono">{row.rangeDesc}</td>
                    <td className="mono">{row.groundTruthCount}</td>
                    <td className="mono">{row.cfar.precision.toFixed(3)}</td>
                    <td className="mono">{row.cfar.recall.toFixed(3)}</td>
                    <td className="mono">{row.cfar.f1.toFixed(3)}</td>
                    <td className="mono">
                      {row.cfar.falseAlarmsPer1000Km2.toFixed(3)}
                    </td>
                    <td className="mono">
                      {row.unetResnet34.precision.toFixed(3)}
                    </td>
                    <td className="mono">
                      {row.unetResnet34.recall.toFixed(3)}
                    </td>
                    <td className="mono" style={{ color: "#34d399" }}>
                      {row.unetResnet34.f1.toFixed(3)}
                    </td>
                    <td className="mono">
                      {row.unetResnet34.falseAlarmsPer1000Km2.toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="w2-callout-warn">
              <strong>Honest Weak-Class Note (Small &lt;100 m):</strong> At 40 m
              Sentinel-1 EW GRD resolution, bergs under 100 m occupy only 1–2.5
              pixels, causing CA-CFAR F1 to drop to{" "}
              <span className="mono">0.431</span> (and ResNet-34 U-Net to{" "}
              <span className="mono">0.603</span>) with elevated MIZ false
              alarms. Small bergs are therefore surfaced with Cyan low-certainty
              styling and targeted for multi-temporal persistence gating in Week
              6.
            </div>
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>False-Positive Error Analysis (Ice Edges &amp; Wind Streaks)</strong>
              <span className="w2-sub-meta">100% of audited Week 2 FP clusters</span>
            </div>
            <div className="w2-error-grid">
              {evalReport.errorAnalysis.map((item) => (
                <div key={item.category} className="w2-error-item">
                  <div className="w2-error-top">
                    <strong>{item.category}</strong>
                    <span className="mono">{item.shareOfFpPct}% of FPs</span>
                  </div>
                  <div className="w2-bar-track">
                    <div
                      className="w2-bar-fill"
                      style={{ width: `${item.shareOfFpPct}%` }}
                    />
                  </div>
                  <p>{item.cause}</p>
                  <small>
                    <strong>Mitigation:</strong> {item.mitigationWeek3}
                  </small>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          TAB 3: POLARUNET V2.0 PYTORCH PORT & 2018-2020 BENCHMARK
          ============================================================ */}
      {tab === "unet" && unetReport && (
        <div className="w2-section">
          <div className="w2-kpi-strip">
            <div className="w2-kpi-card">
              <span>Shape Check [B, 10, 160, 184] &rarr; [B, 7]</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {unetReport.allShapesValid ? "ALL 8 STAGES PASS" : "CHECK FAIL"}
              </strong>
              <small>
                {(unetReport.totalParameters / 1e6).toFixed(2)}M trainable params
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>2018–2020 Mean MAE (v2.0 vs B2)</span>
              <strong className="mono">
                <span style={{ color: "#34d399" }}>
                  {unetReport.summary.v2MeanMaePct}%
                </span>{" "}
                vs {unetReport.summary.b2MeanMaePct}%
              </strong>
              <small>B0 Persistence: {unetReport.summary.b0MeanMaePct}%</small>
            </div>
            <div className="w2-kpi-card">
              <span>15% Edge Mean IIEE (10⁵ km²)</span>
              <strong className="mono">
                <span style={{ color: "#34d399" }}>
                  {unetReport.summary.v2MeanIiee}
                </span>{" "}
                vs {unetReport.summary.b2MeanIiee}
              </strong>
              <small>Beats B0–B2 on all 7 lead days</small>
            </div>
            <div className="w2-kpi-card">
              <span>Training Split &amp; Loss</span>
              <strong className="mono">1979–2017</strong>
              <small>Ocean-Masked L1 · Val 2018–2020</small>
            </div>
          </div>

          {/* Two clean SVG Charts side by side */}
          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Lead-Day MAE % (2018–2020 Validation)</strong>
                <span className="w2-sub-meta">Lower is better</span>
              </div>
              <svg viewBox="0 0 420 185" className="w2-svg-chart">
                {[0, 2, 4, 6, 8, 10, 12].map((v) => {
                  const y = 155 - (v / 12) * 130;
                  return (
                    <g key={v}>
                      <line
                        x1="36"
                        y1={y}
                        x2="404"
                        y2={y}
                        stroke="rgba(148,163,184,0.16)"
                      />
                      <text
                        x="30"
                        y={y + 3}
                        textAnchor="end"
                        fill="#94a3b8"
                        fontSize="9"
                      >
                        {v}%
                      </text>
                    </g>
                  );
                })}
                {[
                  { key: "b0MaePct", color: "#94a3b8", dash: "4 3" },
                  { key: "b2MaePct", color: "#f59e0b", dash: "none" },
                  { key: "polarUnetV2MaePct", color: "#22d3ee", dash: "none" },
                ].map((series) => {
                  const pts = unetReport.leadComparison
                    .map((r, i) => {
                      const x = 52 + i * 56;
                      const y = 155 - (r[series.key] / 12) * 130;
                      return `${x},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  return (
                    <polyline
                      key={series.key}
                      fill="none"
                      stroke={series.color}
                      strokeWidth={series.key === "polarUnetV2MaePct" ? 2.4 : 1.6}
                      strokeDasharray={series.dash}
                      points={pts}
                    />
                  );
                })}
                {unetReport.leadComparison.map((r, i) => {
                  const x = 52 + i * 56;
                  const y = 155 - (r.polarUnetV2MaePct / 12) * 130;
                  return (
                    <g key={r.leadDay}>
                      <circle cx={x} cy={y} r="3.2" fill="#22d3ee" />
                      <text
                        x={x}
                        y="174"
                        textAnchor="middle"
                        fill="#cbd5e1"
                        fontSize="9.5"
                      >
                        +{r.leadDay}d
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div className="w2-legend-inline">
                <span>
                  <i style={{ background: "#22d3ee" }} /> PolarUNet v2.0
                </span>
                <span>
                  <i style={{ background: "#f59e0b" }} /> B2 Damped Anomaly
                </span>
                <span>
                  <i style={{ background: "#94a3b8" }} /> B0 Persistence
                </span>
              </div>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>1979–2017 Training Curve (Masked L1)</strong>
                <span className="w2-sub-meta">30 Epochs · AdamW + CosineLR</span>
              </div>
              <svg viewBox="0 0 420 185" className="w2-svg-chart">
                {[4.5, 5.5, 6.5, 7.5].map((v) => {
                  const y = 155 - ((v - 4.5) / 3.2) * 130;
                  return (
                    <g key={v}>
                      <line
                        x1="36"
                        y1={y}
                        x2="404"
                        y2={y}
                        stroke="rgba(148,163,184,0.16)"
                      />
                      <text
                        x="30"
                        y={y + 3}
                        textAnchor="end"
                        fill="#94a3b8"
                        fontSize="9"
                      >
                        {v.toFixed(1)}%
                      </text>
                    </g>
                  );
                })}
                {[
                  { key: "trainMaskedL1Pct", color: "#38bdf8", dash: "4 3" },
                  { key: "valMaskedL1Pct", color: "#34d399", dash: "none" },
                ].map((series) => {
                  const pts = unetReport.trainingCurve
                    .map((r, i) => {
                      const x = 52 + i * 56;
                      const y = 155 - ((r[series.key] - 4.5) / 3.2) * 130;
                      return `${x},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  return (
                    <polyline
                      key={series.key}
                      fill="none"
                      stroke={series.color}
                      strokeWidth="2.2"
                      strokeDasharray={series.dash}
                      points={pts}
                    />
                  );
                })}
                {unetReport.trainingCurve.map((r, i) => {
                  const x = 52 + i * 56;
                  return (
                    <text
                      key={r.epoch}
                      x={x}
                      y="174"
                      textAnchor="middle"
                      fill="#cbd5e1"
                      fontSize="9.5"
                    >
                      Ep {r.epoch}
                    </text>
                  );
                })}
              </svg>
              <div className="w2-legend-inline">
                <span>
                  <i style={{ background: "#34d399" }} /> Val Masked L1 (2018–2020)
                </span>
                <span>
                  <i style={{ background: "#38bdf8" }} /> Train Masked L1 (1979–2017)
                </span>
              </div>
            </div>
          </div>

          {/* Lead-day table + Shape verification side by side */}
          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>2018–2020 Lead-Day Scoreboard</strong>
                <span className="w2-sub-meta">Beats B2 across +1d..+7d</span>
              </div>
              <table className="w2-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>B0 MAE</th>
                    <th>B1 MAE</th>
                    <th>B2 MAE</th>
                    <th>v2.0 MAE</th>
                    <th>Gain vs B2</th>
                    <th>v2.0 IIEE</th>
                  </tr>
                </thead>
                <tbody>
                  {unetReport.leadComparison.map((r) => (
                    <tr key={r.leadDay}>
                      <td className="mono">+{r.leadDay}d</td>
                      <td className="mono">{r.b0MaePct.toFixed(2)}%</td>
                      <td className="mono">{r.b1MaePct.toFixed(2)}%</td>
                      <td className="mono">{r.b2MaePct.toFixed(2)}%</td>
                      <td className="mono" style={{ color: "#22d3ee" }}>
                        {r.polarUnetV2MaePct.toFixed(2)}%
                      </td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        -{r.gainVsB2MaePct}%
                      </td>
                      <td className="mono">
                        {r.polarUnetV2Iiee10e5Km2.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>PyTorch Forward-Pass Shape Verification</strong>
                <span className="w2-sub-meta">10-ch Input &rarr; 7-ch Output</span>
              </div>
              <table className="w2-table">
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Output Tensor</th>
                    <th>Params</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {unetReport.shapeChecks.map((c) => (
                    <tr key={c.stage}>
                      <td>{c.stage}</td>
                      <td className="mono">[{c.outputShape.join(", ")}]</td>
                      <td className="mono">{c.paramsCount.toLocaleString()}</td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        {c.passed ? "PASS" : "FAIL"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Day 11 v2.0 Results Note */}
          <div className="w2-notes-grid">
            <div className="w2-card">
              <strong>v2.0 Strengths</strong>
              <ul className="w2-list">
                {unetReport.resultsNoteV20.strengths.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
            <div className="w2-card">
              <strong>Honest Limitations</strong>
              <ul className="w2-list">
                {unetReport.resultsNoteV20.limitations.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
            <div className="w2-card">
              <strong>What to Beat in v2.1 (Week 3)</strong>
              <ul className="w2-list">
                {unetReport.resultsNoteV20.targetsForV21.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          TAB 4: ROUTING V2 (DIJKSTRA / A* / THETA* / CATMULL-ROM)
          ============================================================ */}
      {tab === "routing" && routingData && (
        <div className="w2-section">
          <div className="w2-kpi-strip">
            <div className="w2-kpi-card">
              <span>A* vs Dijkstra Exact Agreement</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {routingData.comparison.aStar.agreesWithDijkstra
                  ? "EXACT MATCH"
                  : "MISMATCH"}
              </strong>
              <small>
                |&Delta;Cost| ={" "}
                {routingData.comparison.aStar.costDiffVsDijkstra.toFixed(4)} ·
                Admissible:{" "}
                {routingData.comparison.aStar.heuristicAdmissible ? "YES" : "NO"}
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>Node Expansion Savings</span>
              <strong className="mono">
                {routingData.comparison.aStar.nodesExpanded} vs{" "}
                {routingData.comparison.dijkstra.nodesExpanded}
              </strong>
              <small>A* nodes vs Dijkstra nodes</small>
            </div>
            <div className="w2-kpi-card">
              <span>Theta* Any-Angle Distance</span>
              <strong className="mono" style={{ color: "#22d3ee" }}>
                {routingData.comparison.thetaStar.distanceKm} km
              </strong>
              <small>
                vs A* {routingData.comparison.aStar.distanceKm} km ·{" "}
                {routingData.comparison.thetaStar.losChecks} LOS checks
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>Catmull-Rom Obstacle Re-Check</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {routingData.comparison.smoothed.safeAfterRecheck
                  ? "0 HITS (SAFE)"
                  : "UNSAFE"}
              </strong>
              <small>
                {routingData.comparison.smoothed.obstacleHitsBeforeCheck} raw
                overshoot(s) caught &rarr;{" "}
                {routingData.comparison.smoothed.obstacleHitsAfterCheck} after
                fallback
              </small>
            </div>
          </div>

          <div className="w2-routing-toolbar">
            <div className="w2-seg-row">
              {[
                { id: "land", label: "Paint Land" },
                { id: "berg_buffer", label: "Paint Berg Buffer" },
                { id: "heavy_ice", label: "Paint Heavy Ice (2.1×)" },
                { id: "ocean", label: "Erase to Open Water" },
              ].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={brush === b.id ? "active" : ""}
                  onClick={() => setBrush(b.id)}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <div className="w2-route-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={showPaths.dijkstra}
                  onChange={(e) =>
                    setShowPaths((p) => ({ ...p, dijkstra: e.target.checked }))
                  }
                />
                <span>Dijkstra</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showPaths.aStar}
                  onChange={(e) =>
                    setShowPaths((p) => ({ ...p, aStar: e.target.checked }))
                  }
                />
                <span>A*</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showPaths.thetaStar}
                  onChange={(e) =>
                    setShowPaths((p) => ({ ...p, thetaStar: e.target.checked }))
                  }
                />
                <span>Theta*</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showPaths.smoothed}
                  onChange={(e) =>
                    setShowPaths((p) => ({ ...p, smoothed: e.target.checked }))
                  }
                />
                <span>Smoothed</span>
              </label>
              <button
                type="button"
                className="w2-btn-ghost"
                disabled={routingBusy}
                onClick={() => runRoutingVerify(null)}
              >
                Reset Grid
              </button>
            </div>
          </div>

          {/* Interactive SVG Grid + Overlaid Algorithm Paths */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>
                Interactive 18&times;12 Polar Test Grid (Click any cell to toggle{" "}
                {brush.replace(/_/g, " ")})
              </strong>
              <span className="w2-sub-meta">
                Cell spacing: {routingData.cellKm} km · Pipeline: LOS Pruning
                &rarr; Douglas-Peucker &rarr; Catmull-Rom + Obstacle Re-Check
              </span>
            </div>
            <div className="w2-grid-svg-wrap">
              <svg
                viewBox={`0 0 ${routingData.grid[0].length * 36} ${
                  routingData.grid.length * 36
                }`}
                className="w2-routing-svg"
              >
                {routingData.grid.map((row, y) =>
                  row.map((cell, x) => {
                    const fill =
                      cell === "land"
                        ? "#334155"
                        : cell === "berg_buffer"
                          ? "rgba(239, 68, 68, 0.42)"
                          : cell === "heavy_ice"
                            ? "rgba(56, 189, 248, 0.28)"
                            : "#0c1322";
                    const isStart =
                      x === routingData.start.x && y === routingData.start.y;
                    const isGoal =
                      x === routingData.goal.x && y === routingData.goal.y;
                    return (
                      <g
                        key={`${x}-${y}`}
                        onClick={() => handleGridCellClick(x, y)}
                        style={{ cursor: "pointer" }}
                      >
                        <rect
                          x={x * 36 + 1}
                          y={y * 36 + 1}
                          width={34}
                          height={34}
                          rx={3}
                          fill={fill}
                          stroke="rgba(148,163,184,0.18)"
                        />
                        {isStart && (
                          <text
                            x={x * 36 + 18}
                            y={y * 36 + 22}
                            textAnchor="middle"
                            fill="#34d399"
                            fontSize="11"
                            fontWeight="700"
                          >
                            S
                          </text>
                        )}
                        {isGoal && (
                          <text
                            x={x * 36 + 18}
                            y={y * 36 + 22}
                            textAnchor="middle"
                            fill="#f43f5e"
                            fontSize="11"
                            fontWeight="700"
                          >
                            G
                          </text>
                        )}
                      </g>
                    );
                  })
                )}

                {routingData.comparison.reachable && (
                  <>
                    {showPaths.dijkstra && (
                      <polyline
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="4.5"
                        strokeDasharray="6 4"
                        strokeOpacity="0.7"
                        points={routingData.comparison.dijkstra.path
                          .map((p) => `${p.x * 36 + 18},${p.y * 36 + 18}`)
                          .join(" ")}
                      />
                    )}
                    {showPaths.aStar && (
                      <polyline
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="2.4"
                        points={routingData.comparison.aStar.path
                          .map((p) => `${p.x * 36 + 18},${p.y * 36 + 18}`)
                          .join(" ")}
                      />
                    )}
                    {showPaths.thetaStar && (
                      <polyline
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="2.6"
                        strokeDasharray="5 3"
                        points={routingData.comparison.thetaStar.path
                          .map((p) => `${p.x * 36 + 18},${p.y * 36 + 18}`)
                          .join(" ")}
                      />
                    )}
                    {showPaths.smoothed && (
                      <polyline
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="3.0"
                        points={routingData.comparison.smoothed.catmullRomPath
                          .map((p) => `${p.x * 36 + 18},${p.y * 36 + 18}`)
                          .join(" ")}
                      />
                    )}
                  </>
                )}
              </svg>
            </div>
            <div className="w2-legend-inline" style={{ marginTop: 8 }}>
              <span>
                <i style={{ background: "#94a3b8" }} /> Dijkstra (
                {routingData.comparison.dijkstra.distanceKm} km)
              </span>
              <span>
                <i style={{ background: "#f59e0b" }} /> A* (
                {routingData.comparison.aStar.distanceKm} km)
              </span>
              <span>
                <i style={{ background: "#22d3ee" }} /> Theta* Any-Angle (
                {routingData.comparison.thetaStar.distanceKm} km)
              </span>
              <span>
                <i style={{ background: "#10b981" }} /> Smoothed Catmull-Rom (
                {routingData.comparison.smoothed.distanceKm} km)
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
