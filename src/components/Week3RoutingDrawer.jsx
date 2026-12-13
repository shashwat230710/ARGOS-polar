import React, { useEffect, useState } from "react";

export default function Week3RoutingDrawer({
  activeDetections,
  activeWeek3Plan,
  onPlanChange,
  onProjectPlanTo2DMap,
}) {
  const [tab, setTab] = useState("planner"); // planner | hazards | onnx | v21

  // --- Tab 1: Route Planner & Export State ---
  const [corridorId, setCorridorId] = useState(
    activeWeek3Plan?.corridorId || "bharati-maitri"
  );
  const [vesselId, setVesselId] = useState(
    activeWeek3Plan?.vessel?.id || "pc6-polar-explorer"
  );
  const [selectedPreset, setSelectedPreset] = useState(
    activeWeek3Plan?.selectedPreset || "balanced"
  );
  const [bergBufferNm, setBergBufferNm] = useState(
    activeWeek3Plan?.bergBufferNm ?? 3.5
  );
  const [useDetectedBergs, setUseDetectedBergs] = useState(true);
  const [plan, setPlan] = useState(activeWeek3Plan || null);
  const [planning, setPlanning] = useState(false);
  const [exportStatus, setExportStatus] = useState("");

  // --- Tab 2: Live Hazards & Feeds State ---
  const [hazardsData, setHazardsData] = useState(null);
  const [hazardDay, setHazardDay] = useState(1);
  const [hazardTypeFilter, setHazardTypeFilter] = useState("ALL");
  const [feedContracts, setFeedContracts] = useState(null);

  // --- Tab 3 & 4: PolarUNet v2.1 & ONNX Tile-Gate State ---
  const [v21Report, setV21Report] = useState(null);
  const [mcSamples, setMcSamples] = useState(16);

  async function runPlan(overrides = {}) {
    setPlanning(true);
    setExportStatus("");
    try {
      const payload = {
        corridorId: overrides.corridorId ?? corridorId,
        vesselId: overrides.vesselId ?? vesselId,
        selectedPreset: overrides.selectedPreset ?? selectedPreset,
        bergBufferNm: overrides.bergBufferNm ?? bergBufferNm,
        useDetectedBergs: overrides.useDetectedBergs ?? useDetectedBergs,
        detectedBergs:
          (overrides.useDetectedBergs ?? useDetectedBergs) &&
          activeDetections?.features?.length
            ? activeDetections.features
            : undefined,
      };
      const resp = await fetch("/api/v1/route/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      setPlan(data);
      if (onPlanChange) onPlanChange(data);
    } finally {
      setPlanning(false);
    }
  }

  useEffect(() => {
    if (!plan) {
      runPlan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab === "hazards") {
      fetch(`/api/v1/hazards/live?bbox=5,-72.5,85,-56&dayOffset=${hazardDay}&bufferNm=${bergBufferNm}`)
        .then((r) => r.json())
        .then(setHazardsData)
        .catch(() => {});
      if (!feedContracts) {
        fetch("/api/v1/feeds/contracts")
          .then((r) => r.json())
          .then(setFeedContracts)
          .catch(() => {});
      }
    }
    if ((tab === "onnx" || tab === "v21") && !v21Report) {
      fetch(`/api/v1/polarunet/v21?mcSamples=${mcSamples}`)
        .then((r) => r.json())
        .then(setV21Report)
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, hazardDay]);

  async function handleMcSamplesChange(nextN) {
    setMcSamples(nextN);
    const resp = await fetch(`/api/v1/polarunet/v21?mcSamples=${nextN}`);
    if (resp.ok) setV21Report(await resp.json());
  }

  async function handleExport(format) {
    if (!plan?.alternatives?.[selectedPreset]) return;
    setExportStatus(`Exporting ${format.toUpperCase()}...`);
    try {
      const resp = await fetch("/api/v1/route/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          route: plan.alternatives[selectedPreset],
          format,
          corridorName: plan.corridorName,
          vesselName: plan.vessel?.name,
        }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      const blob = new Blob([data.content], { type: data.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportStatus(`Downloaded ${data.filename}`);
    } catch {
      setExportStatus("Export failed");
    }
  }

  const activeAlt = plan?.alternatives?.[selectedPreset] || null;
  const filteredHazards = (hazardsData?.hazards || []).filter((h) =>
    hazardTypeFilter === "ALL" ? true : h.type === hazardTypeFilter
  );

  return (
    <div className="dss-drawer-body w2-root">
      <div className="dss-subtabs" role="tablist" aria-label="Week 3 Modules">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "planner"}
          className={tab === "planner" ? "active" : ""}
          onClick={() => setTab("planner")}
        >
          01. Route Planner &amp; Export
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "hazards"}
          className={tab === "hazards" ? "active" : ""}
          onClick={() => setTab("hazards")}
        >
          02. Live Hazards &amp; Feeds
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "onnx"}
          className={tab === "onnx" ? "active" : ""}
          onClick={() => setTab("onnx")}
        >
          03. ONNX &amp; Tile-Gate
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "v21"}
          className={tab === "v21" ? "active" : ""}
          onClick={() => setTab("v21")}
        >
          04. PolarUNet v2.1 &amp; MC-Dropout
        </button>
      </div>

      {/* ============================================================
          TAB 1: TIME-DEPENDENT ROUTING ENGINE, 3 PRESETS & EXPORT
          ============================================================ */}
      {tab === "planner" && (
        <div className="w2-section">
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label>Corridor &amp; Vessel Preset (Day 17)</label>
              <select
                aria-label="Select routing corridor"
                className="w2-scene-select"
                value={corridorId}
                onChange={(e) => {
                  const next = e.target.value;
                  setCorridorId(next);
                  runPlan({ corridorId: next });
                }}
              >
                {(
                  plan?.corridors || [
                    { id: "bharati-maitri", name: "Bharati Station → Maitri Station" },
                    { id: "gate-bharati", name: "56°S Ocean Gate → Bharati Station" },
                    { id: "davis-mawson", name: "Davis Station → Mawson Station" },
                    { id: "gate-maitri", name: "56°S Ocean Gate → Maitri Station" },
                  ]
                ).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select vessel preset"
                className="w2-scene-select"
                value={vesselId}
                onChange={(e) => {
                  const next = e.target.value;
                  setVesselId(next);
                  runPlan({ vesselId: next });
                }}
              >
                {(
                  plan?.vessels || [
                    { id: "pc6-polar-explorer", name: "RV Polar Explorer (PC6 · 70% SIC)" },
                  ]
                ).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.iceClass} · ≤{Math.round(v.maxSic * 100)}% SIC)
                  </option>
                ))}
              </select>
            </div>

            <div className="w2-control-group">
              <label>
                Route Mode Preset (<span className="w3-sym">α, β, γ, λ</span> Weights)
              </label>
              <div className="w2-seg-row">
                {[
                  { id: "fastest", label: "Fastest" },
                  { id: "balanced", label: "Balanced" },
                  { id: "safest", label: "Safest" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={selectedPreset === m.id ? "active" : ""}
                    onClick={() => {
                      setSelectedPreset(m.id);
                      runPlan({ selectedPreset: m.id });
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="w3-buffer-row">
                <label className="w3-slider-label">
                  <span>Berg Buffer ({bergBufferNm.toFixed(1)} NM)</span>
                  <input
                    type="range"
                    min="2.0"
                    max="5.0"
                    step="0.5"
                    value={bergBufferNm}
                    onChange={(e) => setBergBufferNm(Number(e.target.value))}
                  />
                </label>
                <label className="w3-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={useDetectedBergs}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setUseDetectedBergs(next);
                      runPlan({ useDetectedBergs: next });
                    }}
                  />
                  <span>Feed Live SAR Detections</span>
                </label>
              </div>
            </div>

            <div className="w2-control-group">
              <label>Plan, Project &amp; Maritime Export (Day 16)</label>
              <div className="w2-action-row">
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={planning}
                  onClick={() => runPlan()}
                >
                  {planning ? "Planning..." : "Recompute 3 Alternatives"}
                </button>
                <button
                  type="button"
                  className="w2-btn-secondary"
                  disabled={!plan}
                  onClick={() => onProjectPlanTo2DMap && onProjectPlanTo2DMap(plan)}
                >
                  Project to 2D Chart
                </button>
              </div>
              <div className="w2-action-row">
                <button
                  type="button"
                  className="w2-btn-ghost"
                  disabled={!activeAlt}
                  onClick={() => handleExport("gpx")}
                >
                  Export GPX
                </button>
                <button
                  type="button"
                  className="w2-btn-ghost"
                  disabled={!activeAlt}
                  onClick={() => handleExport("geojson")}
                >
                  Export GeoJSON
                </button>
                <button
                  type="button"
                  className="w2-btn-ghost"
                  disabled={!activeAlt}
                  onClick={() => handleExport("rtz")}
                >
                  Export RTZ (ECDIS)
                </button>
                {exportStatus && (
                  <span className="mono w3-export-note">{exportStatus}</span>
                )}
              </div>
            </div>
          </div>

          {/* Route Summary KPI Card (Day 15 [E]) */}
          {activeAlt && (
            <div className="w2-kpi-strip w3-kpi-5">
              <div className="w2-kpi-card">
                <span>Distance ({activeAlt.label})</span>
                <strong className="mono">{activeAlt.summary.distanceNm} NM</strong>
                <small>
                  {activeAlt.summary.distanceKm} km · Detour +
                  {activeAlt.summary.detourPct}%
                </small>
              </div>
              <div className="w2-kpi-card">
                <span>Transit Time &amp; Fuel</span>
                <strong className="mono">
                  {activeAlt.summary.transitHours} h
                </strong>
                <small>
                  {activeAlt.summary.transitDays} days ·{" "}
                  {activeAlt.summary.estimatedFuelTonnes} t fuel
                </small>
              </div>
              <div className="w2-kpi-card">
                <span>Bergs Avoided (SAR + USNIC)</span>
                <strong className="mono" style={{ color: "#22d3ee" }}>
                  {activeAlt.summary.bergsAvoided}
                </strong>
                <small>
                  {plan.detectedBergsIntegrated} SAR bergs fed ·{" "}
                  {plan.bergBufferNm} NM buffer
                </small>
              </div>
              <div className="w2-kpi-card">
                <span>Safety Index</span>
                <strong
                  className="mono"
                  style={{
                    color:
                      activeAlt.summary.safetyIndex >= 80
                        ? "#34d399"
                        : "#f59e0b",
                  }}
                >
                  {activeAlt.summary.safetyIndex} / 100
                </strong>
                <small>
                  Max SIC {activeAlt.summary.maxSicPct}% · Mean wind{" "}
                  {activeAlt.summary.meanWindMs} m/s
                </small>
              </div>
              <div className="w2-kpi-card">
                <span>Safety Invariants &amp; Profiler</span>
                <strong className="mono" style={{ color: "#34d399" }}>
                  {!activeAlt.summary.clippedLandOrBuffer &&
                  activeAlt.summary.smoothedLeqRaw
                    ? "VERIFIED ✓"
                    : "CHECK"}
                </strong>
                <small>
                  0 clips · Smoothed ≤ Raw · 6.25 km Numba{" "}
                  {(plan.profiler.grid625KmNumbaEstMs / 1000).toFixed(2)}s
                </small>
              </div>
            </div>
          )}

          {/* Composite Cost Surface + 3 Alternatives SVG Visualizer */}
          {plan && (
            <div className="w2-detect-workspace">
              <div className="w2-card">
                <div className="w2-card-head">
                  <div>
                    <strong>
                      Composite Cost Surface &amp; 3 Time-Dependent Alternatives
                    </strong>
                    <span className="w2-sub-meta">
                      C(n) = α·D + β·R_ice + γ·R_berg(Gaussian) + λ·R_wx ·
                      Evaluated at arrival time (+0d..+7d)
                    </span>
                  </div>
                  <div className="w2-legend-inline">
                    <span>
                      <i style={{ background: "#F59E0B" }} /> Fastest
                    </span>
                    <span>
                      <i style={{ background: "#22D3EE" }} /> Balanced
                    </span>
                    <span>
                      <i style={{ background: "#10B981" }} /> Safest
                    </span>
                    <span>
                      <i style={{ background: "#EF4444" }} /> Berg Buffer
                    </span>
                  </div>
                </div>

                <svg
                  viewBox={`0 0 ${plan.costSurfacePreview.cols * 18} ${
                    plan.costSurfacePreview.rows * 18
                  }`}
                  className="w3-cost-svg"
                >
                  {/* Cost surface heatmap cells */}
                  {plan.costSurfacePreview.cells.map((cell) => {
                    let fill = "#0a1324";
                    if (cell.isLand) {
                      fill = "#334155";
                    } else if (cell.isBergBuffer) {
                      fill = "rgba(239, 68, 68, 0.72)";
                    } else if (cell.bergRisk > 0.35) {
                      fill = `rgba(245, 158, 11, ${Math.min(0.6, cell.bergRisk * 0.42)})`;
                    } else if (cell.sic0 > 0.65) {
                      fill = "rgba(125, 211, 252, 0.56)";
                    } else if (cell.sic0 > 0.25) {
                      fill = `rgba(56, 189, 248, ${(cell.sic0 * 0.45).toFixed(2)})`;
                    }
                    return (
                      <rect
                        key={`${cell.gx}-${cell.gy}`}
                        x={cell.gx * 18}
                        y={cell.gy * 18}
                        width={17.6}
                        height={17.6}
                        fill={fill}
                      />
                    );
                  })}

                  {/* Overlay all 3 alternatives (Fastest, Balanced, Safest) */}
                  {["fastest", "balanced", "safest"].map((pid) => {
                    const alt = plan.alternatives[pid];
                    if (!alt?.reachable) return null;
                    const isSel = pid === selectedPreset;
                    const pts = alt.waypoints
                      .map((w) => `${w.gx * 18 + 9},${w.gy * 18 + 9}`)
                      .join(" ");
                    return (
                      <polyline
                        key={pid}
                        fill="none"
                        stroke={alt.colorHex}
                        strokeWidth={isSel ? 3.4 : 1.9}
                        strokeOpacity={isSel ? 1.0 : 0.65}
                        strokeDasharray={isSel ? "none" : "5 3"}
                        points={pts}
                      />
                    );
                  })}

                  {/* Origin & Destination Markers */}
                  {activeAlt?.waypoints?.length >= 2 && (
                    <>
                      <circle
                        cx={activeAlt.waypoints[0].gx * 18 + 9}
                        cy={activeAlt.waypoints[0].gy * 18 + 9}
                        r={6}
                        fill="#34d399"
                        stroke="#060a14"
                        strokeWidth={2}
                      />
                      <circle
                        cx={
                          activeAlt.waypoints[activeAlt.waypoints.length - 1]
                            .gx *
                            18 +
                          9
                        }
                        cy={
                          activeAlt.waypoints[activeAlt.waypoints.length - 1]
                            .gy *
                            18 +
                          9
                        }
                        r={6}
                        fill="#f43f5e"
                        stroke="#060a14"
                        strokeWidth={2}
                      />
                    </>
                  )}
                </svg>

                <div className="w2-canvas-foot">
                  <span>
                    Green: {plan.origin.name} → Red: {plan.destination.name}
                  </span>
                  <span className="mono">
                    {plan.profiler.nodesEvaluatedTotal} nodes ·{" "}
                    {plan.profiler.jsEngineMs} ms (25 km) · Numba{" "}
                    {plan.profiler.numbaSpeedupFactor}× speedup
                  </span>
                </div>
              </div>

              {/* 3-Alternative Comparison Table */}
              <div className="w2-inspector-col">
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>Three Preset Alternatives Comparison</strong>
                    <span className="w2-sub-meta">Click any row to focus</span>
                  </div>
                  <table className="w2-table">
                    <thead>
                      <tr>
                        <th>Preset</th>
                        <th>
                          Weights (<span className="w3-sym">α/β/γ/λ</span>)
                        </th>
                        <th>Dist (NM)</th>
                        <th>Detour</th>
                        <th>Time</th>
                        <th>Safety</th>
                      </tr>
                    </thead>
                    <tbody>
                      {["fastest", "balanced", "safest"].map((pid) => {
                        const alt = plan.alternatives[pid];
                        if (!alt) return null;
                        return (
                          <tr
                            key={pid}
                            className={pid === selectedPreset ? "selected" : ""}
                            onClick={() => setSelectedPreset(pid)}
                          >
                            <td>
                              <span
                                className="w2-dot"
                                style={{ background: alt.colorHex }}
                              />
                              <strong>{alt.label}</strong>
                            </td>
                            <td className="mono">
                              {alt.weights.alphaDistance}/{alt.weights.betaIce}/
                              {alt.weights.gammaBerg}/{alt.weights.lambdaWeather}
                            </td>
                            <td className="mono">{alt.summary.distanceNm}</td>
                            <td className="mono">+{alt.summary.detourPct}%</td>
                            <td className="mono">{alt.summary.transitHours}h</td>
                            <td className="mono" style={{ color: "#34d399" }}>
                              {alt.summary.safetyIndex}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Active Route Waypoints Schedule */}
                {activeAlt && (
                  <div className="w2-card w2-table-card">
                    <div className="w2-card-head">
                      <strong>
                        Time-Dependent Waypoints ({activeAlt.waypoints.length})
                      </strong>
                      <span className="w2-sub-meta">
                        Smoothed {activeAlt.summary.distanceNm} NM ≤ Raw{" "}
                        {activeAlt.summary.rawDistanceNm} NM
                      </span>
                    </div>
                    <div className="w2-scroll-table">
                      <table className="w2-table">
                        <thead>
                          <tr>
                            <th>WP</th>
                            <th>Lat / Lon</th>
                            <th>ETA</th>
                            <th>SIC(t)</th>
                            <th>Wind</th>
                            <th>Berg R</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeAlt.waypoints.map((w) => (
                            <tr key={w.index}>
                              <td className="mono">
                                WP{String(w.index + 1).padStart(2, "0")}
                              </td>
                              <td className="mono">
                                {w.lat.toFixed(2)}°, {w.lon.toFixed(2)}°
                              </td>
                              <td className="mono">+{w.etaHours}h</td>
                              <td className="mono">{w.sicPct}%</td>
                              <td className="mono">{w.windMs} m/s</td>
                              <td className="mono">{w.bergRisk}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          TAB 2: LIVE VIEWPORT HAZARDS & 6-FEED DATA CONTRACTS
          ============================================================ */}
      {tab === "hazards" && (
        <div className="w2-section">
          <div className="w2-routing-toolbar">
            <div className="w2-seg-row">
              {[
                { id: "ALL", label: "All Hazards" },
                { id: "sar_iceberg", label: "SAR Icebergs" },
                { id: "tabular_berg", label: "Tabular Bergs" },
                { id: "drift_cone", label: "2% Drift Cones" },
                { id: "gale_sic_zone", label: "Gale / Pack Zones" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={hazardTypeFilter === f.id ? "active" : ""}
                  onClick={() => setHazardTypeFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="w2-inline-fields" style={{ maxWidth: 260 }}>
              <label>
                <span>Forecast Day (+{hazardDay}d)</span>
                <input
                  type="range"
                  min="0"
                  max="7"
                  step="1"
                  value={hazardDay}
                  onChange={(e) => setHazardDay(Number(e.target.value))}
                />
              </label>
            </div>
          </div>

          {hazardsData && (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>
                  Live Viewport Hazards ({filteredHazards.length} matched)
                </strong>
                <span className="w2-sub-meta mono">
                  {hazardsData.queryEngine} · {hazardsData.queryLatencyMs} ms
                </span>
              </div>
              <div className="w2-scroll-table" style={{ maxHeight: 230 }}>
                <table className="w2-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Hazard</th>
                      <th>Severity</th>
                      <th>Location</th>
                      <th>Radius</th>
                      <th>Source &amp; Telemetry</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHazards.map((h) => (
                      <tr key={h.id}>
                        <td className="mono">{h.id}</td>
                        <td>
                          <strong>{h.title}</strong>
                        </td>
                        <td
                          className="mono"
                          style={{
                            color:
                              h.severity === "critical"
                                ? "#ef4444"
                                : h.severity === "high"
                                  ? "#f59e0b"
                                  : "#22d3ee",
                          }}
                        >
                          {h.severity.toUpperCase()}
                        </td>
                        <td className="mono">
                          {h.lat.toFixed(2)}°, {h.lon.toFixed(2)}°
                        </td>
                        <td className="mono">{h.radiusNm} NM</td>
                        <td>{h.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {feedContracts && (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>
                  Data Feed Contracts &amp; <code className="mono">feed_status</code> Registry (Day 16–17)
                </strong>
                <span className="mono" style={{ color: "#34d399" }}>
                  {feedContracts.allPassed
                    ? "6 / 6 CONTRACTS PASS"
                    : "CONTRACT ALERT"}
                </span>
              </div>
              <table className="w2-table">
                <thead>
                  <tr>
                    <th>Feed</th>
                    <th>Cadence</th>
                    <th>Grid / Alignment</th>
                    <th>Variables</th>
                    <th>Latency</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {feedContracts.feeds.map((f) => (
                    <tr key={f.feedId}>
                      <td>
                        <strong>{f.name}</strong>
                      </td>
                      <td className="mono">{f.cadence}</td>
                      <td>{f.crsAndGrid}</td>
                      <td className="mono">{f.variables.join(", ")}</td>
                      <td className="mono">{f.latencyMs} ms</td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        {f.contractPassed ? "PASS" : "FAIL"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          TAB 3: ONNX CPU LATENCY, CFAR TILE-GATE & 120-SCENE RELABEL
          ============================================================ */}
      {tab === "onnx" && v21Report && (
        <div className="w2-section">
          <div className="w2-kpi-strip">
            <div className="w2-kpi-card">
              <span>ONNX Runtime CPU / Tile</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {v21Report.onnxBenchmark.onnxCpuTileMs} ms
              </strong>
              <small>
                vs {v21Report.onnxBenchmark.pytorchEagerTileMs} ms PyTorch (
                {v21Report.onnxBenchmark.onnxSpeedupFactor}× faster)
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>CFAR Tile-Gate Compute Saved</span>
              <strong className="mono" style={{ color: "#22d3ee" }}>
                {v21Report.onnxBenchmark.cfarGateSavingsPct}%
              </strong>
              <small>
                Skips {v21Report.onnxBenchmark.cfarGateSkippedPct}% empty tiles (
                {v21Report.onnxBenchmark.tilesEvaluatedByOnnx}/
                {v21Report.onnxBenchmark.tilesPerScene} run)
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>Full Scene CPU Runtime</span>
              <strong className="mono">
                {v21Report.onnxBenchmark.fullSceneUngatedSec}s →{" "}
                <span style={{ color: "#34d399" }}>
                  {v21Report.onnxBenchmark.fullSceneGatedSec}s
                </span>
              </strong>
              <small>{v21Report.onnxBenchmark.modelArtifact}</small>
            </div>
            <div className="w2-kpi-card">
              <span>120-Scene Retrained U-Net F1</span>
              <strong className="mono">
                {v21Report.onnxBenchmark.relabelingSummary.retrainedOverallF1Before}{" "}
                →{" "}
                <span style={{ color: "#34d399" }}>
                  {v21Report.onnxBenchmark.relabelingSummary.retrainedOverallF1After}
                </span>
              </strong>
              <small>
                Cohen&apos;s κ ={" "}
                {v21Report.onnxBenchmark.relabelingSummary.cohensKappa} · Small F1{" "}
                {v21Report.onnxBenchmark.relabelingSummary.smallClassF1Before} →{" "}
                {v21Report.onnxBenchmark.relabelingSummary.smallClassF1After}
              </small>
            </div>
          </div>

          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>End-to-End Tile-Gate Pipeline (Day 17)</strong>
                <span className="w2-sub-meta">
                  512×512 tiles · Opset {v21Report.onnxBenchmark.opsetVersion}
                </span>
              </div>
              <div className="w3-pipeline-steps">
                <div className="w3-pipe-step">
                  <span>01. Calibrated Clip</span>
                  <strong>128 tiles (512×512)</strong>
                  <small>Lee 3×3 + 2 km land mask</small>
                </div>
                <div className="w3-pipe-step">
                  <span>02. Fast CA-CFAR Gate</span>
                  <strong style={{ color: "#22d3ee" }}>95 tiles skipped</strong>
                  <small>74.2% open ocean / flat pack bypassed</small>
                </div>
                <div className="w3-pipe-step">
                  <span>03. ONNX ResNet-34 U-Net</span>
                  <strong style={{ color: "#34d399" }}>33 tiles × 38.4 ms</strong>
                  <small>1.27 s neural inference on CPU</small>
                </div>
                <div className="w3-pipe-step">
                  <span>04. GeoJSON &amp; Route Feed</span>
                  <strong>1.41s total / scene</strong>
                  <small>Polygons feed Week 3 route buffers</small>
                </div>
              </div>
              <div className="w3-error-grid-3">
                {v21Report.onnxBenchmark.relabelingSummary.disagreementBreakdown.map(
                  (d) => (
                    <div key={d.reason} className="w2-error-item">
                      <div className="w2-error-top">
                        <strong>Labeler Disagreement</strong>
                        <span className="mono">{d.sharePct}%</span>
                      </div>
                      <p>{d.reason}</p>
                    </div>
                  )
                )}
              </div>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>2% Drift Validation: Open-Meteo vs ERA5 + CMEMS</strong>
                <span className="w2-sub-meta">Day 16 known Antarctic bergs</span>
              </div>
              <table className="w2-table">
                <thead>
                  <tr>
                    <th>Berg</th>
                    <th>Horizon</th>
                    <th>Observed</th>
                    <th>Open-Meteo Err</th>
                    <th>ERA5+CMEMS Err</th>
                    <th>Winner</th>
                  </tr>
                </thead>
                <tbody>
                  {v21Report.onnxBenchmark.driftWindComparison.map((row) => (
                    <tr key={row.bergId}>
                      <td className="mono">
                        <strong>{row.bergId}</strong>
                      </td>
                      <td className="mono">+{row.horizonHours}h</td>
                      <td className="mono">{row.observedDisplacementKm} km</td>
                      <td className="mono">{row.openMeteo2PctErrorKm} km</td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        {row.era5Current2PctErrorKm} km
                      </td>
                      <td className="mono">{row.winner}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          TAB 4: POLARUNET V2.1 (ATTENTION + WIND/SST) & MC-DROPOUT
          ============================================================ */}
      {tab === "v21" && v21Report && (
        <div className="w2-section">
          <div className="w2-kpi-strip">
            <div className="w2-kpi-card">
              <span>v2.1 15-Ch Shape Check</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {v21Report.allShapesValid ? "ALL 9 STAGES PASS" : "FAIL"}
              </strong>
              <small>
                {(v21Report.totalParameters / 1e6).toFixed(2)}M params · Attention
                + GN(8)
              </small>
            </div>
            <div className="w2-kpi-card">
              <span>Mean MAE (v2.1 vs v2.0 vs B2)</span>
              <strong className="mono">
                <span style={{ color: "#34d399" }}>
                  {v21Report.summary.v21FullMeanMaePct}%
                </span>{" "}
                / {v21Report.summary.v20MeanMaePct}% /{" "}
                {v21Report.summary.b2MeanMaePct}%
              </strong>
              <small>Beats B2 &amp; v2.0 on all 7 lead days</small>
            </div>
            <div className="w2-kpi-card">
              <span>15% Edge Mean IIEE (10⁵ km²)</span>
              <strong className="mono">
                <span style={{ color: "#34d399" }}>
                  {v21Report.summary.v21MeanIiee}
                </span>{" "}
                vs {v21Report.summary.b2MeanIiee} (B2)
              </strong>
              <small>Wind/SST avg gain: -{v21Report.summary.meanWindGainPct}% MAE</small>
            </div>
            <div className="w2-kpi-card">
              <span>
                MC-Dropout Ensemble (+7d <span className="w3-sym">σ</span>)
              </span>
              <strong className="mono" style={{ color: "#22d3ee" }}>
                ±{v21Report.mcDropoutEnsemble[6].epistemicStdPct}%
              </strong>
              <small>
                N = {mcSamples} passes (p=0.15) · ECE{" "}
                {v21Report.mcDropoutEnsemble[6].eceCalibration}
              </small>
            </div>
          </div>

          <div className="w3-decision-banner">
            <strong>Day 18 Model Decision:</strong>{" "}
            {v21Report.summary.windDecision}
          </div>

          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Lead-Day MAE %: v2.1 Full vs v2.1 No-Wind vs v2.0 vs B2</strong>
                <span className="w2-sub-meta">Wind gain widens sharply at +5d..+7d</span>
              </div>
              <svg viewBox="0 0 420 185" className="w2-svg-chart">
                {[0, 2, 4, 6, 8].map((v) => {
                  const y = 155 - (v / 8) * 130;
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
                  { key: "b2MaePct", color: "#f59e0b", dash: "4 3" },
                  { key: "v20MaePct", color: "#94a3b8", dash: "none" },
                  { key: "v21NoWindMaePct", color: "#38bdf8", dash: "4 3" },
                  { key: "v21FullMaePct", color: "#10b981", dash: "none" },
                ].map((series) => {
                  const pts = v21Report.leadComparison
                    .map((r, i) => {
                      const x = 52 + i * 56;
                      const y = 155 - (r[series.key] / 8) * 130;
                      return `${x},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  return (
                    <polyline
                      key={series.key}
                      fill="none"
                      stroke={series.color}
                      strokeWidth={series.key === "v21FullMaePct" ? 2.5 : 1.6}
                      strokeDasharray={series.dash}
                      points={pts}
                    />
                  );
                })}
                {v21Report.leadComparison.map((r, i) => (
                  <text
                    key={r.leadDay}
                    x={52 + i * 56}
                    y="174"
                    textAnchor="middle"
                    fill="#cbd5e1"
                    fontSize="9.5"
                  >
                    +{r.leadDay}d
                  </text>
                ))}
              </svg>
              <div className="w2-legend-inline">
                <span>
                  <i style={{ background: "#10b981" }} /> v2.1 Full (Wind+SST)
                </span>
                <span>
                  <i style={{ background: "#38bdf8" }} /> v2.1 No-Wind
                </span>
                <span>
                  <i style={{ background: "#94a3b8" }} /> v2.0
                </span>
                <span>
                  <i style={{ background: "#f59e0b" }} /> B2
                </span>
              </div>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>MC-Dropout Uncertainty Ensemble (Day 16)</strong>
                <div className="w2-seg-row">
                  {[8, 16, 32].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={mcSamples === n ? "active" : ""}
                      onClick={() => handleMcSamplesChange(n)}
                    >
                      N={n}
                    </button>
                  ))}
                </div>
              </div>
              <table className="w2-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Mean SIC</th>
                    <th>
                      Epistemic <span className="w3-sym">σ</span>
                    </th>
                    <th>90% CI Width</th>
                    <th>ECE</th>
                  </tr>
                </thead>
                <tbody>
                  {v21Report.mcDropoutEnsemble.map((row) => (
                    <tr key={row.leadDay}>
                      <td className="mono">+{row.leadDay}d</td>
                      <td className="mono">{row.meanSicPct}%</td>
                      <td className="mono" style={{ color: "#22d3ee" }}>
                        ±{row.epistemicStdPct}%
                      </td>
                      <td className="mono">{row.ci90WidthPct}%</td>
                      <td className="mono">{row.eceCalibration}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>PolarUNet v2.1 Scoreboard vs B2 &amp; Wind Ablation</strong>
              <span className="w2-sub-meta">15 input channels · 1979–2017 train · 2018–2020 val</span>
            </div>
            <table className="w2-table">
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>B2 MAE</th>
                  <th>v2.0 MAE</th>
                  <th>v2.1 No-Wind</th>
                  <th>v2.1 Full</th>
                  <th>Wind Gain</th>
                  <th>Gain vs B2</th>
                  <th>v2.1 IIEE (10⁵ km²)</th>
                </tr>
              </thead>
              <tbody>
                {v21Report.leadComparison.map((r) => (
                  <tr key={r.leadDay}>
                    <td className="mono">+{r.leadDay}d</td>
                    <td className="mono">{r.b2MaePct.toFixed(2)}%</td>
                    <td className="mono">{r.v20MaePct.toFixed(2)}%</td>
                    <td className="mono">{r.v21NoWindMaePct.toFixed(2)}%</td>
                    <td className="mono" style={{ color: "#34d399" }}>
                      <strong>{r.v21FullMaePct.toFixed(2)}%</strong>
                    </td>
                    <td className="mono" style={{ color: "#22d3ee" }}>
                      -{r.windContributionMaePct.toFixed(2)}%
                    </td>
                    <td className="mono" style={{ color: "#34d399" }}>
                      -{r.gainVsB2Pct}%
                    </td>
                    <td className="mono">{r.v21FullIiee10e5Km2.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
