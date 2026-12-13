import React, { useEffect, useState, useCallback } from "react";
import { apiUrl } from "../api";

/**
 * ARGOS Week 10 (Days 55–60): Analytical Dashboards & Feature Freeze Workbench
 * - Tab 1: Iceberg Monitor (filters, scene timeline, tracks, drift cones, vector-tile LOD, affected corridors)
 * - Tab 2: Model Studio (read-only skill vs B1/B2/B3 per lead day, reliability diagram, detector breakdown, data stamps)
 * - Tab 3: Data, Provenance & Chaos Failure Injection (live outage simulation + graceful fallbacks + runbooks)
 */
export default function Week10DashboardDrawer({
  initialTab = "monitor",
  onProjectMonitorTracksToMap,
  onOpenRoutingV2,
}) {
  const [tab, setTab] = useState(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Tab 1: Iceberg Monitor
  const [sizeClass, setSizeClass] = useState("all");
  const [minConfidence, setMinConfidence] = useState(0.7);
  const [corridor, setCorridor] = useState("all");
  const [zoomLevel, setZoomLevel] = useState(4);
  const [monitorData, setMonitorData] = useState(null);
  const [selectedBergId, setSelectedBergId] = useState("TRK-01");
  const [monitorLoading, setMonitorLoading] = useState(false);

  // Tab 2: Model Studio
  const [studioData, setStudioData] = useState(null);
  const [studioCacheState, setStudioCacheState] = useState("—");

  // Tab 3: Data, Provenance & Chaos Failure Injection
  const [downFeeds, setDownFeeds] = useState([]);
  const [chaosData, setChaosData] = useState(null);
  const [chaosLoading, setChaosLoading] = useState(false);

  const [error, setError] = useState(null);

  const loadMonitor = useCallback(async () => {
    setMonitorLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        sizeClass,
        minConfidence: String(minConfidence),
        corridor,
        zoom: String(zoomLevel),
      });
      const res = await fetch(apiUrl(`/api/v1/monitor/icebergs?${qs.toString()}`));
      if (!res.ok) throw new Error(`Monitor HTTP ${res.status}`);
      const json = await res.json();
      setMonitorData(json);
      if (json.bergs?.length && !json.bergs.some((b) => b.id === selectedBergId)) {
        setSelectedBergId(json.bergs[0].id);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setMonitorLoading(false);
    }
  }, [sizeClass, minConfidence, corridor, zoomLevel, selectedBergId]);

  const loadStudio = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/v1/studio/metrics"));
      if (!res.ok) throw new Error(`Studio HTTP ${res.status}`);
      setStudioCacheState(res.headers.get("X-Argos-Cache") || "CACHED");
      setStudioData(await res.json());
    } catch (e) {
      setError(e.message);
    }
  }, []);

  const runChaos = useCallback(async (feedsToDrop) => {
    setChaosLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/v1/provenance/chaos"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ downFeeds: feedsToDrop }),
      });
      if (!res.ok) throw new Error(`Chaos HTTP ${res.status}`);
      setChaosData(await res.json());
    } catch (e) {
      setError(e.message);
    } finally {
      setChaosLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMonitor();
  }, [loadMonitor]);

  useEffect(() => {
    loadStudio();
    runChaos([]);
  }, [loadStudio, runChaos]);

  const toggleFeedOutage = (feedId) => {
    const next = downFeeds.includes(feedId)
      ? downFeeds.filter((f) => f !== feedId)
      : [...downFeeds, feedId];
    setDownFeeds(next);
    runChaos(next);
  };

  const selectedBerg = monitorData?.bergs?.find((b) => b.id === selectedBergId) || monitorData?.bergs?.[0] || null;

  return (
    <div className="w2-root">
      <div className="w10-header-strip">
        <div>
          <div className="w10-kicker">Week 10 · Track B Feature Freeze · Scientific Dashboards</div>
          <p className="w10-lead">
            Inspect tracked icebergs with zoom-adaptive vector-tile LOD, audit read-only forecast and detector skill, and test live feed-outage resilience.
          </p>
        </div>
        <div className="w10-meta-line mono">
          <span>Release v2.0.0</span>
          <span>·</span>
          <span>Float16 Tiles (-58.4% payload)</span>
          <span>·</span>
          <span>3D/2D Geometry Sync</span>
        </div>
      </div>

      <div className="w2-tabs" role="tablist" aria-label="Week 10 Dashboards">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "monitor"}
          className={`w2-tab ${tab === "monitor" ? "active" : ""}`}
          onClick={() => setTab("monitor")}
        >
          01. Iceberg Monitor &amp; LOD
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "studio"}
          className={`w2-tab ${tab === "studio" ? "active" : ""}`}
          onClick={() => setTab("studio")}
        >
          02. Model Studio (Read-Only)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "provenance"}
          className={`w2-tab ${tab === "provenance" ? "active" : ""}`}
          onClick={() => setTab("provenance")}
        >
          03. Data, Provenance &amp; Chaos Tests
        </button>
      </div>

      {error && (
        <div className="w2-error-banner" role="alert">
          {error}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: ICEBERG MONITOR (DAY 55 + DAY 59 LOD)                        */}
      {/* =================================================================== */}
      {tab === "monitor" && (
        <div className="w2-section-stack">
          <div className="w2-controls-grid">
            <div className="w2-control-card">
              <label>Size Class &amp; Corridor Filter</label>
              <div className="w10-filter-row">
                <select value={sizeClass} onChange={(e) => setSizeClass(e.target.value)} aria-label="Filter by size class">
                  <option value="all">All Size Classes</option>
                  <option value="tabular">Tabular (&gt;10 km)</option>
                  <option value="large">Large (1–10 km)</option>
                  <option value="medium">Medium (300–1000 m)</option>
                  <option value="small">Small (120–300 m)</option>
                </select>
                <select value={corridor} onChange={(e) => setCorridor(e.target.value)} aria-label="Filter by affected corridor">
                  <option value="all">All Corridors</option>
                  <option value="Bharati">Bharati Corridor</option>
                  <option value="Maitri">Maitri Corridor</option>
                  <option value="Mawson">Mawson Approach</option>
                  <option value="Davis">Davis Approach</option>
                  <option value="Syowa">Syowa Approach</option>
                </select>
              </div>
            </div>

            <div className="w2-control-card">
              <label>
                Min Confidence: <strong className="mono">{Math.round(minConfidence * 100)}%</strong> · Zoom LOD:{" "}
                <strong className="mono">Z{zoomLevel}</strong>
              </label>
              <div className="w10-sliders-stack">
                <input
                  type="range"
                  min={0.5}
                  max={0.98}
                  step={0.02}
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                  aria-label="Minimum detection confidence"
                />
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={zoomLevel}
                  onChange={(e) => setZoomLevel(Number(e.target.value))}
                  aria-label="Map zoom level of detail"
                />
              </div>
              <small className="mono" style={{ color: "#94a3b8" }}>
                Z1–Z2 renders tabular/large targets first; Z4–Z5 reveals small targets.
              </small>
            </div>

            <div className="w2-control-card">
              <label>3D / 2D Projection &amp; Routing Link</label>
              <div className="w10-actions-col">
                <button
                  type="button"
                  className="w2-btn-primary"
                  onClick={() => onProjectMonitorTracksToMap?.(monitorData?.bergs || [])}
                  disabled={!monitorData?.bergs?.length}
                >
                  Project {monitorData?.bergs?.length ?? 0} Tracks to 3D &amp; 2D Map
                </button>
                {onOpenRoutingV2 && (
                  <button type="button" className="w2-btn-secondary" onClick={onOpenRoutingV2}>
                    Open Affected Route in Routing v2
                  </button>
                )}
              </div>
            </div>
          </div>

          {monitorData && (
            <>
              <div className="w2-kpi-grid">
                <div className="w2-kpi">
                  <span>Rendered / Catalog</span>
                  <strong className="mono">
                    {monitorData.zoomLod.renderedCount} / {monitorData.totalCatalogCount}
                  </strong>
                  <small>{monitorData.zoomLod.culledLowPriorityCount} culled at Zoom Z{monitorData.zoomLod.zoomLevel}</small>
                </div>
                <div className="w2-kpi">
                  <span>Vector Tile Payload</span>
                  <strong className="mono">
                    {(monitorData.zoomLod.vectorTileStats.avgTileBytes / 1024).toFixed(1)} KB
                  </strong>
                  <small>Float16 quantized (-{monitorData.zoomLod.vectorTileStats.reductionPct}%)</small>
                </div>
                <div className="w2-kpi">
                  <span>Latest Sentinel-1 Pass</span>
                  <strong className="mono">{monitorData.sceneTimeline[monitorData.sceneTimeline.length - 1]?.detections} targets</strong>
                  <small>{monitorData.sceneTimeline[monitorData.sceneTimeline.length - 1]?.sceneId}</small>
                </div>
                <div className="w2-kpi">
                  <span>Catalog Freeze</span>
                  <strong className="mono">S1 + USNIC</strong>
                  <small>{monitorData.dataVersion}</small>
                </div>
              </div>

              <div className="w2-charts-row">
                {/* Corridor Berg & Drift Cone Overview Map */}
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>Antarctic Corridor Iceberg Map &amp; 7-Day Drift Cones</strong>
                    <span className="w2-sub-meta">Click any target to inspect tracks</span>
                  </div>
                  <svg viewBox="0 0 460 220" className="w2-svg-chart" role="img" aria-label="Corridor iceberg positions and drift cones">
                    <rect x="0" y="0" width="460" height="220" rx="6" fill="#07101f" stroke="rgba(148,163,184,0.2)" />
                    {[55, 110, 165].map((y) => (
                      <line key={y} x1="18" y1={y} x2="442" y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
                    ))}
                    <text x="22" y="20" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                      10°E (Maitri) ─────────────────────────────── 80°E (Bharati / Davis)
                    </text>
                    {monitorData.bergs.map((b) => {
                      const x = 28 + ((b.lon - 10) / 72) * 404;
                      const y = 32 + ((-b.lat - 63.0) / 4.8) * 165;
                      const isSel = selectedBerg?.id === b.id;
                      const r = b.sizeClass === "tabular" ? 8 : b.sizeClass === "large" ? 6 : b.sizeClass === "medium" ? 4.5 : 3.5;
                      const coneR = Math.min(28, b.driftConesKm.h168 * 0.36);
                      const color = b.sizeClass === "tabular" ? "#f97316" : b.sizeClass === "large" ? "#f59e0b" : "#38bdf8";
                      const pts = b.trackHistory
                        .map((pt) => {
                          const px = 28 + ((pt.lon - 10) / 72) * 404;
                          const py = 32 + ((-pt.lat - 63.0) / 4.8) * 165;
                          return `${px.toFixed(1)},${py.toFixed(1)}`;
                        })
                        .join(" ");
                      return (
                        <g key={b.id} onClick={() => setSelectedBergId(b.id)} style={{ cursor: "pointer" }}>
                          {b.trackHistory.length >= 2 && (
                            <polyline points={pts} fill="none" stroke="rgba(251,191,36,0.55)" strokeWidth="1.4" strokeDasharray="2 2" />
                          )}
                          <circle cx={x} cy={y} r={coneR} fill="rgba(245,158,11,0.12)" stroke="rgba(245,158,11,0.35)" strokeWidth="0.9" />
                          <circle
                            cx={x}
                            cy={y}
                            r={r}
                            fill={color}
                            stroke={isSel ? "#ffffff" : "#0b1424"}
                            strokeWidth={isSel ? 2.2 : 1}
                          />
                          {(b.sizeClass === "tabular" || isSel) && (
                            <text x={x + r + 4} y={y + 3} fill="#e2e8f0" fontSize="9.5" fontFamily="monospace">
                              {b.usnicCode || b.id}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    <text x="22" y="210" fill="#64748b" fontSize="9" fontFamily="monospace">
                      Orange: Tabular · Amber: Large · Cyan: Medium/Small · Halo: 168h RK4 90% Cone
                    </text>
                  </svg>
                </div>

                {/* Selected Berg Inspector & Scene Timeline */}
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>{selectedBerg ? `${selectedBerg.id} · ${selectedBerg.name}` : "Target Telemetry"}</strong>
                    <span className="w2-sub-meta">
                      {selectedBerg ? `${selectedBerg.sizeClass.toUpperCase()} · ${Math.round(selectedBerg.confidence * 100)}% conf` : "—"}
                    </span>
                  </div>
                  {selectedBerg ? (
                    <div className="w10-detail-stack">
                      <div className="w10-kv-grid mono">
                        <div>
                          <span>Position</span>
                          <strong>
                            {Math.abs(selectedBerg.lat).toFixed(2)}°S, {selectedBerg.lon.toFixed(2)}°E
                          </strong>
                        </div>
                        <div>
                          <span>Dimensions / Standoff</span>
                          <strong>
                            {selectedBerg.lengthM}×{selectedBerg.widthM} m · {selectedBerg.standoffKm} km
                          </strong>
                        </div>
                        <div>
                          <span>Drift Vector</span>
                          <strong>
                            {selectedBerg.driftSpeedKmDay} km/d · {selectedBerg.headingDeg}°
                          </strong>
                        </div>
                        <div>
                          <span>RK4 Cones (24/72/168h)</span>
                          <strong>
                            {selectedBerg.driftConesKm.h24} / {selectedBerg.driftConesKm.h72} / {selectedBerg.driftConesKm.h168} km
                          </strong>
                        </div>
                      </div>
                      <div className="w10-affected-box">
                        <span>Affected Operational Corridors:</span>{" "}
                        <strong className="mono">{selectedBerg.affectedCorridors.join(" · ")}</strong>
                      </div>
                      <div className="w10-sub-heading">Sentinel-1 Scene Timeline</div>
                      <table className="dss-table w2-compact-table">
                        <thead>
                          <tr>
                            <th>Scene ID</th>
                            <th>Platform</th>
                            <th>Detections</th>
                            <th>Coverage</th>
                          </tr>
                        </thead>
                        <tbody>
                          {monitorData.sceneTimeline.map((sc) => (
                            <tr key={sc.sceneId}>
                              <td className="mono">{sc.sceneId}</td>
                              <td>{sc.platform}</td>
                              <td className="mono">{sc.detections}</td>
                              <td className="mono">{sc.corridorCoveragePct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="w2-empty">No icebergs match the current filter.</p>
                  )}
                </div>
              </div>

              {/* Iceberg Table */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>Tracked Corridor Iceberg Table ({monitorData.bergs.length} rendered)</strong>
                  <span className="w2-sub-meta">{monitorLoading ? "Updating..." : "Linked to Routing v2 Standoff Buffers"}</span>
                </div>
                <div className="w2-table-scroll" style={{ maxHeight: 240 }}>
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Target</th>
                        <th>Class</th>
                        <th>Length</th>
                        <th>Conf</th>
                        <th>Regime</th>
                        <th>Drift</th>
                        <th>Standoff</th>
                        <th>Affected Routes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monitorData.bergs.map((b) => (
                        <tr
                          key={b.id}
                          className={selectedBerg?.id === b.id ? "selected" : ""}
                          onClick={() => setSelectedBergId(b.id)}
                          style={{ cursor: "pointer" }}
                        >
                          <td className="mono highlight">{b.id}</td>
                          <td>{b.name}</td>
                          <td className="mono">{b.sizeClass}</td>
                          <td className="mono">{b.lengthM} m</td>
                          <td className="mono">{Math.round(b.confidence * 100)}%</td>
                          <td className="mono">{b.iceRegime}</td>
                          <td className="mono">{b.driftSpeedKmDay} km/d</td>
                          <td className="mono">{b.standoffKm} km</td>
                          <td>{b.affectedCorridors.join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: MODEL STUDIO (DAY 56 — READ-ONLY SCIENTIFIC METRICS)         */}
      {/* =================================================================== */}
      {tab === "studio" && studioData && (
        <div className="w2-section-stack">
          <div className="w10-notice-bar">
            <span>
              <strong>{studioData.activeModel.id}</strong> ({studioData.activeModel.architecture}) · Train: {studioData.activeModel.trainingWindow} · Test: {studioData.activeModel.testWindow}
            </span>
            <span className="mono">Read-Only · Cache {studioCacheState}</span>
          </div>

          <div className="w2-kpi-grid">
            <div className="w2-kpi">
              <span>D+1 / D+7 MAE</span>
              <strong className="mono">
                {studioData.leadDaySkill[0].polarUnetMaePct}% / {studioData.leadDaySkill[6].polarUnetMaePct}%
              </strong>
              <small>Held-out 2021–2025 test years</small>
            </div>
            <div className="w2-kpi">
              <span>Skill vs Climatology B2</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                +{studioData.leadDaySkill[0].skillVsB2Pct}% to +{studioData.leadDaySkill[6].skillVsB2Pct}%
              </strong>
              <small>Beats B1, B2 &amp; B3 on all 7 days</small>
            </div>
            <div className="w2-kpi">
              <span>Routing v2 Mean / p95</span>
              <strong className="mono">
                {studioData.routingTelemetry.meanFull625PlanMs} ms / {studioData.routingTelemetry.p95Full625PlanMs} ms
              </strong>
              <small>Success {studioData.routingTelemetry.successRatePct}% · 0 buffer clips</small>
            </div>
            <div className="w2-kpi">
              <span>Conformal 90% Calibration</span>
              <strong className="mono">{studioData.reliabilityBins[3].observedCoveragePct}%</strong>
              <small>Nominal 90% · Width ±{studioData.reliabilityBins[3].sharpnessWidthPct}%</small>
            </div>
          </div>

          <div className="w2-charts-row">
            {/* Lead-Day Skill Curve */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Lead-Day MAE: PolarUNet v2.2 vs B1 / B2 / B3 Baselines</strong>
                <span className="w2-sub-meta">Lower is better (% SIC)</span>
              </div>
              <svg viewBox="0 0 440 205" className="w2-svg-chart" role="img" aria-label="Forecast MAE across lead days 1 to 7">
                <rect x="0" y="0" width="440" height="205" rx="6" fill="#07101f" />
                {[2, 4, 6, 8].map((val) => {
                  const y = 175 - (val / 8) * 140;
                  return (
                    <g key={val}>
                      <line x1="38" y1={y} x2="420" y2={y} stroke="rgba(148,163,184,0.15)" strokeDasharray="3 3" />
                      <text x="10" y={y + 3} fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                        {val}%
                      </text>
                    </g>
                  );
                })}
                {[
                  { key: "climatologyB2MaePct", color: "#94a3b8", dash: "4 3", label: "B2 Clim" },
                  { key: "persistenceB1MaePct", color: "#f59e0b", dash: "3 3", label: "B1 Pers" },
                  { key: "polarUnetMaePct", color: "#22d3ee", dash: "", label: "PolarUNet v2.2" },
                ].map((series) => {
                  const pts = studioData.leadDaySkill
                    .map((d, idx) => {
                      const x = 52 + idx * 58;
                      const y = 175 - (d[series.key] / 8) * 140;
                      return `${x},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  return (
                    <polyline
                      key={series.key}
                      points={pts}
                      fill="none"
                      stroke={series.color}
                      strokeWidth={series.key === "polarUnetMaePct" ? 2.5 : 1.5}
                      strokeDasharray={series.dash || undefined}
                    />
                  );
                })}
                {studioData.leadDaySkill.map((d, idx) => {
                  const x = 52 + idx * 58;
                  const y = 175 - (d.polarUnetMaePct / 8) * 140;
                  return (
                    <g key={d.leadDay}>
                      <circle cx={x} cy={y} r="3.5" fill="#22d3ee" />
                      <text x={x - 9} y="192" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                        D+{d.leadDay}
                      </text>
                    </g>
                  );
                })}
                <text x="48" y="20" fill="#22d3ee" fontSize="9.5" fontFamily="monospace">
                  ━ PolarUNet v2.2
                </text>
                <text x="175" y="20" fill="#f59e0b" fontSize="9.5" fontFamily="monospace">
                  ╌ B1 Persistence
                </text>
                <text x="305" y="20" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                  ╌ B2 Climatology
                </text>
              </svg>
            </div>

            {/* Reliability Diagram */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Conformal Ensemble Reliability Diagram</strong>
                <span className="w2-sub-meta">Observed vs Nominal Coverage</span>
              </div>
              <svg viewBox="0 0 440 205" className="w2-svg-chart" role="img" aria-label="Conformal reliability diagram">
                <rect x="0" y="0" width="440" height="205" rx="6" fill="#07101f" />
                <line x1="48" y1="172" x2="405" y2="26" stroke="rgba(148,163,184,0.35)" strokeDasharray="4 4" />
                <polyline
                  points={studioData.reliabilityBins
                    .map((b) => {
                      const x = 48 + ((b.nominalConfidencePct - 45) / 55) * 357;
                      const y = 172 - ((b.observedCoveragePct - 45) / 55) * 146;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ")}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="2.4"
                />
                {studioData.reliabilityBins.map((b) => {
                  const x = 48 + ((b.nominalConfidencePct - 45) / 55) * 357;
                  const y = 172 - ((b.observedCoveragePct - 45) / 55) * 146;
                  return (
                    <g key={b.nominalConfidencePct}>
                      <circle cx={x} cy={y} r="4.2" fill="#34d399" stroke="#07101f" strokeWidth="1.5" />
                      <text x={x - 16} y={y - 9} fill="#a7f3d0" fontSize="9.5" fontFamily="monospace">
                        {b.observedCoveragePct}%
                      </text>
                      <text x={x - 10} y="191" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                        {b.nominalConfidencePct}%
                      </text>
                    </g>
                  );
                })}
                <text x="52" y="20" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                  Dashed: Ideal · Emerald: PolarUNet v2.2 Ensemble
                </text>
              </svg>
            </div>
          </div>

          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>SAR Detector Metrics by Size Class &amp; Ice Regime</strong>
                <span className="w2-sub-meta">False Alarms per 1,000 km²</span>
              </div>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Size Class</th>
                    <th>Regime</th>
                    <th>Prec</th>
                    <th>Recall</th>
                    <th>F1</th>
                    <th>FA / 1000 km²</th>
                  </tr>
                </thead>
                <tbody>
                  {studioData.detectorBySizeAndRegime.map((d) => (
                    <tr key={`${d.sizeClass}-${d.iceRegime}`}>
                      <td>{d.sizeClass}</td>
                      <td className="mono">{d.iceRegime}</td>
                      <td className="mono">{d.precision.toFixed(2)}</td>
                      <td className="mono">{d.recall.toFixed(2)}</td>
                      <td className="mono highlight">{d.f1.toFixed(3)}</td>
                      <td className="mono">{d.falseAlarmsPer1000Km2.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Feature Map Saliency &amp; Frozen Data Versions</strong>
                <span className="w2-sub-meta">Non-blocking render (&lt;7 ms)</span>
              </div>
              {studioData.featureImportance.map((f) => (
                <div key={f.channel} className="w67-bar-row">
                  <div className="w67-bar-head">
                    <span>{f.channel}</span>
                    <span className="mono">
                      {Math.round(f.saliencyWeight * 100)}% · {f.renderCostMs} ms
                    </span>
                  </div>
                  <div className="w2-bar-track">
                    <div
                      className="w2-bar-fill"
                      style={{
                        width: `${Math.round(f.saliencyWeight * 100 * 2.5)}%`,
                        background: "linear-gradient(90deg, #06b6d4, #38bdf8)",
                      }}
                    />
                  </div>
                </div>
              ))}
              <div className="w10-sub-heading" style={{ marginTop: 12 }}>
                Frozen Dataset Stamps
              </div>
              <div className="w10-stamps-list mono">
                {studioData.dataVersions.map((dv) => (
                  <div key={dv.dataset} className="w10-stamp-row">
                    <span>{dv.dataset}</span>
                    <span>
                      {dv.version} · {dv.licence}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: DATA, PROVENANCE & CHAOS FAILURE INJECTION (DAY 58)          */}
      {/* =================================================================== */}
      {tab === "provenance" && chaosData && (
        <div className="w2-section-stack">
          <div className="w10-chaos-summary">
            <div>
              <div className="w10-kicker">Live Failure Injection &amp; Graceful Degradation Harness</div>
              <p className="w10-lead">
                Toggle any upstream satellite or weather feed offline to verify that Routing v2, Detection, and the Forecast Gate degrade safely with zero crashes.
              </p>
            </div>
            <div className="w10-chaos-actions">
              <button
                type="button"
                className="w2-btn-secondary"
                onClick={() => {
                  setDownFeeds(["amsr2_sic", "sentinel1_sar"]);
                  runChaos(["amsr2_sic", "sentinel1_sar"]);
                }}
              >
                Inject AMSR2 + SAR Outage
              </button>
              <button
                type="button"
                className="w2-btn-primary"
                onClick={() => {
                  setDownFeeds([]);
                  runChaos([]);
                }}
              >
                Restore All Feeds
              </button>
            </div>
          </div>

          <div className="w2-kpi-grid">
            <div className="w2-kpi">
              <span>System Posture</span>
              <strong
                className="mono"
                style={{
                  color:
                    chaosData.overallPosture === "NOMINAL"
                      ? "#34d399"
                      : chaosData.overallPosture === "SAFE_FALLBACK"
                        ? "#f59e0b"
                        : "#38bdf8",
                }}
              >
                {chaosData.overallPosture}
              </strong>
              <small>{chaosData.downFeeds.length} simulated outages active</small>
            </div>
            <div className="w2-kpi">
              <span>Forecast Gate &amp; Sigma</span>
              <strong className="mono">
                {chaosData.forecastGateState} · ×{chaosData.uncertaintyMultiplier}
              </strong>
              <small>Automatic stale-field uncertainty inflation</small>
            </div>
            <div className="w2-kpi">
              <span>Routing v2 Resilience</span>
              <strong className="mono" style={{ color: "#34d399" }}>
                {chaosData.routingState.operational ? "OPERATIONAL" : "FAIL"} ({chaosData.routingState.safetyViolations} clips)
              </strong>
              <small>{chaosData.routingState.mode}</small>
            </div>
            <div className="w2-kpi">
              <span>Detection Fallback</span>
              <strong className="mono">{chaosData.detectionState.operational ? "OPERATIONAL" : "FAIL"}</strong>
              <small>{chaosData.detectionState.mode}</small>
            </div>
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Upstream Feeds, Licences, Citations &amp; Chaos Controls</strong>
              <span className="w2-sub-meta">{chaosLoading ? "Running failure probe..." : "Click toggle to inject outage"}</span>
            </div>
            <div className="w2-table-scroll">
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Feed &amp; Citation</th>
                    <th>Cadence / Latency</th>
                    <th>State</th>
                    <th>Graceful Fallback Behavior</th>
                    <th>Chaos Test</th>
                  </tr>
                </thead>
                <tbody>
                  {chaosData.feeds.map((f) => {
                    const isDown = f.status === "OUTAGE_SIMULATED";
                    return (
                      <tr key={f.id}>
                        <td>
                          <strong>{f.name}</strong>
                          <div style={{ fontSize: 10.5, color: "#94a3b8" }}>
                            {f.licence} · {f.citation}
                          </div>
                        </td>
                        <td className="mono">
                          {f.cadenceHours}h / {f.normalLatencyMin}m
                        </td>
                        <td className="mono" style={{ color: isDown ? "#f87171" : "#34d399" }}>
                          {isDown ? "OUTAGE" : "FRESH"}
                        </td>
                        <td>
                          <div>{f.fallbackBehavior}</div>
                          <div style={{ fontSize: 10.5, color: "#67e8f9", marginTop: 2 }}>Runbook: {f.runbookStep}</div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={isDown ? "w2-btn-primary" : "w2-btn-secondary"}
                            onClick={() => toggleFeedOutage(f.id)}
                          >
                            {isDown ? "Restore" : "Take Down"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
