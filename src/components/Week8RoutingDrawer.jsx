import React, { useEffect, useState, useCallback, useMemo } from "react";
import { apiUrl } from "../api";
import { UI_TRANSLATIONS } from "../lib/i18n";

/**
 * ARGOS Week 8 (Days 43–48): Routing v2 Workbench Drawer
 * - Tab 1: 6.25 km Full-Res vs 25 km Preview Grid, 16-Neighbour Theta*, 24-Member Ensemble CVaR
 * - Tab 2: Daily Rolling Replans (Advance Day + Stability Penalty) & D* Lite Mid-Day Berg Updates
 * - Tab 3: Operational Constraints, Interactive No-Go Polygon Drawing Tool, Cape Town Wave Leg & Week 11 Hindcast Prototype
 */
export default function Week8RoutingDrawer({
  lang = "en",
  jwtToken = "",
  onProjectV2RouteToMap,
  onPlanUpdated,
}) {
  const t = UI_TRANSLATIONS[lang] || UI_TRANSLATIONS.en;
  const [tab, setTab] = useState("ensemble");

  // Planning inputs
  const [corridorId, setCorridorId] = useState("bharati_maitri");
  const [resolutionMode, setResolutionMode] = useState("full_6_25km");
  const [riskAppetite, setRiskAppetite] = useState(0.3);
  const [ensembleMembers, setEnsembleMembers] = useState(24);
  const [iceClass, setIceClass] = useState("PC6");
  const [forecastGateState, setForecastGateState] = useState("ML_ACTIVE");

  // Day 47 constraints
  const [escortMode, setEscortMode] = useState(false);
  const [escortSpeedFloorKmh, setEscortSpeedFloorKmh] = useState(14);
  const [includeCapeTownLeg, setIncludeCapeTownLeg] = useState(false);
  const [minTurnRadiusKm, setMinTurnRadiusKm] = useState(4.5);
  const [maxWaypoints, setMaxWaypoints] = useState(22);
  const [etaMinH, setEtaMinH] = useState(60);
  const [etaMaxH, setEtaMaxH] = useState(340);
  const [noGoPolygons, setNoGoPolygons] = useState([]);
  const [draftVertices, setDraftVertices] = useState([]);

  // Results
  const [plan, setPlan] = useState(null);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [jobNotice, setJobNotice] = useState(null);
  const [planError, setPlanError] = useState(null);

  // Rolling replan & D* Lite state
  const [dayIndex, setDayIndex] = useState(0);
  const [stabilityWeight, setStabilityWeight] = useState(0.35);
  const [replanHistory, setReplanHistory] = useState([]);
  const [dstarResult, setDstarResult] = useState(null);
  const [dstarLoading, setDstarLoading] = useState(false);

  // Week 11 hindcast harness prototype
  const [hindcastProto, setHindcastProto] = useState(null);

  const buildRequestPayload = useCallback(
    (overrides = {}) => ({
      corridorId: overrides.corridorId ?? corridorId,
      resolutionMode: overrides.resolutionMode ?? resolutionMode,
      riskAppetite: Number(overrides.riskAppetite ?? riskAppetite),
      ensembleMembers: Number(overrides.ensembleMembers ?? ensembleMembers),
      iceClass: overrides.iceClass ?? iceClass,
      forecastGateState: overrides.forecastGateState ?? forecastGateState,
      constraints: {
        escortMode: overrides.escortMode ?? escortMode,
        escortSpeedFloorKmh: Number(overrides.escortSpeedFloorKmh ?? escortSpeedFloorKmh),
        includeCapeTownLeg: overrides.includeCapeTownLeg ?? includeCapeTownLeg,
        minTurnRadiusKm: Number(overrides.minTurnRadiusKm ?? minTurnRadiusKm),
        maxWaypoints: Number(overrides.maxWaypoints ?? maxWaypoints),
        etaWindowHours: { min: Number(etaMinH), max: Number(etaMaxH) },
        noGoPolygons: overrides.noGoPolygons ?? noGoPolygons,
      },
    }),
    [
      corridorId,
      resolutionMode,
      riskAppetite,
      ensembleMembers,
      iceClass,
      forecastGateState,
      escortMode,
      escortSpeedFloorKmh,
      includeCapeTownLeg,
      minTurnRadiusKm,
      maxWaypoints,
      etaMinH,
      etaMaxH,
      noGoPolygons,
    ]
  );

  const runPlan = useCallback(
    async (overrides = {}) => {
      setLoadingPlan(true);
      setPlanError(null);
      try {
        const headers = { "Content-Type": "application/json" };
        if (jwtToken) headers.Authorization = `Bearer ${jwtToken}`;
        const res = await fetch(apiUrl("/api/v1/routing/v2/plan"), {
          method: "POST",
          headers,
          body: JSON.stringify(buildRequestPayload(overrides)),
        });
        const data = await res.json();
        if (!res.ok) {
          setPlanError(data?.error?.message || "Routing v2 request failed.");
          return;
        }
        setPlan(data);
        setDayIndex(0);
        setReplanHistory([]);
        setDstarResult(null);
        if (onPlanUpdated) onPlanUpdated(data);
      } catch {
        setPlanError("Network error contacting Routing v2 API.");
      } finally {
        setLoadingPlan(false);
      }
    },
    [buildRequestPayload, jwtToken, onPlanUpdated]
  );

  const runBackgroundJob = async () => {
    setJobNotice("Submitting 6.25 km async routing job...");
    try {
      const res = await fetch(apiUrl("/api/v1/routing/v2/jobs"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildRequestPayload({ resolutionMode: "full_6_25km" })),
      });
      const data = await res.json();
      if (res.ok && data.result) {
        setPlan(data.result);
        setJobNotice(`Job ${data.jobId} completed (${data.result.computeMs} ms on 6.25 km grid).`);
      } else {
        setJobNotice("Async routing job failed.");
      }
    } catch {
      setJobNotice("Network error submitting background job.");
    }
  };

  const handleAdvanceDay = async () => {
    if (!plan) return;
    const nextDay = dayIndex + 1;
    const latestWps =
      replanHistory.length > 0
        ? replanHistory[0].waypoints
        : dstarResult
          ? dstarResult.dStarLite.waypoints
          : plan.selectedRoute.waypoints;

    try {
      const res = await fetch(apiUrl("/api/v1/routing/v2/replan"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dayIndex: nextDay,
          priorWaypoints: latestWps,
          iceClass,
          stabilityPenaltyWeight: Number(stabilityWeight),
          forecastGateState,
        }),
      });
      if (res.ok) {
        const step = await res.json();
        setDayIndex(nextDay);
        setReplanHistory((prev) => [step, ...prev.slice(0, 6)]);
      }
    } catch {
      // handled silently
    }
  };

  const handleInjectMidDayBerg = async () => {
    if (!plan) return;
    setDstarLoading(true);
    try {
      const headers = { "Content-Type": "application/json" };
      if (jwtToken) headers.Authorization = `Bearer ${jwtToken}`;
      const res = await fetch(apiUrl("/api/v1/routing/v2/dstar-update"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          baseWaypoints: plan.selectedRoute.waypoints,
          iceClass,
          forecastGateState,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setDstarResult(data);
      }
    } catch {
      // ignore
    } finally {
      setDstarLoading(false);
    }
  };

  useEffect(() => {
    runPlan();
    fetch(apiUrl("/api/v1/routing/v2/hindcast-prototype"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setHindcastProto(d))
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // SVG projection for corridor route comparison & interactive no-go polygon drawing
  const svgGeom = useMemo(() => {
    const W = 460;
    const H = 225;
    const minLon = 6;
    const maxLon = 82;
    const minLat = -72.5;
    const maxLat = -54.5;
    const proj = (lon, lat) => [
      22 + ((lon - minLon) / (maxLon - minLon)) * (W - 44),
      H - 22 - ((lat - minLat) / (maxLat - minLat)) * (H - 40),
    ];
    const unproj = (x, y) => ({
      lon: Math.round((minLon + ((x - 22) / (W - 44)) * (maxLon - minLon)) * 100) / 100,
      lat: Math.round((minLat + ((H - 22 - y) / (H - 40)) * (maxLat - minLat)) * 100) / 100,
    });
    const toLine = (pts) => pts.map((p) => proj(p.lon, p.lat).map((v) => v.toFixed(1)).join(",")).join(" ");
    return { W, H, proj, unproj, toLine };
  }, []);

  const handleCanvasClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * svgGeom.W;
    const y = ((e.clientY - rect.top) / rect.height) * svgGeom.H;
    const pt = svgGeom.unproj(x, y);
    setDraftVertices((prev) => [...prev, pt]);
  };

  const commitDraftPolygon = () => {
    if (draftVertices.length < 3) return;
    const nextPoly = {
      id: `NG-${noGoPolygons.length + 1}`,
      name: `User No-Go Zone #${noGoPolygons.length + 1}`,
      vertices: draftVertices,
    };
    const updated = [...noGoPolygons, nextPoly];
    setNoGoPolygons(updated);
    setDraftVertices([]);
    runPlan({ noGoPolygons: updated });
  };

  const loadPresetNoGo = () => {
    const preset = {
      id: `NG-MAWSON`,
      name: "Mawson Ice-Shear Exclusion Zone",
      vertices: [
        { lon: 40, lat: -67.8 },
        { lon: 51, lat: -67.8 },
        { lon: 51, lat: -64.4 },
        { lon: 40, lat: -64.4 },
      ],
    };
    const updated = [...noGoPolygons.filter((p) => p.id !== preset.id), preset];
    setNoGoPolygons(updated);
    runPlan({ noGoPolygons: updated });
  };

  const clearNoGoPolygons = () => {
    setNoGoPolygons([]);
    setDraftVertices([]);
    runPlan({ noGoPolygons: [] });
  };

  return (
    <div className="w2-workbench mvp-workbench">
      {/* Top Status Bar */}
      <div className="w67-status-strip">
        <div className="w67-status-pill info">
          <strong>6.25 km AMSR2 Grid · 16-Nb Theta*</strong>
          <span>Preview 25 km &amp; Full-Res Mode</span>
        </div>
        <div className="w67-status-pill ok">
          <strong>24-Member Ensemble CVaR (10%)</strong>
          <span>α·E[Cost] + η·CVaR₁₀% · Risk Slider</span>
        </div>
        <div className="w67-status-pill warn">
          <strong>Rolling Replans + D* Lite</strong>
          <span>Stability Penalty · Constraints · Cape Town Leg</span>
        </div>
      </div>

      {/* 3 Week 8 Tabs */}
      <div className="w2-tabs" role="tablist" aria-label="Week 8 Routing v2 Views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ensemble"}
          className={`w2-tab ${tab === "ensemble" ? "active" : ""}`}
          onClick={() => setTab("ensemble")}
        >
          {t.tabGridCvar}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rolling"}
          className={`w2-tab ${tab === "rolling" ? "active" : ""}`}
          onClick={() => setTab("rolling")}
        >
          {t.tabRollingDstar}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "constraints"}
          className={`w2-tab ${tab === "constraints" ? "active" : ""}`}
          onClick={() => setTab("constraints")}
        >
          {t.tabConstraints}
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: 6.25 KM GRID, 16-NEIGHBOUR THETA* & ENSEMBLE CVaR           */}
      {/* ================================================================= */}
      {tab === "ensemble" && (
        <div className="w2-section">
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label>Antarctic Corridor &amp; Resolution</label>
              <select value={corridorId} onChange={(e) => setCorridorId(e.target.value)}>
                <option value="bharati_maitri">Bharati Station → Maitri Station</option>
                <option value="gate56_bharati">56°S Ocean Gate → Bharati Station</option>
                <option value="gate56_maitri">56°S Ocean Gate → Maitri Station</option>
                <option value="capetown_bharati">Cape Town → 56°S Gate → Bharati (Wave Leg)</option>
              </select>
              <div className="w2-seg-row" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className={resolutionMode === "full_6_25km" ? "active" : ""}
                  onClick={() => {
                    setResolutionMode("full_6_25km");
                    runPlan({ resolutionMode: "full_6_25km" });
                  }}
                >
                  6.25 km Full-Res
                </button>
                <button
                  type="button"
                  className={resolutionMode === "preview_25km" ? "active" : ""}
                  onClick={() => {
                    setResolutionMode("preview_25km");
                    runPlan({ resolutionMode: "preview_25km" });
                  }}
                >
                  25 km Preview
                </button>
              </div>
            </div>

            <div className="w2-control-group">
              <label>
                Risk-Appetite Slider: {riskAppetite.toFixed(2)} (
                {riskAppetite <= 0.3 ? "CVaR Risk-Averse" : riskAppetite >= 0.7 ? "Speed-Focused" : "Balanced"})
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={riskAppetite}
                onChange={(e) => setRiskAppetite(Number(e.target.value))}
              />
              <div className="w67-inline-grid" style={{ marginTop: 4 }}>
                <label>
                  Ensemble Members (20–30)
                  <input
                    type="number"
                    min="20"
                    max="30"
                    value={ensembleMembers}
                    onChange={(e) => setEnsembleMembers(Number(e.target.value))}
                  />
                </label>
                <label>
                  Forecast Gate
                  <select value={forecastGateState} onChange={(e) => setForecastGateState(e.target.value)}>
                    <option value="ML_ACTIVE">ML_ACTIVE</option>
                    <option value="B2_FALLBACK">B2_FALLBACK (σ×1.45)</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="w2-control-group">
              <label>Execution &amp; 2D Map Projection</label>
              <div className="w2-action-row">
                <button type="button" className="w2-btn-primary" onClick={() => runPlan()} disabled={loadingPlan}>
                  {loadingPlan ? "Solving..." : t.runEnsembleBtn}
                </button>
                <button type="button" className="w2-btn-secondary" onClick={runBackgroundJob}>
                  Async 6.25 km Job
                </button>
              </div>
              <div className="w2-action-row" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="w2-btn-secondary"
                  disabled={!plan}
                  onClick={() => plan && onProjectV2RouteToMap && onProjectV2RouteToMap(plan)}
                >
                  Project v2 Route to 2D Chart
                </button>
              </div>
              {jobNotice && <small style={{ color: "#34d399" }}>{jobNotice}</small>}
              {planError && <small style={{ color: "#f87171" }}>{planError}</small>}
            </div>
          </div>

          {plan && (
            <>
              <div className="w2-kpi-grid">
                <div className="w2-kpi">
                  <span>Grid &amp; Search</span>
                  <strong className="mono">{plan.gridSpacingKm} km · 16-Nb</strong>
                  <small>
                    {plan.gridDims.rows}×{plan.gridDims.cols} AMSR2 aligned · {plan.computeMs} ms
                  </small>
                </div>
                <div className="w2-kpi">
                  <span>Ensemble Objective</span>
                  <strong className="mono" style={{ color: "#38bdf8" }}>
                    {plan.selectedRoute.objectiveScore}
                  </strong>
                  <small>
                    α={plan.objectiveWeights.alphaMean} Mean · η={plan.objectiveWeights.etaCvar10} CVaR₁₀%
                  </small>
                </div>
                <div className="w2-kpi">
                  <span>CVaR 10% Tail Reduction</span>
                  <strong className="mono" style={{ color: "#34d399" }}>
                    {plan.cvarReductionPct >= 0 ? `-${plan.cvarReductionPct}%` : `+${Math.abs(plan.cvarReductionPct)}%`}
                  </strong>
                  <small>
                    CVaR {plan.selectedRoute.cvar10Cost} vs Single {plan.singleForecastBaseline.cvar10Cost}
                  </small>
                </div>
                <div className="w2-kpi">
                  <span>Transit &amp; Gate</span>
                  <strong className="mono">
                    {plan.selectedRoute.distanceKm} km · {plan.selectedRoute.durationHours} h
                  </strong>
                  <small>
                    {plan.forecastGateState} · Cache {plan.cacheStatus || "MISS"}
                  </small>
                </div>
              </div>

              <div className="w2-charts-row">
                {/* Ensemble vs Single-Forecast Route Comparison SVG */}
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>Ensemble CVaR Route vs Single-Forecast Baseline</strong>
                    <span className="w2-sub-meta">AMSR2 6.25 km + Berg Hazard Raster</span>
                  </div>
                  <svg
                    viewBox={`0 0 ${svgGeom.W} ${svgGeom.H}`}
                    className="w3-cost-svg"
                    role="img"
                    aria-label="Ensemble CVaR vs Single Forecast Corridor Plot"
                  >
                    <rect x="0" y="0" width={svgGeom.W} height={svgGeom.H} fill="#070d19" rx="6" />
                    {/* Subtle lat/lon grid */}
                    {[60, 120, 180].map((y) => (
                      <line key={y} x1="20" y1={y} x2={svgGeom.W - 20} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
                    ))}

                    {/* User No-Go Polygons */}
                    {noGoPolygons.map((poly) => (
                      <polygon
                        key={poly.id}
                        points={svgGeom.toLine(poly.vertices)}
                        fill="rgba(239,68,68,0.22)"
                        stroke="#ef4444"
                        strokeWidth="1.5"
                      />
                    ))}

                    {/* Known Berg Standoff Circles */}
                    {plan.hazardRasterSummary.knownBergChecks.map((b, i) => {
                      const coords = [
                        [70.4, -66.4],
                        [59.8, -65.9],
                        [34.2, -66.8],
                        [66.5, -67.1],
                      ][i] || [55, -66];
                      const [bx, by] = svgGeom.proj(coords[0], coords[1]);
                      return (
                        <g key={b.bergId}>
                          <circle cx={bx} cy={by} r={b.standoffKm * 0.48} fill="rgba(245,158,11,0.14)" stroke="#f59e0b" strokeDasharray="2 2" />
                          <circle cx={bx} cy={by} r="3" fill="#f97316" />
                        </g>
                      );
                    })}

                    {/* Single-forecast baseline (dashed amber) */}
                    <polyline
                      points={svgGeom.toLine(plan.singleForecastBaseline.waypoints)}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="1.8"
                      strokeDasharray="5 4"
                    />
                    {/* Ensemble CVaR-Optimal route (solid cyan) */}
                    <polyline
                      points={svgGeom.toLine(plan.selectedRoute.waypoints)}
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth="2.6"
                    />
                    {/* Start & Goal markers */}
                    {plan.selectedRoute.waypoints.length >= 2 && (() => {
                      const o = plan.selectedRoute.waypoints[0];
                      const d = plan.selectedRoute.waypoints[plan.selectedRoute.waypoints.length - 1];
                      const [ox, oy] = svgGeom.proj(o.lon, o.lat);
                      const [dx, dy] = svgGeom.proj(d.lon, d.lat);
                      return (
                        <>
                          <circle cx={ox} cy={oy} r="5" fill="#34d399" stroke="#070d19" strokeWidth="1.5" />
                          <circle cx={dx} cy={dy} r="5" fill="#f43f5e" stroke="#070d19" strokeWidth="1.5" />
                        </>
                      );
                    })()}
                    <text x="24" y="18" fill="#22d3ee" fontSize="10" fontFamily="monospace">
                      ━ Ensemble CVaR ({plan.selectedRoute.distanceKm} km)
                    </text>
                    <text x="225" y="18" fill="#f59e0b" fontSize="10" fontFamily="monospace">
                      ┅ Single Forecast ({plan.singleForecastBaseline.distanceKm} km)
                    </text>
                  </svg>
                  <p className="w67-note-box">
                    <strong>Zarr Cache Key:</strong> <span className="mono">{plan.amsr2Alignment.zarrCacheKey}</span> ·{" "}
                    <strong>Repro Hash:</strong> <span className="mono">{plan.reproducibilityHash}</span>
                  </p>
                </div>

                {/* 24-Member Ensemble Cost Distribution (Worst 10% CVaR Tail Highlighted) */}
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>{plan.ensembleMemberCount}-Member Ensemble Cost Distribution (CVaR₁₀%)</strong>
                    <span className="w2-sub-meta">Worst 10% tail in amber/red</span>
                  </div>
                  {(() => {
                    const sorted = [...plan.memberDistribution].sort((a, b) => a.totalCost - b.totalCost);
                    const maxC = Math.max(...sorted.map((m) => m.totalCost), 1);
                    const tailStart = Math.max(0, sorted.length - Math.ceil(sorted.length * 0.1));
                    return (
                      <svg viewBox="0 0 440 165" className="w3-cost-svg" role="img" aria-label="Ensemble Member Cost Histogram">
                        <rect x="0" y="0" width="440" height="165" fill="#070d19" rx="6" />
                        {sorted.map((m, idx) => {
                          const bw = Math.max(8, Math.floor(396 / sorted.length) - 3);
                          const x = 22 + idx * (396 / sorted.length);
                          const h = Math.max(10, (m.totalCost / maxC) * 112);
                          const isTail = idx >= tailStart;
                          return (
                            <rect
                              key={m.memberId}
                              x={x}
                              y={136 - h}
                              width={bw}
                              height={h}
                              rx="2"
                              fill={isTail ? "#f97316" : "#0ea5e9"}
                              opacity={isTail ? 0.95 : 0.78}
                            />
                          );
                        })}
                        <text x="22" y="154" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                          Best Member ({sorted[0]?.totalCost}) ─────────────── Worst 10% CVaR Tail ({plan.selectedRoute.cvar10Cost})
                        </text>
                      </svg>
                    );
                  })()}
                  <div className="w2-table-scroll" style={{ marginTop: 8 }}>
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Known Berg Hazard Check</th>
                          <th>Raster @ Center</th>
                          <th>Size Standoff</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plan.hazardRasterSummary.knownBergChecks.map((c) => (
                          <tr key={c.bergId}>
                            <td>
                              <strong>{c.bergId}</strong> · {c.bergName}
                            </td>
                            <td className="mono" style={{ color: "#f97316" }}>
                              {c.rasterValueAtCenter.toFixed(2)} (BLOCKED)
                            </td>
                            <td className="mono">{c.standoffKm} km</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: ROLLING REPLANS (ADVANCE DAY) & D* LITE MID-DAY UPDATES     */}
      {/* ================================================================= */}
      {tab === "rolling" && (
        <div className="w2-section">
          {dstarResult && (
            <div className="w89-alert-banner critical" role="alert">
              <div>
                <strong>⚠ {dstarResult.alertBanner.headline}</strong>
                <p>{dstarResult.alertBanner.detail}</p>
              </div>
              <span className="w67-badge amber">Event Latency: {dstarResult.eventLatencyMs} ms</span>
            </div>
          )}

          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label>Voyage Progress &amp; Daily Rolling Replan (Day 45)</label>
              <div className="w67-inline-grid">
                <label>
                  Current Voyage Day
                  <input type="text" readOnly value={`Day +${dayIndex}`} />
                </label>
                <label>
                  Stability Penalty (Anti-Flip-Flop)
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1.5"
                    value={stabilityWeight}
                    onChange={(e) => setStabilityWeight(Number(e.target.value))}
                  />
                </label>
              </div>
              <div className="w2-action-row" style={{ marginTop: 8 }}>
                <button type="button" className="w2-btn-primary" onClick={handleAdvanceDay} disabled={!plan}>
                  {t.advanceDayBtn}
                </button>
              </div>
            </div>

            <div className="w2-control-group">
              <label>D* Lite Mid-Day Iceberg Update (Day 46)</label>
              <p style={{ margin: "2px 0 8px", fontSize: 11.5, color: "#94a3b8" }}>
                Simulates a fresh Sentinel-1 SAR iceberg detection intersecting the active corridor, repairing locally
                via D* Lite and logging the comparison vs a full 6.25 km replan.
              </p>
              <div className="w2-action-row">
                <button
                  type="button"
                  className="w2-btn-primary"
                  onClick={handleInjectMidDayBerg}
                  disabled={!plan || dstarLoading}
                >
                  {dstarLoading ? "Repairing..." : t.injectBergBtn}
                </button>
              </div>
            </div>
          </div>

          <div className="w2-charts-row">
            {/* Rolling Replan Log */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Rolling Replan Audit Trail ({replanHistory.length} steps)</strong>
                <span className="w2-sub-meta">Ship Position + Forecast Gate Metadata</span>
              </div>
              {replanHistory.length === 0 ? (
                <p className="w67-note-box">
                  Click <strong>{t.advanceDayBtn}</strong> to advance the ship along the corridor, trigger a rolling
                  replan from its new position, and evaluate corridor-berg proximity events.
                </p>
              ) : (
                <div className="w2-table-scroll">
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>Day</th>
                        <th>Ship Pos</th>
                        <th>Rem. Dist / ETA</th>
                        <th>Divergence</th>
                        <th>Gate &amp; Corridor Event</th>
                      </tr>
                    </thead>
                    <tbody>
                      {replanHistory.map((st) => (
                        <tr key={st.dayIndex}>
                          <td className="mono">
                            <strong>D+{st.dayIndex}</strong>
                          </td>
                          <td className="mono">
                            {st.shipPosition.lat.toFixed(2)}°, {st.shipPosition.lon.toFixed(2)}°
                          </td>
                          <td className="mono">
                            {st.remainingDistanceKm} km · {st.etaHoursRemaining} h
                          </td>
                          <td className="mono">{st.routeDivergenceKm} km</td>
                          <td>
                            <span className="w67-badge green">{st.forecastGateState}</span>{" "}
                            <small>{st.replanReason}</small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* D* Lite vs Full Replan Comparison */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>D* Lite Incremental Repair vs Full 6.25 km Replan</strong>
                <span className="w2-sub-meta">Day 46 Latency &amp; Gate-Fail Audit</span>
              </div>
              {!dstarResult ? (
                <p className="w67-note-box">
                  Click <strong>{t.injectBergBtn}</strong> to inject a mid-day SAR iceberg inside the route corridor
                  and benchmark D* Lite repair against a full replan.
                </p>
              ) : (
                <>
                  <div className="w2-table-scroll">
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>D* Lite (Local Repair)</th>
                          <th>Full 6.25 km Replan</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Nodes Expanded</td>
                          <td className="mono" style={{ color: "#34d399" }}>
                            {dstarResult.dStarLite.expandedNodes} ({dstarResult.fullReplanComparison.speedupFactor}× faster)
                          </td>
                          <td className="mono">{dstarResult.fullReplanComparison.expandedNodes}</td>
                        </tr>
                        <tr>
                          <td>Compute Time</td>
                          <td className="mono">{dstarResult.dStarLite.computeMs} ms</td>
                          <td className="mono">{dstarResult.fullReplanComparison.computeMs} ms</td>
                        </tr>
                        <tr>
                          <td>Route Distance</td>
                          <td className="mono">{dstarResult.dStarLite.distanceKm} km</td>
                          <td className="mono">
                            {dstarResult.fullReplanComparison.distanceKm} km (Δ{" "}
                            {dstarResult.fullReplanComparison.distanceDiffKm} km)
                          </td>
                        </tr>
                        <tr>
                          <td>Duration / Cost Δ</td>
                          <td className="mono">{dstarResult.dStarLite.durationHours} h</td>
                          <td className="mono">
                            {dstarResult.fullReplanComparison.durationHours} h ({dstarResult.fullReplanComparison.costDiffPct}%)
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="w67-note-box">
                    <strong>Gate-Fail Uncertainty Inflation Check:</strong>{" "}
                    <span className="w67-badge cyan">
                      {dstarResult.gateFailInflationCheck.gateState} (σ×{dstarResult.gateFailInflationCheck.sigmaMultiplier})
                    </span>{" "}
                    {dstarResult.gateFailInflationCheck.note}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: CONSTRAINTS, NO-GO POLYGON TOOL, CAPE TOWN LEG & HINDCAST   */}
      {/* ================================================================= */}
      {tab === "constraints" && (
        <div className="w2-section">
          <div className="w2-charts-row">
            {/* Interactive No-Go Polygon Drawing Canvas */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Interactive No-Go Polygon Drawing Tool (Day 47)</strong>
                <span className="w2-sub-meta">Click canvas to place vertices ({draftVertices.length} draft pts)</span>
              </div>
              <svg
                viewBox={`0 0 ${svgGeom.W} ${svgGeom.H}`}
                className="w3-cost-svg"
                style={{ cursor: "crosshair" }}
                onClick={handleCanvasClick}
                role="img"
                aria-label="Interactive No-Go Polygon Drawing Canvas"
              >
                <rect x="0" y="0" width={svgGeom.W} height={svgGeom.H} fill="#070d19" rx="6" />
                {plan && (
                  <polyline
                    points={svgGeom.toLine(plan.selectedRoute.waypoints)}
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="2.2"
                  />
                )}
                {noGoPolygons.map((poly) => (
                  <polygon
                    key={poly.id}
                    points={svgGeom.toLine(poly.vertices)}
                    fill="rgba(239,68,68,0.28)"
                    stroke="#ef4444"
                    strokeWidth="1.6"
                  />
                ))}
                {draftVertices.length > 0 && (
                  <>
                    <polyline
                      points={svgGeom.toLine(draftVertices)}
                      fill="rgba(244,63,94,0.18)"
                      stroke="#fb7185"
                      strokeWidth="1.6"
                      strokeDasharray="4 3"
                    />
                    {draftVertices.map((pt, idx) => {
                      const [x, y] = svgGeom.proj(pt.lon, pt.lat);
                      return <circle key={idx} cx={x} cy={y} r="3.5" fill="#fb7185" />;
                    })}
                  </>
                )}
                <text x="16" y="18" fill="#cbd5e1" fontSize="10" fontFamily="monospace">
                  Click ≥3 points to draw exclusion polygon · Active zones: {noGoPolygons.length}
                </text>
              </svg>
              <div className="w2-action-row" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={draftVertices.length < 3}
                  onClick={commitDraftPolygon}
                >
                  Close &amp; Apply No-Go Polygon
                </button>
                <button type="button" className="w2-btn-secondary" onClick={loadPresetNoGo}>
                  Add Mawson Preset No-Go
                </button>
                <button type="button" className="w2-btn-secondary" onClick={clearNoGoPolygons}>
                  Clear All ({noGoPolygons.length})
                </button>
              </div>
            </div>

            {/* Operational Constraints & Cape Town Open-Ocean Wave Leg */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Operational Constraints &amp; Cape Town → 56°S Wave Leg</strong>
                <span className="w2-sub-meta">Escort · ETA · Turn Radius · Standoffs</span>
              </div>
              <div className="w67-inline-grid">
                <label>
                  ETA Min (h)
                  <input type="number" value={etaMinH} onChange={(e) => setEtaMinH(Number(e.target.value))} />
                </label>
                <label>
                  ETA Max (h)
                  <input type="number" value={etaMaxH} onChange={(e) => setEtaMaxH(Number(e.target.value))} />
                </label>
                <label>
                  Min Turn Radius (km)
                  <input
                    type="number"
                    step="0.5"
                    value={minTurnRadiusKm}
                    onChange={(e) => setMinTurnRadiusKm(Number(e.target.value))}
                  />
                </label>
                <label>
                  Waypoint Cap
                  <input
                    type="number"
                    min="4"
                    max="64"
                    value={maxWaypoints}
                    onChange={(e) => setMaxWaypoints(Number(e.target.value))}
                  />
                </label>
                <label>
                  Escort Speed Floor (km/h)
                  <input
                    type="number"
                    value={escortSpeedFloorKmh}
                    onChange={(e) => setEscortSpeedFloorKmh(Number(e.target.value))}
                  />
                </label>
                <label>
                  Polar Class
                  <select value={iceClass} onChange={(e) => setIceClass(e.target.value)}>
                    <option value="PC3">PC3 Heavy Icebreaker</option>
                    <option value="PC5">PC5 Supply Ship</option>
                    <option value="PC6">PC6 Research Vessel</option>
                    <option value="1A">1A Ice-Strengthened</option>
                  </select>
                </label>
              </div>
              <div className="w2-action-row" style={{ marginTop: 10 }}>
                <label className="w89-check-label">
                  <input type="checkbox" checked={escortMode} onChange={(e) => setEscortMode(e.target.checked)} />
                  Icebreaker Escort Mode
                </label>
                <label className="w89-check-label">
                  <input
                    type="checkbox"
                    checked={includeCapeTownLeg}
                    onChange={(e) => setIncludeCapeTownLeg(e.target.checked)}
                  />
                  Include Cape Town → 56°S Wave-Aware Leg
                </label>
                <button type="button" className="w2-btn-primary" onClick={() => runPlan()}>
                  Apply Constraints &amp; Re-Solve
                </button>
              </div>

              {plan && (
                <div className="w67-note-box" style={{ marginTop: 10 }}>
                  <div>
                    <strong>Constraint Audit:</strong>{" "}
                    <span className={`w67-badge ${plan.constraintAudit.noGoViolations === 0 ? "green" : "amber"}`}>
                      No-Go Violations: {plan.constraintAudit.noGoViolations}
                    </span>{" "}
                    <span className={`w67-badge ${plan.constraintAudit.waypointCapMet ? "green" : "amber"}`}>
                      Waypoints: {plan.constraintAudit.waypointCount}/{plan.constraintAudit.maxWaypoints}
                    </span>{" "}
                    <span className={`w67-badge ${plan.constraintAudit.etaWindowMet ? "green" : "amber"}`}>
                      {plan.constraintAudit.etaWindowMet ? "ETA OK" : "ETA Outside Window"}
                    </span>
                  </div>
                  <div style={{ marginTop: 5 }}>{plan.constraintAudit.etaNote}</div>
                  {plan.openOceanLeg.included && (
                    <div style={{ marginTop: 5, color: "#7dd3fc" }}>
                      <strong>Cape Town → 56°S Leg:</strong> {plan.openOceanLeg.distanceKm} km ·{" "}
                      {plan.openOceanLeg.durationHours} h · Mean Hs {plan.openOceanLeg.meanWaveHsM} m (Max{" "}
                      {plan.openOceanLeg.maxWaveHsM} m · Wave penalty {plan.openOceanLeg.waveCostPenaltyPct}%)
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Week 11 Hindcast Harness Prototype (Day 48) */}
          {hindcastProto && (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Week 11 Hindcast Evaluation Harness Prototype ({hindcastProto.harnessVersion})</strong>
                <span className="w2-sub-meta">
                  Mean CVaR₁₀% Gain: -{hindcastProto.summary.meanCvar10ReductionPct}% · Safety Compliance:{" "}
                  {hindcastProto.summary.corridorSafetyCompliancePct}%
                </span>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Case ID</th>
                      <th>Season</th>
                      <th>Corridor</th>
                      <th>Static Baseline</th>
                      <th>Routing v2 (CVaR)</th>
                      <th>CVaR₁₀% Gain</th>
                      <th>Heavy-Ice Saved</th>
                      <th>Berg Violations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hindcastProto.cases.map((c) => (
                      <tr key={c.caseId}>
                        <td className="mono">{c.caseId}</td>
                        <td>{c.season}</td>
                        <td>{c.corridor}</td>
                        <td className="mono">{c.staticBaselineHours} h</td>
                        <td className="mono" style={{ color: "#38bdf8" }}>
                          {c.routingV2Hours} h
                        </td>
                        <td className="mono" style={{ color: "#34d399" }}>
                          -{c.cvar10ReductionPct}%
                        </td>
                        <td className="mono">+{c.heavyIceSavedHours} h</td>
                        <td className="mono">{c.bergViolations}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
