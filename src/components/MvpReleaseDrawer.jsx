import React, { useEffect, useRef, useState } from "react";
import { apiUrl } from "../api.js";

// Build a valid minimal 32x32 grayscale PNG in memory for one-click upload testing
function buildSampleSarPngBase64() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#0a1728";
  ctx.fillRect(0, 0, 64, 64);
  // Subtle sea-ice clutter + two bright iceberg backscatter returns
  ctx.fillStyle = "#1c3654";
  ctx.fillRect(0, 42, 64, 22);
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(20, 22, 4, 0, Math.PI * 2);
  ctx.arc(44, 30, 3, 0, Math.PI * 2);
  ctx.fill();
  return canvas.toDataURL("image/png");
}

export default function MvpReleaseDrawer({
  onLoadDemoScene,
  onProjectRoutePlan,
}) {
  const [tab, setTab] = useState("sandbox"); // sandbox | comparison | calibration | ops

  // --- Tab 1: Sandbox, Cached Demo Scenes, SSE Jobs & Custom SAR Patch Upload ---
  const [sandboxMode, setSandboxMode] = useState("cached"); // cached | live
  const [demoScenes, setDemoScenes] = useState([]);
  const [loadingDemos, setLoadingDemos] = useState(true);
  const [demoError, setDemoError] = useState("");

  // SSE Async Detection Job state
  const [sseSceneId, setSseSceneId] = useState("ANT-01");
  const [sseJob, setSseJob] = useState(null); // { jobId, pct, stage, running, error, result }
  const eventSourceRef = useRef(null);

  // Custom SAR Patch Upload state
  const [uploadRegime, setUploadRegime] = useState("marginal_ice_zone");
  const [uploadDetector, setUploadDetector] = useState("unet_resnet34");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadResult, setUploadResult] = useState(null);

  // --- Tab 2: Direct vs ARGOS, Lindqvist Fuel Proxy & 0-100 Risk Score ---
  const [corridorId, setCorridorId] = useState("capetown-bharati");
  const [vesselId, setVesselId] = useState("pc6-polar-explorer");
  const [preset, setPreset] = useState("balanced");
  const [planData, setPlanData] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState("");

  // --- Tab 3 & 4: Calibration, Model Cards, API Status & OpenAPI ---
  const [releaseReport, setReleaseReport] = useState(null);
  const [statusReport, setStatusReport] = useState(null);
  const [simulateStale, setSimulateStale] = useState(false);
  const [openApiPreview, setOpenApiPreview] = useState(null);
  const [showOpenApi, setShowOpenApi] = useState(false);

  // Cleanup SSE stream on unmount
  useEffect(() => {
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, []);

  // Load Demo Scenes, Release Report, and Status on mount
  useEffect(() => {
    let active = true;
    async function boot() {
      setLoadingDemos(true);
      setDemoError("");
      try {
        const [demosRes, relRes, statRes] = await Promise.all([
          fetch(apiUrl("/api/v1/demo/scenes")).then((r) => r.json()),
          fetch(apiUrl("/api/v1/mvp/release")).then((r) => r.json()),
          fetch(apiUrl("/api/v1/status")).then((r) => r.json()),
        ]);
        if (!active) return;
        setDemoScenes(demosRes.scenes || []);
        setReleaseReport(relRes);
        setStatusReport(statRes);
      } catch (err) {
        if (active) setDemoError(err.message || "Failed to load MVP datasets.");
      } finally {
        if (active) setLoadingDemos(false);
      }
    }
    boot();
    return () => {
      active = false;
    };
  }, []);

  // Load Direct vs ARGOS plan whenever Tab 2 opens or corridor/vessel/preset changes
  async function fetchComparisonPlan(overrides = {}) {
    const cid = overrides.corridorId ?? corridorId;
    const vid = overrides.vesselId ?? vesselId;
    const pre = overrides.preset ?? preset;
    setPlanLoading(true);
    setPlanError("");
    try {
      const resp = await fetch(apiUrl("/api/v1/route/plan"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          corridorId: cid,
          vesselId: vid,
          selectedPreset: pre,
          bergBufferNm: 3.5,
          useDetectedBergs: true,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setPlanError(
          `${json.error?.code || "ERROR"} (${resp.status}): ${json.error?.message || "Route unavailable"}`
        );
        return;
      }
      setPlanData(json);
    } catch (err) {
      setPlanError(err.message || "Failed to compute Direct vs ARGOS comparison.");
    } finally {
      setPlanLoading(false);
    }
  }

  useEffect(() => {
    if (tab === "comparison" && !planData && !planLoading) {
      fetchComparisonPlan();
    }
  }, [tab]);

  // Refresh status report when staleness toggle changes
  async function refreshStatus(nextStale = simulateStale) {
    try {
      const resp = await fetch(
        apiUrl(`/api/v1/status${nextStale ? "?simulateStale=1" : ""}`)
      );
      if (resp.ok) {
        setStatusReport(await resp.json());
      }
    } catch {
      // Ignore transient probe errors
    }
  }

  // Run Async SSE Detection Job
  async function startAsyncDetectionJob() {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setSseJob({
      jobId: null,
      pct: 5,
      stage: "Submitting async SAR detection job...",
      running: true,
      error: "",
      result: null,
    });
    try {
      const resp = await fetch(apiUrl("/api/v1/detect/jobs"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sceneId: sseSceneId,
          detectorMode: "unet_resnet34",
          channel: "dual",
          horizonHours: 72,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setSseJob((prev) => ({
          ...prev,
          running: false,
          error: data.error?.message || "Failed to enqueue job",
        }));
        return;
      }

      const es = new EventSource(apiUrl(data.streamUrl));
      eventSourceRef.current = es;
      es.addEventListener("progress", (ev) => {
        const msg = JSON.parse(ev.data);
        setSseJob((prev) => ({
          ...prev,
          jobId: data.jobId,
          pct: msg.pct,
          stage: msg.stage,
          running: true,
        }));
      });
      es.addEventListener("complete", (ev) => {
        const msg = JSON.parse(ev.data);
        setSseJob({
          jobId: data.jobId,
          pct: 100,
          stage: msg.stage,
          running: false,
          error: "",
          result: msg.result,
        });
        es.close();
        eventSourceRef.current = null;
      });
      es.onerror = () => {
        setSseJob((prev) =>
          prev?.pct === 100
            ? prev
            : { ...prev, running: false, error: "SSE progress stream interrupted." }
        );
        es.close();
        eventSourceRef.current = null;
      };
    } catch (err) {
      setSseJob((prev) => ({
        ...prev,
        running: false,
        error: err.message || "Unable to launch async job.",
      }));
    }
  }

  // Upload custom SAR patch (.png or .tif)
  async function submitSarPatch(filename, mimeType, base64Data) {
    setUploading(true);
    setUploadError("");
    try {
      const resp = await fetch(apiUrl("/api/v1/detect/upload"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename,
          mimeType,
          base64Data,
          iceRegime: uploadRegime,
          detectorMode: uploadDetector,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setUploadError(
          `${data.error?.code || "UPLOAD_ERROR"} (${resp.status}): ${data.error?.message || "Upload rejected"}`
        );
        setUploadResult(null);
        return;
      }
      setUploadResult(data);
    } catch (err) {
      setUploadError(err.message || "Patch upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function handleFileInputChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setUploadError("File exceeds the 10 MB upload limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      submitSarPatch(file.name, file.type || "image/png", String(reader.result || ""));
    };
    reader.readAsDataURL(file);
  }

  async function toggleOpenApi() {
    if (showOpenApi) {
      setShowOpenApi(false);
      return;
    }
    if (!openApiPreview) {
      const resp = await fetch(apiUrl("/api/v1/openapi.json"));
      if (resp.ok) setOpenApiPreview(await resp.json());
    }
    setShowOpenApi(true);
  }

  const cmp = planData?.directVsArgos;

  return (
    <div className="dss-drawer-body w2-drawer-body">
      {/* Week 5 Day 27 [C]: Operational Disclaimer Banner */}
      <div className="mvp-disclaimer-banner" role="note">
        <strong>v1.0-mvp Research &amp; Decision-Support Notice:</strong>{" "}
        Sentinel-1 EW (40 m) iceberg detection degrades below ~120 m (growlers /
        brash ice) and 25 km sea-ice grids do not resolve local leads. Always
        verify with shipboard X-band radar, ECDIS, and official USNIC ice charts.
      </div>

      {/* Sub-navigation Tabs */}
      <div className="dss-subtabs w2-subtabs" role="tablist" aria-label="MVP Release & Sandbox Tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "sandbox"}
          className={tab === "sandbox" ? "active" : ""}
          onClick={() => setTab("sandbox")}
        >
          01. Sandbox &amp; SAR Upload
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "comparison"}
          className={tab === "comparison" ? "active" : ""}
          onClick={() => setTab("comparison")}
        >
          02. Direct vs ARGOS &amp; Fuel
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calibration"}
          className={tab === "calibration" ? "active" : ""}
          onClick={() => setTab("calibration")}
        >
          03. Calibration &amp; Model Cards
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ops"}
          className={tab === "ops" ? "active" : ""}
          onClick={() => {
            setTab("ops");
            refreshStatus(simulateStale);
          }}
        >
          04. API Status, Load &amp; Release
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: SANDBOX DEMO SCENES, SSE JOBS & CUSTOM SAR PATCH UPLOAD     */}
      {/* ================================================================= */}
      {tab === "sandbox" && (
        <div className="w2-section">
          {/* Sandbox Live vs Cached Switcher (Week 4 Day 22) */}
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label>Demo Execution Mode (Day 22 Switcher)</label>
              <div className="w2-seg-row">
                <button
                  type="button"
                  className={sandboxMode === "cached" ? "active" : ""}
                  onClick={() => setSandboxMode("cached")}
                >
                  Cached Demo Scenes (Instant)
                </button>
                <button
                  type="button"
                  className={sandboxMode === "live" ? "active" : ""}
                  onClick={() => setSandboxMode("live")}
                >
                  Live API + Async SSE Job
                </button>
              </div>
              <small className="mvp-hint">
                {sandboxMode === "cached"
                  ? "Zero-latency precomputed Antarctic & Arctic SAR scenes — resilient during slow network or satellite feed outages."
                  : "Streams real-time Server-Sent Events progress from POST /api/v1/detect/jobs -> /stream."}
              </small>
            </div>

            <div className="w2-control-group">
              <label>Async SAR Detection Pipeline (SSE Progress)</label>
              <div className="w2-action-row">
                <select
                  aria-label="Async Detection Scene"
                  value={sseSceneId}
                  onChange={(e) => setSseSceneId(e.target.value)}
                >
                  <option value="ANT-01">ANT-01 · Prydz Bay (Bharati)</option>
                  <option value="ANT-08">ANT-08 · Dronning Maud (Maitri)</option>
                  <option value="ANT-19">ANT-19 · Antarctic Peninsula</option>
                  <option value="ARC-01">ARC-01 · Fram Strait (Arctic)</option>
                </select>
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={sseJob?.running}
                  onClick={startAsyncDetectionJob}
                >
                  {sseJob?.running ? "Streaming..." : "Run Async SSE Job"}
                </button>
              </div>
              {sseJob && (
                <div className="mvp-progress-box">
                  <div className="mvp-progress-track">
                    <div
                      className="mvp-progress-fill"
                      style={{ width: `${sseJob.pct}%` }}
                    />
                  </div>
                  <div className="mvp-progress-meta">
                    <span>{sseJob.stage}</span>
                    <strong className="mono">{sseJob.pct}%</strong>
                  </div>
                  {sseJob.error && <div className="mvp-error-inline">{sseJob.error}</div>}
                </div>
              )}
            </div>

            <div className="w2-control-group">
              <label>Upload Custom SAR Patch (.png / .tif ≤ 10 MB)</label>
              <div className="w2-action-row">
                <select
                  aria-label="Ice Regime Threshold"
                  value={uploadRegime}
                  onChange={(e) => setUploadRegime(e.target.value)}
                >
                  <option value="open_ocean">Open Ocean (0–15% SIC)</option>
                  <option value="marginal_ice_zone">Marginal Ice Zone (15–55%)</option>
                  <option value="pack_ice">Pack Ice (55–85% SIC)</option>
                  <option value="fast_ice">Fast Ice / Shelf (85–100%)</option>
                </select>
                <select
                  aria-label="Patch Detector Mode"
                  value={uploadDetector}
                  onChange={(e) => setUploadDetector(e.target.value)}
                >
                  <option value="unet_resnet34">ONNX ResNet-34 U-Net</option>
                  <option value="cfar">CA-CFAR Fast Gate</option>
                </select>
              </div>
              <div className="w2-action-row">
                <label className="w2-btn-secondary mvp-file-btn">
                  Choose .PNG / .TIF
                  <input
                    type="file"
                    accept=".png,.tif,.tiff,image/png,image/tiff"
                    onChange={handleFileInputChange}
                    style={{ display: "none" }}
                  />
                </label>
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={uploading}
                  onClick={() =>
                    submitSarPatch(
                      "sentinel1_prydz_sample.png",
                      "image/png",
                      buildSampleSarPngBase64()
                    )
                  }
                >
                  {uploading ? "Analyzing..." : "Test Sample SAR Patch"}
                </button>
              </div>
              {uploadError && <div className="mvp-error-inline">{uploadError}</div>}
            </div>
          </div>

          {/* Custom SAR Patch Upload Result: Backscatter Signature Chart + Plain-Language Detections */}
          {uploadResult && (
            <div className="w2-charts-row">
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>
                    Uploaded Patch Backscatter Signature ({uploadResult.sanitizedFilename})
                  </strong>
                  <span className="mono" style={{ color: "#34d399" }}>
                    {uploadResult.detectedFormat} · {(uploadResult.sizeBytes / 1024).toFixed(1)} KB ·{" "}
                    {uploadResult.processingMs} ms
                  </span>
                </div>
                <svg
                  viewBox="0 0 360 150"
                  className="w3-cost-svg"
                  role="img"
                  aria-label="SAR Backscatter Signature Histogram"
                >
                  {uploadResult.backscatterHistogram.map((b, idx) => {
                    const x = 28 + idx * 54;
                    const oceanH = (b.oceanPct / 42) * 95;
                    const targetH = (b.targetPct / 42) * 95;
                    return (
                      <g key={b.binDb}>
                        <rect
                          x={x}
                          y={116 - oceanH}
                          width={17}
                          height={oceanH}
                          fill="#38bdf8"
                          fillOpacity="0.65"
                          rx="2"
                        />
                        <rect
                          x={x + 19}
                          y={116 - targetH}
                          width={17}
                          height={targetH}
                          fill="#f59e0b"
                          fillOpacity="0.88"
                          rx="2"
                        />
                        <text
                          x={x + 18}
                          y={132}
                          textAnchor="middle"
                          fill="#94a3b8"
                          fontSize="9"
                          fontFamily="monospace"
                        >
                          {b.binDb}
                        </text>
                      </g>
                    );
                  })}
                  <text x="12" y="14" fill="#38bdf8" fontSize="9.5" fontFamily="monospace">
                    ■ Ocean / Sea-Ice Background
                  </text>
                  <text x="192" y="14" fill="#f59e0b" fontSize="9.5" fontFamily="monospace">
                    ■ Iceberg Target Return
                  </text>
                </svg>
              </div>

              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>Plain-Language Iceberg Detections ({uploadResult.detections.length})</strong>
                  <span className="w2-sub-meta">Regime: {uploadResult.iceRegime.replace(/_/g, " ")}</span>
                </div>
                <div className="w2-table-scroll">
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Size</th>
                        <th>HH / HV</th>
                        <th>Confidence &amp; Assessment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uploadResult.detections.map((d) => (
                        <tr key={d.id}>
                          <td className="mono">{d.id}</td>
                          <td className="mono" style={{ color: d.colorHex }}>
                            {d.lengthM} m
                          </td>
                          <td className="mono">
                            {d.peakHhDb} / {d.peakHvDb} dB
                          </td>
                          <td>{d.plainLanguage}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4 Precomputed Cached Demo Scenes Grid */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>4 Precomputed Cached Demo Scenes (3 Antarctic · 1 Arctic)</strong>
              <span className="w2-sub-meta">GET /api/v1/demo/scenes · X-Cache: HIT</span>
            </div>
            {loadingDemos && <p className="mvp-empty">Loading cached demo scenes...</p>}
            {demoError && <div className="mvp-error-inline">{demoError}</div>}
            {!loadingDemos && !demoError && (
              <div className="mvp-demo-grid">
                {demoScenes.map((scene) => (
                  <div key={scene.id} className="mvp-demo-card">
                    <div className="mvp-demo-thumb-wrap">
                      <img
                        src={scene.sarOverlayPreviewSvgDataUri}
                        alt={`Cached SAR overlay for ${scene.title}`}
                        className="mvp-demo-thumb"
                      />
                      <span
                        className={`mvp-hemi-badge ${
                          scene.hemisphere === "Arctic" ? "arctic" : "antarctic"
                        }`}
                      >
                        {scene.hemisphere}
                      </span>
                    </div>
                    <div className="mvp-demo-body">
                      <strong>{scene.title}</strong>
                      <small>{scene.region}</small>
                      <p>{scene.detectionSummary.plainLanguageSummary}</p>
                      <div className="mvp-demo-foot">
                        <span className="mono">
                          {scene.detectionSummary.totalBergs} bergs ·{" "}
                          {scene.detectionSummary.meanConfidencePct}% conf
                        </span>
                        <button
                          type="button"
                          className="w2-btn-secondary"
                          onClick={() => onLoadDemoScene && onLoadDemoScene(scene)}
                        >
                          {scene.hemisphere === "Antarctic"
                            ? "Project to 2D Chart"
                            : "Load Arctic Scene"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: DIRECT VS ARGOS, LINDQVIST FUEL PROXY & 0-100 RISK SCORE    */}
      {/* ================================================================= */}
      {tab === "comparison" && (
        <div className="w2-section">
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label htmlFor="mvp-corridor-select">Antarctic Preset Corridor (Week 5 Day 26)</label>
              <select
                id="mvp-corridor-select"
                value={corridorId}
                onChange={(e) => {
                  setCorridorId(e.target.value);
                  fetchComparisonPlan({ corridorId: e.target.value });
                }}
              >
                <option value="capetown-bharati">Cape Town Gateway → Bharati Station</option>
                <option value="bharati-maitri">Bharati Station → Maitri Station</option>
                <option value="davis-mawson">Davis Station → Mawson Station</option>
                <option value="syowa-maitri">Syowa Station → Maitri Station</option>
                <option value="peninsula-drake">Drake Passage → Antarctic Peninsula</option>
                <option value="gate-bharati">56°S Ocean Gate → Bharati Station</option>
                <option value="gate-maitri">56°S Ocean Gate → Maitri Station</option>
              </select>
            </div>

            <div className="w2-control-group">
              <label>Vessel Class &amp; Route Mode</label>
              <div className="w2-action-row">
                <select
                  aria-label="Comparison Vessel"
                  value={vesselId}
                  onChange={(e) => {
                    setVesselId(e.target.value);
                    fetchComparisonPlan({ vesselId: e.target.value });
                  }}
                >
                  <option value="pc6-polar-explorer">PC6 Polar Explorer (≤70% SIC)</option>
                  <option value="pc5-agulhas-ii">PC5 Agulhas II (≤80% SIC)</option>
                  <option value="pc3-heavy-icebreaker">PC3 Heavy Icebreaker (≤95% SIC)</option>
                  <option value="1a-cargo-resupply">1A Ice-Class Cargo (≤45% SIC)</option>
                </select>
                <select
                  aria-label="Comparison Preset"
                  value={preset}
                  onChange={(e) => {
                    setPreset(e.target.value);
                    fetchComparisonPlan({ preset: e.target.value });
                  }}
                >
                  <option value="fastest">Fastest</option>
                  <option value="balanced">Balanced</option>
                  <option value="safest">Safest</option>
                </select>
              </div>
            </div>

            <div className="w2-control-group">
              <label>Map Projection &amp; Edge-Case Verification</label>
              <div className="w2-action-row">
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={!planData || planLoading}
                  onClick={() => onProjectRoutePlan && onProjectRoutePlan(planData)}
                >
                  Project to 2D Chart
                </button>
                <button
                  type="button"
                  className="w2-btn-secondary"
                  disabled={planLoading}
                  onClick={() => fetchComparisonPlan({ corridorId: "blocked-ice-shelf" })}
                >
                  Test Blocked Ice-Shelf (422)
                </button>
              </div>
            </div>
          </div>

          {planError && (
            <div className="mvp-blocked-alert" role="alert">
              <strong>Navigable Route Blocked / Validation Guard:</strong> {planError}
            </div>
          )}

          {planLoading && <p className="mvp-empty">Computing Direct vs ARGOS counterfactuals...</p>}

          {cmp && !planLoading && (
            <>
              {/* Counterfactual Delta KPI Strip */}
              <div className="w2-kpi-strip w3-kpi-5">
                <div className="w2-kpi-card">
                  <span>Counterfactual Time Saved</span>
                  <strong className="mono" style={{ color: "#34d399" }}>
                    {cmp.counterfactualDeltas.timeSavedHours >= 0 ? "+" : ""}
                    {cmp.counterfactualDeltas.timeSavedHours} h
                  </strong>
                  <small>vs direct geodesic track</small>
                </div>
                <div className="w2-kpi-card">
                  <span>Heavy-Ice Exposure Avoided</span>
                  <strong className="mono" style={{ color: "#22d3ee" }}>
                    {cmp.counterfactualDeltas.heavyIceHoursAvoided} h
                  </strong>
                  <small>≥60% pack-ice hours cleared</small>
                </div>
                <div className="w2-kpi-card">
                  <span>Risk Score Reduction</span>
                  <strong className="mono" style={{ color: "#34d399" }}>
                    −{cmp.counterfactualDeltas.riskPointsReduced} pts
                  </strong>
                  <small>
                    {cmp.directRoute.riskScore.score} → {cmp.argosRoute.riskScore.score} / 100
                  </small>
                </div>
                <div className="w2-kpi-card">
                  <span>Bergs Cleared (3.5 NM)</span>
                  <strong className="mono">{cmp.counterfactualDeltas.bergsCleared}</strong>
                  <small>Zero buffer clips verified</small>
                </div>
                <div className="w2-kpi-card">
                  <span>Fuel Proxy v0 Delta</span>
                  <strong className="mono" style={{ color: "#f59e0b" }}>
                    {cmp.counterfactualDeltas.fuelProxySavedTonnes >= 0 ? "−" : "+"}
                    {Math.abs(cmp.counterfactualDeltas.fuelProxySavedTonnes)} t
                  </strong>
                  <small>Lindqvist ice-resistance proxy</small>
                </div>
              </div>

              {/* Side-by-Side Direct vs ARGOS Comparison Cards */}
              <div className="w2-charts-row">
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>Direct Geodesic vs ARGOS Route Comparison</strong>
                    <span className="mono" style={{ color: "#22d3ee" }}>
                      Cache: {planData.cacheStatus || "MISS"}
                    </span>
                  </div>
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>Metric</th>
                        <th>Direct Route</th>
                        <th>{cmp.argosRoute.label}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Distance</td>
                        <td className="mono">{cmp.directRoute.distanceNm} NM</td>
                        <td className="mono">
                          {cmp.argosRoute.distanceNm} NM (+{cmp.argosRoute.detourPct}%)
                        </td>
                      </tr>
                      <tr>
                        <td>Estimated Transit Time</td>
                        <td className="mono">{cmp.directRoute.estimatedTransitHours} h</td>
                        <td className="mono" style={{ color: "#34d399" }}>
                          {cmp.argosRoute.estimatedTransitHours} h
                        </td>
                      </tr>
                      <tr>
                        <td>Max Sea-Ice Concentration</td>
                        <td className="mono" style={{ color: "#f87171" }}>
                          {cmp.directRoute.maxSicPct}% SIC
                        </td>
                        <td className="mono" style={{ color: "#34d399" }}>
                          {cmp.argosRoute.maxSicPct}% SIC
                        </td>
                      </tr>
                      <tr>
                        <td>Heavy-Ice Exposure (≥60% SIC)</td>
                        <td className="mono" style={{ color: "#f87171" }}>
                          {cmp.directRoute.heavyIceExposureHours} h
                        </td>
                        <td className="mono" style={{ color: "#34d399" }}>
                          {cmp.argosRoute.heavyIceExposureHours} h
                        </td>
                      </tr>
                      <tr>
                        <td>Composite Risk Score (0–100)</td>
                        <td className="mono" style={{ color: "#f87171" }}>
                          {cmp.directRoute.riskScore.score} ({cmp.directRoute.riskScore.band})
                        </td>
                        <td className="mono" style={{ color: "#34d399" }}>
                          {cmp.argosRoute.riskScore.score} ({cmp.argosRoute.riskScore.band})
                        </td>
                      </tr>
                      <tr>
                        <td>Fuel Proxy v0 (Open + Ice)</td>
                        <td className="mono">
                          {cmp.directRoute.fuelProxy.totalFuelTonnes} t (
                          {cmp.directRoute.fuelProxy.iceResistanceFuelTonnes} t ice)
                        </td>
                        <td className="mono" style={{ color: "#22d3ee" }}>
                          {cmp.argosRoute.fuelProxy.totalFuelTonnes} t (
                          {cmp.argosRoute.fuelProxy.iceResistanceFuelTonnes} t ice)
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>0–100 Risk Score &amp; Lindqvist Fuel Proxy v0</strong>
                    <span className="mvp-proxy-badge">PROXY MODEL</span>
                  </div>
                  <p className="mvp-formula">{cmp.argosRoute.riskScore.formula}</p>
                  <div className="mvp-risk-bars">
                    {[
                      {
                        label: "Ice Risk (40%)",
                        val: cmp.argosRoute.riskScore.components.iceTerm,
                        color: "#38bdf8",
                      },
                      {
                        label: "Berg Proximity (30%)",
                        val: cmp.argosRoute.riskScore.components.bergTerm,
                        color: "#f59e0b",
                      },
                      {
                        label: "Weather / Wind (20%)",
                        val: cmp.argosRoute.riskScore.components.weatherTerm,
                        color: "#a78bfa",
                      },
                      {
                        label: "Forecast Uncertainty (10%)",
                        val: cmp.argosRoute.riskScore.components.uncertaintyTerm,
                        color: "#34d399",
                      },
                    ].map((row) => (
                      <div key={row.label} className="mvp-bar-row">
                        <span>{row.label}</span>
                        <div className="mvp-bar-track">
                          <div
                            className="mvp-bar-fill"
                            style={{ width: `${row.val}%`, background: row.color }}
                          />
                        </div>
                        <strong className="mono">{row.val}</strong>
                      </div>
                    ))}
                  </div>
                  <div className="mvp-proxy-box">
                    <strong>Lindqvist Fuel Proxy Breakdown ({planData.vessel?.name}):</strong>
                    <span>
                      Open-water Admiralty: {cmp.argosRoute.fuelProxy.openWaterFuelTonnes} t ·
                      Lindqvist ice term: {cmp.argosRoute.fuelProxy.iceResistanceFuelTonnes} t ·
                      Mean ice thickness proxy: {cmp.argosRoute.fuelProxy.meanIceThicknessM} m
                    </span>
                    <small>{cmp.argosRoute.fuelProxy.proxyDisclaimer}</small>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: CALIBRATION, TEMPORAL MODULE & MODEL CARDS V1               */}
      {/* ================================================================= */}
      {tab === "calibration" && releaseReport && (
        <div className="w2-section">
          <div className="w3-decision-banner">
            <strong>Week 4–5 Track B Decision ({releaseReport.temporalModuleEval.decision}):</strong>{" "}
            {releaseReport.temporalModuleEval.summary}
          </div>

          <div className="w2-charts-row">
            {/* Reliability Diagram SVG */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Calibration &amp; Reliability Diagram (5-Member Ensemble)</strong>
                <span className="mono" style={{ color: "#34d399" }}>
                  ECE {releaseReport.calibration.ece} · Brier {releaseReport.calibration.brierScore}
                </span>
              </div>
              <svg
                viewBox="0 0 360 190"
                className="w3-cost-svg"
                role="img"
                aria-label="Probability Calibration Reliability Diagram"
              >
                {/* Grid lines & ideal diagonal */}
                {[0.25, 0.5, 0.75, 1.0].map((v) => {
                  const y = 160 - v * 135;
                  return (
                    <g key={v}>
                      <line x1="40" y1={y} x2="340" y2={y} stroke="rgba(148,163,184,0.16)" />
                      <text x="32" y={y + 3} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                        {v.toFixed(2)}
                      </text>
                    </g>
                  );
                })}
                <line
                  x1="40"
                  y1="160"
                  x2="340"
                  y2="25"
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth="1.2"
                />
                {/* Observed frequency polyline */}
                <polyline
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="2.2"
                  points={releaseReport.calibration.reliabilityBins
                    .map((b) => `${40 + b.predictedProb * 300},${160 - b.observedFreq * 135}`)
                    .join(" ")}
                />
                {releaseReport.calibration.reliabilityBins.map((b) => (
                  <circle
                    key={b.binLabel}
                    cx={40 + b.predictedProb * 300}
                    cy={160 - b.observedFreq * 135}
                    r="3.5"
                    fill="#34d399"
                    stroke="#060a14"
                    strokeWidth="1"
                  />
                ))}
                <text x="190" y="180" textAnchor="middle" fill="#94a3b8" fontSize="9.5">
                  Predicted Iceberg / Ice-Edge Probability (T = {releaseReport.calibration.temperatureT})
                </text>
              </svg>
            </div>

            {/* Temporal Module Comparison Table */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Temporal Module Ablation (ConvLSTM vs 3D-Conv vs v2.1)</strong>
                <span className="w2-sub-meta">Days 20–23 Track B</span>
              </div>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Model Variant</th>
                    <th>Mean MAE</th>
                    <th>+7d MAE</th>
                    <th>CPU ms</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {releaseReport.temporalModuleEval.models.map((m) => (
                    <tr key={m.name}>
                      <td>
                        <strong>{m.name}</strong>
                        <div className="mvp-subcell">{m.architecture}</div>
                      </td>
                      <td className="mono">{m.meanMaePct}%</td>
                      <td className="mono">{m.day7MaePct}%</td>
                      <td className="mono">{m.cpuLatencyMs} ms</td>
                      <td
                        className="mono"
                        style={{
                          color:
                            m.status === "SHIPPED"
                              ? "#34d399"
                              : m.status === "NIGHTLY_BATCH"
                              ? "#22d3ee"
                              : "#94a3b8",
                        }}
                      >
                        {m.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Model Cards v1 (Detector + PolarUNet v2.1) */}
          <div className="w2-charts-row">
            {releaseReport.modelCards.map((card) => (
              <div key={card.id} className="w2-card">
                <div className="w2-card-head">
                  <strong>Model Card v1 · {card.name}</strong>
                </div>
                <p className="mvp-mc-line">
                  <strong>Task:</strong> {card.task}
                </p>
                <p className="mvp-mc-line">
                  <strong>Training Data:</strong> {card.trainingData}
                </p>
                <p className="mvp-mc-line">
                  <strong>Headline Metrics:</strong>{" "}
                  <span className="mono" style={{ color: "#22d3ee" }}>
                    {card.headlineMetrics}
                  </span>
                </p>
                <p className="mvp-mc-line">
                  <strong>Intended Use:</strong> {card.intendedUse}
                </p>
                <ul className="mvp-limit-list">
                  {card.limitations.map((lim) => (
                    <li key={lim}>{lim}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {/* Cost Parameters & Ice-Regime Thresholds Documentation */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Documented Cost Parameters &amp; Defaults (Day 23)</strong>
              <span className="w2-sub-meta">Composite C(n) = α·D + β·R_ice + γ·R_berg + λ·R_wx</span>
            </div>
            <table className="dss-table w2-compact-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Parameter</th>
                  <th>Fastest</th>
                  <th>Balanced</th>
                  <th>Safest</th>
                  <th>Operational Meaning</th>
                </tr>
              </thead>
              <tbody>
                {releaseReport.costParametersDoc.map((p) => (
                  <tr key={p.symbol}>
                    <td className="mono">{p.symbol}</td>
                    <td>{p.name}</td>
                    <td className="mono">{p.fastest}</td>
                    <td className="mono">{p.balanced}</td>
                    <td className="mono">{p.safest}</td>
                    <td>{p.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: API STATUS, STALENESS FALLBACK, K6 LOAD & OPENAPI 3.1       */}
      {/* ================================================================= */}
      {tab === "ops" && statusReport && releaseReport && (
        <div className="w2-section">
          <div className="w2-kpi-strip">
            <div className="w2-kpi-card">
              <span>Release Tag &amp; Health</span>
              <strong
                className="mono"
                style={{
                  color: statusReport.stalenessFallbackActive ? "#f59e0b" : "#34d399",
                }}
              >
                {statusReport.version} · {statusReport.stalenessFallbackActive ? "FALLBACK" : "HEALTHY"}
              </strong>
              <small>Uptime {statusReport.uptimeSec}s · Uncertainty ×{statusReport.uncertaintyMultiplier}</small>
            </div>
            <div className="w2-kpi-card">
              <span>Route Cache (Redis-LRU)</span>
              <strong className="mono" style={{ color: "#22d3ee" }}>
                {statusReport.cache.routes.hitRatePct}% HIT
              </strong>
              <small>
                {statusReport.cache.routes.entries}/{statusReport.cache.routes.maxEntries} entries (
                {statusReport.cache.routes.hits} hits / {statusReport.cache.routes.misses} misses)
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>Rate Limiter &amp; Upload Cap</span>
              <strong className="mono">
                {statusReport.rateLimiting.maxRequestsPerMinute} req/min
              </strong>
              <small>Max upload 10 MB · PNG/GeoTIFF magic-byte checked</small>
            </div>
            <div className="w2-kpi-card">
              <span>OpenAPI 3.1 &amp; Staleness Drill</span>
              <div className="w2-action-row" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className={simulateStale ? "w2-btn-primary" : "w2-btn-secondary"}
                  onClick={() => {
                    const next = !simulateStale;
                    setSimulateStale(next);
                    refreshStatus(next);
                  }}
                >
                  {simulateStale ? "Restore Live Feeds" : "Simulate Stale Feed"}
                </button>
                <button
                  type="button"
                  className="w2-btn-secondary"
                  onClick={toggleOpenApi}
                >
                  {showOpenApi ? "Hide OpenAPI" : "View OpenAPI 3.1"}
                </button>
              </div>
            </div>
          </div>

          {/* Live Feed Freshness & Staleness Fallback Table */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Live Feed Freshness &amp; Staleness Fallbacks (GET /api/v1/status)</strong>
              <span className="w2-sub-meta">Auto-widens epistemic σ by 1.35× when stale</span>
            </div>
            <table className="dss-table w2-compact-table">
              <thead>
                <tr>
                  <th>Feed</th>
                  <th>Age</th>
                  <th>SLA Limit</th>
                  <th>Status</th>
                  <th>Fallback Action</th>
                </tr>
              </thead>
              <tbody>
                {statusReport.feeds.map((f) => (
                  <tr key={f.id}>
                    <td><strong>{f.name}</strong></td>
                    <td className="mono">{f.ageHours} h</td>
                    <td className="mono">{f.maxAllowedAgeHours} h</td>
                    <td
                      className="mono"
                      style={{ color: f.status === "FRESH" ? "#34d399" : "#f59e0b" }}
                    >
                      {f.status}
                    </td>
                    <td>{f.fallbackAction}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* k6 Load Benchmarks & Backup Verification */}
          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>k6 Load-Test Benchmarks (Day 22)</strong>
                <span className="mono" style={{ color: "#34d399" }}>0.0% ERRORS</span>
              </div>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Endpoint</th>
                    <th>RPS</th>
                    <th>p50</th>
                    <th>p95</th>
                    <th>Budget</th>
                  </tr>
                </thead>
                <tbody>
                  {releaseReport.k6LoadTests.map((t) => (
                    <tr key={t.endpoint}>
                      <td>{t.endpoint}</td>
                      <td className="mono">{t.rps}</td>
                      <td className="mono">{t.p50Ms} ms</td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        {t.p95Ms} ms
                      </td>
                      <td className="mono">≤{t.budgetTargetMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>PostGIS &amp; Zarr Backup / Restore Verification (Day 22 &amp; 28)</strong>
              </div>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Schedule</th>
                    <th>RTO</th>
                    <th>Drill</th>
                  </tr>
                </thead>
                <tbody>
                  {releaseReport.backups.map((b) => (
                    <tr key={b.store}>
                      <td><strong>{b.store}</strong></td>
                      <td>{b.schedule}</td>
                      <td className="mono">{b.rtoMinutes} min</td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        {b.checksumVerified ? "VERIFIED" : "PENDING"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {showOpenApi && openApiPreview && (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>OpenAPI {openApiPreview.openapi} Specification (/api/v1/openapi.json)</strong>
                <span className="mono">{Object.keys(openApiPreview.paths || {}).length} endpoints</span>
              </div>
              <pre className="mvp-openapi-pre">
                {JSON.stringify(openApiPreview, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
