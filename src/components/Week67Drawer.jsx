import React, { useEffect, useState, useCallback, useMemo } from "react";
import { apiUrl } from "../api";

/**
 * ARGOS Weeks 6 & 7 Workbench Drawer (Days 31–42)
 * - Tab 1: Iceberg Monitor, Multi-Scene Timeline, Hungarian/Kalman Tracks, Paginated Detections & Auth-Protected False-Detection Reports
 * - Tab 2: Momentum-Balance Drift v2 (RK4), 100-Member Monte Carlo Percentile Ellipses, Assimilation & 1-7d Drift Hindcast
 * - Tab 3: IMO POLARIS RIO & 4-Layer Combined Risk (with IBCSO UKC & H3 Factor Attribution) + Vessel Profile CRUD Editor
 * - Tab 4: PolarUNet v2.2 (Wind+Temporal), GFS-vs-ERA5 Mismatch, Conformal Calibration, Skill Gate v2, Model Card v2 & Nightly Zarr Pipeline
 */
export default function Week67Drawer({
  onProjectTracksToMap,
  onProjectDriftConesToMap,
  onVesselsChanged,
}) {
  const [tab, setTab] = useState("monitor");

  // Shared in-memory reviewer session (Bearer token kept strictly in React state, never localStorage)
  const [reviewerToken, setReviewerToken] = useState("");
  const [reviewerInfo, setReviewerInfo] = useState(null);
  const [reviewerName, setReviewerName] = useState("Dr. A. Nair (NCPOR)");
  const [reviewerOrg, setReviewerOrg] = useState("NCPOR Polar Ops");
  const [reviewerPasscode, setReviewerPasscode] = useState("");
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [authError, setAuthError] = useState(null);

  // Tab 1: Tracks, Scene Timeline, Paginated Detections, False-Detection Queue
  const [tracksData, setTracksData] = useState(null);
  const [timelineScenes, setTimelineScenes] = useState([]);
  const [selectedSceneId, setSelectedSceneId] = useState("");
  const [minSizeM, setMinSizeM] = useState("0");
  const [minConf, setMinConf] = useState("0");
  const [detPage, setDetPage] = useState(1);
  const [detectionsData, setDetectionsData] = useState(null);
  const [reportsData, setReportsData] = useState(null);
  const [reportDraft, setReportDraft] = useState({
    detectionId: "",
    trackId: "",
    reason: "Sea-ice pressure ridge false alarm",
    notes: "",
  });
  const [reportMsg, setReportMsg] = useState(null);

  // Tab 2: RK4 Momentum Drift v2 & 100-Member Monte Carlo Ensemble
  const [driftBergId, setDriftBergId] = useState("TRK-01");
  const [driftMembers, setDriftMembers] = useState(100);
  const [driftSicPct, setDriftSicPct] = useState(38);
  const [driftWindU, setDriftWindU] = useState(-11.5);
  const [driftWindV, setDriftWindV] = useState(3.4);
  const [driftResult, setDriftResult] = useState(null);
  const [driftLoading, setDriftLoading] = useState(false);
  const [assimMsg, setAssimMsg] = useState(null);

  // Tab 3: POLARIS RIO, 4-Layer Risk & Vessel Profile CRUD
  const [polarisMeta, setPolarisMeta] = useState(null);
  const [riskInput, setRiskInput] = useState({
    iceClass: "PC6",
    sicPct: 62,
    thicknessProxyM: 1.15,
    nearestBergDistNm: 7.5,
    bergDensityPer100Km2: 1.6,
    windSpeedMs: 14.2,
    sigWaveHeightM: 2.8,
    ibcsoDepthM: 320,
    vesselDraftM: 6.4,
    currentSpeedMs: 0.34,
    wIce: 0.4,
    wBerg: 0.3,
    wWeather: 0.18,
    wOcean: 0.12,
  });
  const [riskResult, setRiskResult] = useState(null);
  const [vessels, setVessels] = useState([]);
  const [editingVesselId, setEditingVesselId] = useState(null);
  const [vesselForm, setVesselForm] = useState({
    name: "",
    iceClass: "PC5",
    openWaterSpeedKmh: 24,
    draftM: 7.2,
    maxSic: 0.8,
    maxIceThicknessM: 1.8,
    fuelBurnTpd: 20,
    fuelCapacityT: 1400,
  });
  const [vesselMsg, setVesselMsg] = useState(null);

  // Tab 4: Hindcasts, v2.2, Conformal Calibration, Skill Gate v2 & Nightly Zarr Pipeline
  const [hindcastReport, setHindcastReport] = useState(null);
  const [nightlyData, setNightlyData] = useState(null);
  const [triggeringNightly, setTriggeringNightly] = useState(false);

  const loadMonitorData = useCallback(async () => {
    try {
      const [tRes, sRes, rRes] = await Promise.all([
        fetch(apiUrl("/api/v1/tracks")),
        fetch(apiUrl("/api/v1/scenes/timeline")),
        fetch(apiUrl("/api/v1/reports")),
      ]);
      if (tRes.ok) setTracksData(await tRes.json());
      if (sRes.ok) {
        const sJson = await sRes.json();
        setTimelineScenes(sJson.scenes || []);
      }
      if (rRes.ok) {
        const rJson = await rRes.json();
        setReportsData(rJson);
        setRequiresPasscode(Boolean(rJson.requiresPasscode));
      }
    } catch {
      // handled in UI state
    }
  }, []);

  const loadDetections = useCallback(
    async (page = detPage, sceneId = selectedSceneId, size = minSizeM, conf = minConf) => {
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: "6",
        });
        if (sceneId) qs.set("sceneId", sceneId);
        if (Number(size) > 0) qs.set("minSizeM", size);
        if (Number(conf) > 0) qs.set("minConf", conf);
        const res = await fetch(apiUrl(`/api/v1/detections?${qs.toString()}`));
        if (res.ok) setDetectionsData(await res.json());
      } catch {
        // ignore transient network errors
      }
    },
    [detPage, selectedSceneId, minSizeM, minConf]
  );

  const runDriftSimulation = useCallback(
    async (overrides = {}) => {
      setDriftLoading(true);
      try {
        const payload = {
          bergId: overrides.bergId ?? driftBergId,
          ensembleMembers: overrides.ensembleMembers ?? driftMembers,
          sicPct: overrides.sicPct ?? driftSicPct,
          windU: overrides.windU ?? driftWindU,
          windV: overrides.windV ?? driftWindV,
          horizonHours: 168,
        };
        const res = await fetch(apiUrl("/api/v1/drift/ensemble"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          setDriftResult(data);
        }
      } catch {
        // handled silently in UI state
      } finally {
        setDriftLoading(false);
      }
    },
    [driftBergId, driftMembers, driftSicPct, driftWindU, driftWindV]
  );

  const evaluatePolarisRisk = useCallback(
    async (input = riskInput) => {
      try {
        const res = await fetch(apiUrl("/api/v1/risk/polaris"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            iceClass: input.iceClass,
            sicPct: Number(input.sicPct),
            thicknessProxyM: Number(input.thicknessProxyM),
            nearestBergDistNm: Number(input.nearestBergDistNm),
            bergDensityPer100Km2: Number(input.bergDensityPer100Km2),
            windSpeedMs: Number(input.windSpeedMs),
            sigWaveHeightM: Number(input.sigWaveHeightM),
            ibcsoDepthM: Number(input.ibcsoDepthM),
            vesselDraftM: Number(input.vesselDraftM),
            currentSpeedMs: Number(input.currentSpeedMs),
            weights: {
              ice: Number(input.wIce),
              berg: Number(input.wBerg),
              weather: Number(input.wWeather),
              ocean: Number(input.wOcean),
            },
          }),
        });
        if (res.ok) setRiskResult(await res.json());
      } catch {
        // handled silently
      }
    },
    [riskInput]
  );

  const loadVessels = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/v1/vessels"));
      if (res.ok) {
        const data = await res.json();
        setVessels(data.vessels || []);
        if (onVesselsChanged) onVesselsChanged(data.vessels || []);
      }
    } catch {
      // ignore
    }
  }, [onVesselsChanged]);

  const loadHindcastAndNightly = useCallback(async () => {
    try {
      const [hRes, nRes, pRes] = await Promise.all([
        fetch(apiUrl("/api/v1/metrics/hindcasts")),
        fetch(apiUrl("/api/v1/pipeline/nightly")),
        fetch(apiUrl("/api/v1/risk/polaris")),
      ]);
      if (hRes.ok) setHindcastReport(await hRes.json());
      if (nRes.ok) setNightlyData(await nRes.json());
      if (pRes.ok) {
        const pJson = await pRes.json();
        setPolarisMeta(pJson);
        if (pJson.sampleEvaluation) setRiskResult(pJson.sampleEvaluation);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadMonitorData();
    loadDetections(1, "", "0", "0");
    runDriftSimulation();
    loadVessels();
    loadHindcastAndNightly();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startReviewerSession = async (e) => {
    if (e) e.preventDefault();
    setAuthError(null);
    try {
      const res = await fetch(apiUrl("/api/v1/auth/reviewer-session"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewerName,
          organization: reviewerOrg,
          passcode: reviewerPasscode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error?.message || "Failed to start reviewer session.");
        return;
      }
      setReviewerToken(data.token);
      setReviewerInfo({ name: data.reviewerName, org: data.organization });
      setReviewerPasscode("");
    } catch {
      setAuthError("Network error while creating reviewer session.");
    }
  };

  const submitFalseDetectionReport = async (e) => {
    e.preventDefault();
    setReportMsg(null);
    if (!reviewerToken) {
      setReportMsg({ ok: false, text: "Start a reviewer session above before submitting a report." });
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/v1/reports"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${reviewerToken}`,
        },
        body: JSON.stringify(reportDraft),
      });
      const data = await res.json();
      if (!res.ok) {
        setReportMsg({ ok: false, text: data?.error?.message || "Report submission rejected." });
        return;
      }
      setReportMsg({
        ok: true,
        text: `Queued ${data.report.reportId} for ${data.report.detectionId} (${data.queueCount} in queue).`,
      });
      setReportDraft((prev) => ({ ...prev, notes: "" }));
      loadMonitorData();
    } catch {
      setReportMsg({ ok: false, text: "Network error submitting report." });
    }
  };

  const handleAssimilateFix = async () => {
    setAssimMsg(null);
    try {
      const res = await fetch(apiUrl("/api/v1/drift/assimilate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bergId: driftBergId }),
      });
      if (res.ok) {
        const data = await res.json();
        setAssimMsg(data.note);
        await loadMonitorData();
        await runDriftSimulation({ bergId: driftBergId });
      }
    } catch {
      setAssimMsg("Failed to assimilate SAR fix.");
    }
  };

  const handleVesselSubmit = async (e) => {
    e.preventDefault();
    setVesselMsg(null);
    if (!reviewerToken) {
      setVesselMsg({ ok: false, text: "Unlock Reviewer Session above to create or edit vessels." });
      return;
    }
    const isEdit = Boolean(editingVesselId);
    const url = isEdit ? `/api/v1/vessels/${encodeURIComponent(editingVesselId)}` : "/api/v1/vessels";
    try {
      const res = await fetch(apiUrl(url), {
        method: isEdit ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${reviewerToken}`,
        },
        body: JSON.stringify({
          ...vesselForm,
          openWaterSpeedKmh: Number(vesselForm.openWaterSpeedKmh),
          draftM: Number(vesselForm.draftM),
          maxSic: Number(vesselForm.maxSic),
          maxIceThicknessM: Number(vesselForm.maxIceThicknessM),
          fuelBurnTpd: Number(vesselForm.fuelBurnTpd),
          fuelCapacityT: Number(vesselForm.fuelCapacityT),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = data?.error?.fieldErrors?.map((f) => `${f.field}: ${f.message}`).join(" ") || data?.error?.message;
        setVesselMsg({ ok: false, text: detail || "Vessel save failed." });
        return;
      }
      setVesselMsg({
        ok: true,
        text: isEdit ? `Updated ${data.vessel.name}.` : `Added ${data.vessel.name} (${data.vessel.iceClass}).`,
      });
      setEditingVesselId(null);
      setVesselForm({
        name: "",
        iceClass: "PC5",
        openWaterSpeedKmh: 24,
        draftM: 7.2,
        maxSic: 0.8,
        maxIceThicknessM: 1.8,
        fuelBurnTpd: 20,
        fuelCapacityT: 1400,
      });
      loadVessels();
    } catch {
      setVesselMsg({ ok: false, text: "Network error saving vessel." });
    }
  };

  const handleDeleteVessel = async (vesselId, name) => {
    setVesselMsg(null);
    if (!reviewerToken) {
      setVesselMsg({ ok: false, text: "Unlock Reviewer Session above to delete vessel profiles." });
      return;
    }
    try {
      const res = await fetch(apiUrl(`/api/v1/vessels/${encodeURIComponent(vesselId)}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${reviewerToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setVesselMsg({ ok: false, text: data?.error?.message || "Delete rejected." });
        return;
      }
      setVesselMsg({ ok: true, text: `Deleted vessel ${name}.` });
      loadVessels();
    } catch {
      setVesselMsg({ ok: false, text: "Network error deleting vessel." });
    }
  };

  const triggerNightlyRun = async () => {
    setTriggeringNightly(true);
    try {
      const res = await fetch(apiUrl("/api/v1/pipeline/nightly/run"), { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setNightlyData((prev) => ({
          ...(prev || {}),
          latestRun: data.latestRun,
          history: data.history,
        }));
      }
    } finally {
      setTriggeringNightly(false);
    }
  };

  // Compute SVG projection bounds for the 100-member drift ensemble plot
  const driftSvgGeom = useMemo(() => {
    if (!driftResult) return null;
    const allPts = [
      ...driftResult.meanTrack,
      ...driftResult.baseline2PctTrack,
      ...driftResult.ellipses.flatMap((e) => e.polygonCoords.map(([lon, lat]) => ({ lon, lat }))),
    ];
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const p of allPts) {
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
    }
    const padLon = Math.max(0.35, (maxLon - minLon) * 0.14);
    const padLat = Math.max(0.18, (maxLat - minLat) * 0.16);
    minLon -= padLon;
    maxLon += padLon;
    minLat -= padLat;
    maxLat += padLat;

    const W = 440;
    const H = 220;
    const proj = (lon, lat) => [
      24 + ((lon - minLon) / Math.max(0.001, maxLon - minLon)) * (W - 48),
      H - 22 - ((lat - minLat) / Math.max(0.001, maxLat - minLat)) * (H - 42),
    ];

    const toPolyline = (pts) => pts.map((p) => proj(p.lon, p.lat).map((v) => v.toFixed(1)).join(",")).join(" ");
    const toRing = (coords) => coords.map(([lon, lat]) => proj(lon, lat).map((v) => v.toFixed(1)).join(",")).join(" ");

    return { W, H, proj, toPolyline, toRing, minLon, maxLon, minLat, maxLat };
  }, [driftResult]);

  return (
    <div className="w2-workbench mvp-workbench">
      {/* Model & Gate Operational Status Bar (Week 7 Day 39 [E]) */}
      <div className="w67-status-strip">
        <div className="w67-status-pill ok">
          <span className="w67-dot" />
          <strong>PolarUNet v2.2 · 5-Member ONNX</strong>
          <span>Skill Gate: ACTIVE (+33.5% vs B2)</span>
        </div>
        <div className="w67-status-pill info">
          <strong>Momentum Drift v2 (RK4 · 100 Members)</strong>
          <span>OSI SAF Ice-Drift &gt;85% SIC</span>
        </div>
        <div className="w67-status-pill warn">
          <strong>POLARIS RIO</strong>
          <span>Seasonal Thickness Proxy · NCPOR Reviewed</span>
        </div>
      </div>

      {/* 4 Primary Week 6–7 Tabs */}
      <div className="w2-tabs" role="tablist" aria-label="Weeks 6 and 7 Iceberg Tracking, Drift and Risk Views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "monitor"}
          className={`w2-tab ${tab === "monitor" ? "active" : ""}`}
          onClick={() => setTab("monitor")}
        >
          01. Iceberg Monitor &amp; Tracks
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "drift"}
          className={`w2-tab ${tab === "drift" ? "active" : ""}`}
          onClick={() => setTab("drift")}
        >
          02. Momentum Drift v2 &amp; Cones
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "polaris"}
          className={`w2-tab ${tab === "polaris" ? "active" : ""}`}
          onClick={() => setTab("polaris")}
        >
          03. POLARIS Risk &amp; Vessel CRUD
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "v22"}
          className={`w2-tab ${tab === "v22" ? "active" : ""}`}
          onClick={() => setTab("v22")}
        >
          04. v2.2 Ensembles, Gate &amp; Nightly Ops
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: ICEBERG MONITOR, SCENE TIMELINE, TRACKS & REPORTS AUTH      */}
      {/* ================================================================= */}
      {tab === "monitor" && (
        <div className="w2-section">
          {/* Scene Timeline Scrubber (Day 33 [E, F]) */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Multi-Scene Sentinel-1 Acquisition Timeline (Prydz Bay → Maitri)</strong>
              <div className="w2-action-row">
                <button
                  type="button"
                  className="w2-btn-secondary"
                  onClick={() => {
                    setSelectedSceneId("");
                    setDetPage(1);
                    loadDetections(1, "", minSizeM, minConf);
                  }}
                >
                  All 5 Scenes
                </button>
                <button
                  type="button"
                  className="w2-btn-primary"
                  onClick={() => tracksData?.tracks && onProjectTracksToMap && onProjectTracksToMap(tracksData.tracks)}
                >
                  Project Tracks to 2D Chart
                </button>
              </div>
            </div>
            <div className="w67-timeline-strip">
              {timelineScenes.map((sc) => {
                const active = selectedSceneId === sc.sceneId;
                return (
                  <button
                    key={sc.sceneId}
                    type="button"
                    className={`w67-scene-chip ${active ? "active" : ""}`}
                    onClick={() => {
                      const next = active ? "" : sc.sceneId;
                      setSelectedSceneId(next);
                      setDetPage(1);
                      loadDetections(1, next, minSizeM, minConf);
                    }}
                  >
                    <span className="mono">{sc.acquiredAt.slice(0, 10)}</span>
                    <strong>{sc.platform}</strong>
                    <small>
                      {sc.detectionCount} dets · {sc.meanSicPct}% SIC · {sc.windMs} m/s
                    </small>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Linked Iceberg Tracks (Hungarian + Kalman + USNIC + Split/Merge) */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>
                Linked Iceberg Tracks ({tracksData?.summary?.totalTracks ?? 0} Tracks ·{" "}
                {tracksData?.summary?.usnicMatched ?? 0} USNIC Matched ·{" "}
                {tracksData?.summary?.splitsFlagged ?? 0} Split ·{" "}
                {tracksData?.summary?.mergesFlagged ?? 0} Merge)
              </strong>
              <span className="w2-sub-meta">Hungarian Assignment + 2D Kalman Smoother</span>
            </div>
            <div className="w2-table-scroll">
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Track</th>
                    <th>USNIC / BYU Match</th>
                    <th>Status / Event</th>
                    <th>Latest Pos</th>
                    <th>Length / Draft</th>
                    <th>Kalman Velocity</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(tracksData?.tracks || []).map((t) => (
                    <tr key={t.trackId}>
                      <td className="mono">
                        <strong>{t.trackId}</strong>
                        <div style={{ fontSize: 10, color: "#94a3b8" }}>{t.points.length} scenes</div>
                      </td>
                      <td>
                        {t.usnicName ? (
                          <span className="w67-badge cyan">{t.usnicName}</span>
                        ) : (
                          <span style={{ color: "#94a3b8" }}>SAR-only target</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`w67-badge ${
                            t.status === "SPLIT" ? "amber" : t.status === "MERGED" ? "purple" : "green"
                          }`}
                        >
                          {t.status}
                        </span>
                        {t.eventNote && (
                          <div style={{ fontSize: 10, color: "#cbd5e1", marginTop: 2 }}>{t.eventNote}</div>
                        )}
                      </td>
                      <td className="mono">
                        {t.latestLat.toFixed(2)}°, {t.latestLon.toFixed(2)}°
                      </td>
                      <td className="mono">
                        {t.lengthM >= 1000 ? `${(t.lengthM / 1000).toFixed(1)} km` : `${t.lengthM} m`} / {t.draftM} m
                      </td>
                      <td className="mono">
                        {t.kalmanSpeedKmPerDay} km/d · {t.kalmanBearingDeg}°
                      </td>
                      <td>
                        <button
                          type="button"
                          className="w2-btn-secondary"
                          onClick={() => {
                            setDriftBergId(t.trackId);
                            setTab("drift");
                            runDriftSimulation({ bergId: t.trackId });
                          }}
                        >
                          Drift Cone
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Filterable / Paginated Detections Table + Auth-Protected False-Detection Report Queue */}
          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Paginated Detections Table ({detectionsData?.pagination?.total ?? 0} total)</strong>
                <div className="w2-action-row">
                  <select
                    aria-label="Filter Minimum Size"
                    value={minSizeM}
                    onChange={(e) => {
                      setMinSizeM(e.target.value);
                      setDetPage(1);
                      loadDetections(1, selectedSceneId, e.target.value, minConf);
                    }}
                  >
                    <option value="0">All Sizes</option>
                    <option value="120">≥ 120 m (Medium+)</option>
                    <option value="500">≥ 500 m (Large+)</option>
                    <option value="2000">≥ 2 km (Tabular)</option>
                  </select>
                  <select
                    aria-label="Filter Minimum Confidence"
                    value={minConf}
                    onChange={(e) => {
                      setMinConf(e.target.value);
                      setDetPage(1);
                      loadDetections(1, selectedSceneId, minSizeM, e.target.value);
                    }}
                  >
                    <option value="0">Any Confidence</option>
                    <option value="0.75">Conf ≥ 75%</option>
                    <option value="0.9">Conf ≥ 90%</option>
                  </select>
                </div>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>ID / Track</th>
                      <th>Date</th>
                      <th>Size / Class</th>
                      <th>HH / HV</th>
                      <th>Conf</th>
                      <th>Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detectionsData?.items || []).map((d) => (
                      <tr key={d.id}>
                        <td className="mono">
                          {d.id} · {d.trackId}
                        </td>
                        <td className="mono">{d.acquiredAt.slice(0, 10)}</td>
                        <td className="mono">
                          {d.lengthM} m <small style={{ color: "#94a3b8" }}>({d.sizeClass.split(" ")[0]})</small>
                        </td>
                        <td className="mono">
                          {d.hhDb}/{d.hvDb}
                        </td>
                        <td className="mono" style={{ color: d.confidence >= 0.85 ? "#34d399" : "#f59e0b" }}>
                          {Math.round(d.confidence * 100)}%
                        </td>
                        <td>
                          <button
                            type="button"
                            className="w2-btn-secondary"
                            onClick={() =>
                              setReportDraft((prev) => ({
                                ...prev,
                                detectionId: d.id,
                                trackId: d.trackId,
                              }))
                            }
                          >
                            Report False
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {detectionsData?.pagination && (
                <div className="w67-pager">
                  <button
                    type="button"
                    className="w2-btn-secondary"
                    disabled={detectionsData.pagination.page <= 1}
                    onClick={() => {
                      const next = detectionsData.pagination.page - 1;
                      setDetPage(next);
                      loadDetections(next, selectedSceneId, minSizeM, minConf);
                    }}
                  >
                    ← Prev
                  </button>
                  <span className="mono">
                    Page {detectionsData.pagination.page} / {detectionsData.pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    className="w2-btn-secondary"
                    disabled={detectionsData.pagination.page >= detectionsData.pagination.totalPages}
                    onClick={() => {
                      const next = detectionsData.pagination.page + 1;
                      setDetPage(next);
                      loadDetections(next, selectedSceneId, minSizeM, minConf);
                    }}
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>

            {/* Reviewer Auth Stub + False-Detection Labeling Queue (Day 35 [C, E, F]) */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>False-Detection Report &amp; Labeling Queue</strong>
                <span className="w2-sub-meta">
                  {reviewerInfo ? `Signed in: ${reviewerInfo.name}` : "Auth Required (Bearer Session)"}
                </span>
              </div>

              {!reviewerToken ? (
                <form className="w67-auth-box" onSubmit={startReviewerSession}>
                  <div className="w67-inline-grid">
                    <label>
                      Reviewer Name
                      <input
                        type="text"
                        value={reviewerName}
                        onChange={(e) => setReviewerName(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Organization
                      <input
                        type="text"
                        value={reviewerOrg}
                        onChange={(e) => setReviewerOrg(e.target.value)}
                      />
                    </label>
                    {requiresPasscode && (
                      <label>
                        Server Passcode
                        <input
                          type="password"
                          value={reviewerPasscode}
                          onChange={(e) => setReviewerPasscode(e.target.value)}
                          placeholder="Configured ARGOS_REVIEWER_TOKEN"
                        />
                      </label>
                    )}
                  </div>
                  <div className="w2-action-row" style={{ marginTop: 8 }}>
                    <button type="submit" className="w2-btn-primary">
                      Start Reviewer Session
                    </button>
                    {authError && <span className="mvp-error-inline">{authError}</span>}
                  </div>
                </form>
              ) : (
                <form className="w67-report-form" onSubmit={submitFalseDetectionReport}>
                  <div className="w67-inline-grid">
                    <label>
                      Detection ID
                      <input
                        type="text"
                        placeholder="e.g. DET-006"
                        value={reportDraft.detectionId}
                        onChange={(e) =>
                          setReportDraft((p) => ({ ...p, detectionId: e.target.value }))
                        }
                        required
                      />
                    </label>
                    <label>
                      False-Positive Reason
                      <input
                        type="text"
                        value={reportDraft.reason}
                        onChange={(e) => setReportDraft((p) => ({ ...p, reason: e.target.value }))}
                        required
                      />
                    </label>
                  </div>
                  <div className="w2-action-row" style={{ marginTop: 8 }}>
                    <input
                      type="text"
                      aria-label="Reviewer Notes"
                      placeholder="Optional Sentinel-2 or ship radar cross-check note..."
                      value={reportDraft.notes}
                      onChange={(e) => setReportDraft((p) => ({ ...p, notes: e.target.value }))}
                      style={{ flex: 1 }}
                    />
                    <button type="submit" className="w2-btn-primary">
                      Submit to Queue
                    </button>
                  </div>
                  {reportMsg && (
                    <div
                      className={reportMsg.ok ? "w67-ok-inline" : "mvp-error-inline"}
                      style={{ marginTop: 6 }}
                    >
                      {reportMsg.text}
                    </div>
                  )}
                </form>
              )}

              <div className="w2-table-scroll" style={{ marginTop: 10 }}>
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Report</th>
                      <th>Detection</th>
                      <th>Reason &amp; Reviewer</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(reportsData?.reports || []).map((r) => (
                      <tr key={r.reportId}>
                        <td className="mono">{r.reportId}</td>
                        <td className="mono">{r.detectionId}</td>
                        <td>
                          {r.reason}
                          <div style={{ fontSize: 10, color: "#94a3b8" }}>
                            {r.reportedBy} ({r.organization})
                          </div>
                        </td>
                        <td>
                          <span className="w67-badge amber">{r.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Day 41 [C]: Hard-Negative Mining & Multi-Scale Small-Berg Recall */}
          {hindcastReport?.smallBergHardNegativeReport && (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Size-Stratified Recall (Hard-Negative Mining + Multi-Scale 256/512px Tiles)</strong>
                <span className="w2-sub-meta">LightGBM-BergObj-v1.2 · Day 41 Evaluation</span>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Size Class</th>
                      <th>Week 2 Recall</th>
                      <th>Week 7 Multi-Scale Recall</th>
                      <th>Precision</th>
                      <th>Operational Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hindcastReport.smallBergHardNegativeReport.sizeStratifiedRecall.map((row) => (
                      <tr key={row.sizeClass}>
                        <td>
                          <strong>{row.sizeClass}</strong>
                        </td>
                        <td className="mono">{Math.round(row.baselineRecall * 100)}%</td>
                        <td
                          className="mono"
                          style={{ color: row.week7Recall >= 0.8 ? "#34d399" : "#f59e0b" }}
                        >
                          {Math.round(row.week7Recall * 100)}%
                        </td>
                        <td className="mono">{Math.round(row.precision * 100)}%</td>
                        <td>{row.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: MOMENTUM-BALANCE DRIFT v2 (RK4) + 100-MEMBER ENSEMBLE      */}
      {/* ================================================================= */}
      {tab === "drift" && (
        <div className="w2-section">
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label htmlFor="w67-drift-berg">Tracked Iceberg Target</label>
              <select
                id="w67-drift-berg"
                value={driftBergId}
                onChange={(e) => {
                  setDriftBergId(e.target.value);
                  runDriftSimulation({ bergId: e.target.value });
                }}
              >
                {(tracksData?.tracks || []).map((t) => (
                  <option key={t.trackId} value={t.trackId}>
                    {t.trackId} · {t.usnicName || `${t.lengthM}m SAR Berg`} (draft {t.draftM}m)
                  </option>
                ))}
              </select>
            </div>

            <div className="w2-control-group">
              <label>
                Local SIC Assimilation: <strong className="mono">{driftSicPct}%</strong>{" "}
                {driftSicPct > 85 ? "(OSI SAF Pack-Ice Drift)" : "(5-Force RK4 Open Momentum)"}
              </label>
              <input
                type="range"
                aria-label="Local Sea Ice Concentration Percent"
                min={0}
                max={98}
                step={2}
                value={driftSicPct}
                onChange={(e) => setDriftSicPct(Number(e.target.value))}
              />
              <div className="w2-action-row">
                <select
                  aria-label="Ensemble Members"
                  value={driftMembers}
                  onChange={(e) => setDriftMembers(Number(e.target.value))}
                >
                  <option value={100}>100 Members (Full Monte Carlo)</option>
                  <option value={30}>30 Members (Fast Fallback)</option>
                </select>
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={driftLoading}
                  onClick={() => runDriftSimulation()}
                >
                  {driftLoading ? "Integrating..." : "Run RK4 Ensemble"}
                </button>
              </div>
            </div>

            <div className="w2-control-group">
              <label>State Assimilation &amp; 2D Map Overlay</label>
              <div className="w2-action-row">
                <button type="button" className="w2-btn-secondary" onClick={handleAssimilateFix}>
                  Assimilate New SAR Fix
                </button>
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={!driftResult}
                  onClick={() =>
                    driftResult && onProjectDriftConesToMap && onProjectDriftConesToMap(driftResult)
                  }
                >
                  Project Cones to 2D Chart
                </button>
              </div>
              {assimMsg && <small style={{ color: "#34d399" }}>{assimMsg}</small>}
            </div>
          </div>

          {driftResult && (
            <>
              <div className="w2-kpi-grid">
                <div className="w2-kpi">
                  <span>Physics Regime</span>
                  <strong style={{ color: driftResult.regime === "PACK_ICE_DRIFT" ? "#f59e0b" : "#38bdf8" }}>
                    {driftResult.regime === "PACK_ICE_DRIFT" ? "OSI SAF Ice-Drift" : "5-Force RK4"}
                  </strong>
                  <small>{driftResult.memberCount} Monte Carlo members</small>
                </div>
                <div className="w2-kpi">
                  <span>Depth-Avg CMEMS Current</span>
                  <strong className="mono">
                    {driftResult.depthAveragedCurrent.uBar}, {driftResult.depthAveragedCurrent.vBar} m/s
                  </strong>
                  <small>Ekman veer {driftResult.depthAveragedCurrent.ekmanVeerDeg}° over keel</small>
                </div>
                <div className="w2-kpi">
                  <span>7-Day 90% Cone Semi-Major</span>
                  <strong className="mono">
                    {driftResult.ellipses.find((e) => e.horizonHours === 168 && e.percentile === 90)
                      ?.semiMajorKm ?? "—"}{" "}
                    km
                  </strong>
                  <small>50% / 75% / 90% nested ellipses</small>
                </div>
                <div className="w2-kpi">
                  <span>Drift API Cache</span>
                  <strong className="mono" style={{ color: driftResult.cacheStatus === "HIT" ? "#34d399" : "#38bdf8" }}>
                    {driftResult.cacheStatus || "MISS"} · {driftResult.computeMs} ms
                  </strong>
                  <small>Keyed by bergId · date · forcing</small>
                </div>
              </div>

              <div className="w2-charts-row">
                {/* 100-Member Ensemble & Percentile Ellipses SVG */}
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>
                      100-Member Trajectory Plume &amp; Percentile Ellipses ({driftResult.bergName})
                    </strong>
                    <span className="w2-sub-meta">Coriolis + Air/Water Drag + Wave + Slope (RK4)</span>
                  </div>
                  {driftSvgGeom && (
                    <svg
                      viewBox={`0 0 ${driftSvgGeom.W} ${driftSvgGeom.H}`}
                      className="w3-cost-svg"
                      role="img"
                      aria-label="100-Member Momentum Drift Ensemble Percentile Cones"
                    >
                      {/* Representative ensemble member tracks */}
                      {driftResult.sampleMemberTracks.map((trk, idx) => (
                        <polyline
                          key={idx}
                          points={driftSvgGeom.toPolyline(trk)}
                          fill="none"
                          stroke="#38bdf8"
                          strokeOpacity="0.22"
                          strokeWidth="1"
                        />
                      ))}
                      {/* Nested 90%, 75%, 50% percentile ellipses at 72h and 168h */}
                      {driftResult.ellipses
                        .filter((e) => e.horizonHours === 72 || e.horizonHours === 168)
                        .sort((a, b) => b.percentile - a.percentile)
                        .map((e, idx) => (
                          <polygon
                            key={`${e.horizonHours}-${e.percentile}-${idx}`}
                            points={driftSvgGeom.toRing(e.polygonCoords)}
                            fill={
                              e.percentile === 90
                                ? "rgba(245, 158, 11, 0.10)"
                                : e.percentile === 75
                                  ? "rgba(56, 189, 248, 0.14)"
                                  : "rgba(52, 211, 153, 0.18)"
                            }
                            stroke={
                              e.percentile === 90
                                ? "#f59e0b"
                                : e.percentile === 75
                                  ? "#38bdf8"
                                  : "#34d399"
                            }
                            strokeWidth={e.percentile === 90 ? "1.2" : "1"}
                            strokeDasharray={e.percentile === 90 ? "4 3" : undefined}
                          />
                        ))}
                      {/* 2% Wind-Leeway Baseline */}
                      <polyline
                        points={driftSvgGeom.toPolyline(driftResult.baseline2PctTrack)}
                        fill="none"
                        stroke="#fb7185"
                        strokeWidth="1.6"
                        strokeDasharray="5 3"
                      />
                      {/* Ensemble Mean RK4 Track */}
                      <polyline
                        points={driftSvgGeom.toPolyline(driftResult.meanTrack)}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="2.4"
                      />
                      {/* Origin Marker */}
                      {(() => {
                        const [sx, sy] = driftSvgGeom.proj(
                          driftResult.meanTrack[0].lon,
                          driftResult.meanTrack[0].lat
                        );
                        return <circle cx={sx} cy={sy} r="4.5" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />;
                      })()}
                      <text x="12" y="14" fill="#22d3ee" fontSize="9.5" fontFamily="monospace">
                        ― RK4 Mean
                      </text>
                      <text x="90" y="14" fill="#fb7185" fontSize="9.5" fontFamily="monospace">
                        ┄ 2% Rule
                      </text>
                      <text x="168" y="14" fill="#34d399" fontSize="9.5" fontFamily="monospace">
                        ● P50
                      </text>
                      <text x="214" y="14" fill="#38bdf8" fontSize="9.5" fontFamily="monospace">
                        ● P75
                      </text>
                      <text x="260" y="14" fill="#f59e0b" fontSize="9.5" fontFamily="monospace">
                        ● P90 Cone (72h &amp; 168h)
                      </text>
                    </svg>
                  )}
                </div>

                {/* 1–7 Day Drift Hindcast Table (Day 40 [C]) */}
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>1–7 Day Drift Hindcast Position Error (km)</strong>
                    <span className="w2-sub-meta">Tracked Bergs · Drift v2 vs Baselines</span>
                  </div>
                  <div className="w2-table-scroll">
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Lead</th>
                          <th>Momentum v2 (RK4)</th>
                          <th>2% Wind Rule</th>
                          <th>Const Velocity</th>
                          <th>Gain vs 2%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(hindcastReport?.driftHindcast1to7d || []).map((row) => (
                          <tr key={row.day}>
                            <td className="mono">+{row.day}d</td>
                            <td className="mono" style={{ color: "#34d399", fontWeight: 700 }}>
                              {row.momentumV2Km} km
                            </td>
                            <td className="mono">{row.wind2PctKm} km</td>
                            <td className="mono" style={{ color: "#94a3b8" }}>
                              {row.constVelKm} km
                            </td>
                            <td className="mono" style={{ color: "#38bdf8" }}>
                              -{row.improvementVs2Pct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {hindcastReport?.routeDriftSensitivity && (
                    <p className="w67-note-box">
                      <strong>Route Sensitivity to Drift Uncertainty:</strong>{" "}
                      {hindcastReport.routeDriftSensitivity.note} (P50:{" "}
                      {hindcastReport.routeDriftSensitivity.p50DetourNm} NM · P75:{" "}
                      {hindcastReport.routeDriftSensitivity.p75DetourNm} NM · P90:{" "}
                      {hindcastReport.routeDriftSensitivity.p90DetourNm} NM).
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: IMO POLARIS RIO, FOUR RISK LAYERS & VESSEL PROFILE CRUD    */}
      {/* ================================================================= */}
      {tab === "polaris" && (
        <div className="w2-section">
          <div className="w2-controls-grid">
            <div className="w2-control-group">
              <label htmlFor="w67-ice-class">IMO Polar Class &amp; Ice Proxy</label>
              <select
                id="w67-ice-class"
                value={riskInput.iceClass}
                onChange={(e) => {
                  const next = { ...riskInput, iceClass: e.target.value };
                  setRiskInput(next);
                  evaluatePolarisRisk(next);
                }}
              >
                <option value="PC3">PC3 — Heavy Escort Icebreaker</option>
                <option value="PC5">PC5 — Polar Supply &amp; Research (Agulhas II)</option>
                <option value="PC6">PC6 — Ice-Strengthened Research Vessel</option>
                <option value="1A">FSICR 1A — Ice-Strengthened Cargo</option>
              </select>
              <label style={{ marginTop: 4 }}>
                SIC {riskInput.sicPct}% · Thickness Proxy {riskInput.thicknessProxyM} m
              </label>
              <input
                type="range"
                aria-label="POLARIS SIC Percent"
                min={0}
                max={100}
                step={5}
                value={riskInput.sicPct}
                onChange={(e) => {
                  const next = { ...riskInput, sicPct: Number(e.target.value) };
                  setRiskInput(next);
                  evaluatePolarisRisk(next);
                }}
              />
            </div>

            <div className="w2-control-group">
              <label>
                Weather &amp; IBCSO UKC ({riskInput.ibcsoDepthM} m depth / {riskInput.vesselDraftM} m draft)
              </label>
              <div className="w67-inline-grid">
                <label>
                  Wind (m/s)
                  <input
                    type="number"
                    min={0}
                    max={40}
                    step={0.5}
                    value={riskInput.windSpeedMs}
                    onChange={(e) => {
                      const next = { ...riskInput, windSpeedMs: Number(e.target.value) };
                      setRiskInput(next);
                      evaluatePolarisRisk(next);
                    }}
                  />
                </label>
                <label>
                  Wave Hs (m)
                  <input
                    type="number"
                    min={0}
                    max={12}
                    step={0.2}
                    value={riskInput.sigWaveHeightM}
                    onChange={(e) => {
                      const next = { ...riskInput, sigWaveHeightM: Number(e.target.value) };
                      setRiskInput(next);
                      evaluatePolarisRisk(next);
                    }}
                  />
                </label>
                <label>
                  IBCSO Depth (m)
                  <input
                    type="number"
                    min={4}
                    max={5000}
                    step={5}
                    value={riskInput.ibcsoDepthM}
                    onChange={(e) => {
                      const next = { ...riskInput, ibcsoDepthM: Number(e.target.value) };
                      setRiskInput(next);
                      evaluatePolarisRisk(next);
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="w2-control-group">
              <label>Configurable Vessel Layer Weights (Ice / Berg / Wx / Ocean)</label>
              <div className="w67-inline-grid">
                <label>
                  Ice {riskInput.wIce}
                  <input
                    type="range"
                    min={0.1}
                    max={0.7}
                    step={0.05}
                    value={riskInput.wIce}
                    onChange={(e) => {
                      const next = { ...riskInput, wIce: Number(e.target.value) };
                      setRiskInput(next);
                      evaluatePolarisRisk(next);
                    }}
                  />
                </label>
                <label>
                  Berg {riskInput.wBerg}
                  <input
                    type="range"
                    min={0.1}
                    max={0.7}
                    step={0.05}
                    value={riskInput.wBerg}
                    onChange={(e) => {
                      const next = { ...riskInput, wBerg: Number(e.target.value) };
                      setRiskInput(next);
                      evaluatePolarisRisk(next);
                    }}
                  />
                </label>
              </div>
              <small style={{ color: "#94a3b8" }}>
                Updates H3 cell top-factor attribution &amp; operational risk band live.
              </small>
            </div>
          </div>

          {riskResult && (
            <div className="w2-charts-row">
              {/* Four Risk Layers + H3 Factor Attribution */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>
                    Combined Four-Layer Risk: {riskResult.combinedScore}/100 ({riskResult.riskBand})
                  </strong>
                  <span className="w67-badge amber">
                    Top H3 Factor: {riskResult.topContributingFactor} ({riskResult.topFactorSharePct}%)
                  </span>
                </div>
                <div className="w67-rio-banner">
                  <div>
                    <span style={{ color: "#94a3b8", fontSize: 11 }}>IMO POLARIS RIO ({riskResult.polaris.iceClass})</span>
                    <strong
                      className="mono"
                      style={{
                        fontSize: 22,
                        color:
                          riskResult.polaris.status === "OPERATION_PROHIBITED"
                            ? "#f87171"
                            : riskResult.polaris.status === "ELEVATED_RISK"
                              ? "#f59e0b"
                              : "#34d399",
                      }}
                    >
                      {riskResult.polaris.rio >= 0 ? `+${riskResult.polaris.rio}` : riskResult.polaris.rio}
                    </strong>
                  </div>
                  <div>
                    <span className="w67-badge cyan">{riskResult.polaris.status.replace(/_/g, " ")}</span>
                    <div style={{ fontSize: 11, color: "#cbd5e1", marginTop: 4 }}>
                      {riskResult.polaris.speedLimitKn !== null
                        ? `Speed Limit: ${riskResult.polaris.speedLimitKn} kn`
                        : "Unrestricted polar speed"}{" "}
                      · <em>{riskResult.polaris.proxyLabel}</em>
                    </div>
                  </div>
                </div>
                {[
                  { label: "1. Ice Risk (POLARIS RIO)", data: riskResult.layers.ice, color: "#38bdf8" },
                  { label: "2. Static Iceberg Risk", data: riskResult.layers.berg, color: "#f59e0b" },
                  { label: "3. Weather & Wave Risk", data: riskResult.layers.weather, color: "#a78bfa" },
                  { label: "4. Ocean & IBCSO UKC Risk", data: riskResult.layers.ocean, color: "#34d399" },
                ].map((layer) => (
                  <div key={layer.label} className="w67-bar-row">
                    <div className="w67-bar-head">
                      <span>
                        <strong>{layer.label}</strong> · {layer.data.summary}
                      </span>
                      <span className="mono">
                        {layer.data.score}/100 (w={layer.data.weight})
                      </span>
                    </div>
                    <div className="mvp-progress-track">
                      <div
                        className="mvp-progress-fill"
                        style={{ width: `${layer.data.score}%`, background: layer.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* NCPOR-Reviewed POLARIS Lookup Table */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>IMO POLARIS Lookup Table (RIV)</strong>
                  <span className="w2-sub-meta">NCPOR Reviewed · Day 31 &amp; Day 36</span>
                </div>
                <div className="w2-table-scroll">
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>WMO Ice Stage</th>
                        <th>PC3</th>
                        <th>PC5</th>
                        <th>PC6</th>
                        <th>1A</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(polarisMeta?.lookupTable || []).map((row) => (
                        <tr key={row.id}>
                          <td>
                            {row.label} <small style={{ color: "#94a3b8" }}>({row.thicknessRangeCm})</small>
                          </td>
                          <td className="mono">{row.riv.PC3}</td>
                          <td className="mono">{row.riv.PC5}</td>
                          <td className="mono">{row.riv.PC6}</td>
                          <td className="mono" style={{ color: row.riv["1A"] < 0 ? "#f87171" : "#e2e8f0" }}>
                            {row.riv["1A"]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Vessel Profile CRUD Editor (Day 41 [D, E, F]) */}
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Vessel Profile Editor (CRUD · /api/v1/vessels)</strong>
              <span className="w2-sub-meta">
                {reviewerInfo ? `Authorized: ${reviewerInfo.name}` : "Requires Reviewer Session for Writes"}
              </span>
            </div>

            {!reviewerToken && (
              <div className="w2-action-row" style={{ marginBottom: 10 }}>
                <span style={{ fontSize: 12, color: "#cbd5e1" }}>
                  Unlock an in-memory Reviewer Session to create, edit, or delete vessel profiles:
                </span>
                <button type="button" className="w2-btn-primary" onClick={startReviewerSession}>
                  Unlock Reviewer Session ({reviewerName})
                </button>
              </div>
            )}

            <form className="w67-vessel-form" onSubmit={handleVesselSubmit}>
              <label>
                Vessel Name
                <input
                  type="text"
                  placeholder="e.g. RV Maitri Explorer"
                  value={vesselForm.name}
                  onChange={(e) => setVesselForm((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </label>
              <label>
                Ice Class
                <select
                  aria-label="New Vessel Ice Class"
                  value={vesselForm.iceClass}
                  onChange={(e) => setVesselForm((p) => ({ ...p, iceClass: e.target.value }))}
                >
                  <option value="PC3">PC3</option>
                  <option value="PC5">PC5</option>
                  <option value="PC6">PC6</option>
                  <option value="1A">1A</option>
                </select>
              </label>
              <label>
                Speed (km/h)
                <input
                  type="number"
                  min={8}
                  max={45}
                  value={vesselForm.openWaterSpeedKmh}
                  onChange={(e) => setVesselForm((p) => ({ ...p, openWaterSpeedKmh: e.target.value }))}
                />
              </label>
              <label>
                Draft (m)
                <input
                  type="number"
                  step={0.1}
                  min={2}
                  max={20}
                  value={vesselForm.draftM}
                  onChange={(e) => setVesselForm((p) => ({ ...p, draftM: e.target.value }))}
                />
              </label>
              <label>
                Max SIC (0.1–1.0)
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={1.0}
                  value={vesselForm.maxSic}
                  onChange={(e) => setVesselForm((p) => ({ ...p, maxSic: e.target.value }))}
                />
              </label>
              <div className="w2-action-row" style={{ alignSelf: "end" }}>
                <button type="submit" className="w2-btn-primary">
                  {editingVesselId ? "Save Changes" : "Add Vessel"}
                </button>
                {editingVesselId && (
                  <button
                    type="button"
                    className="w2-btn-secondary"
                    onClick={() => setEditingVesselId(null)}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
            {vesselMsg && (
              <div
                className={vesselMsg.ok ? "w67-ok-inline" : "mvp-error-inline"}
                style={{ marginTop: 8 }}
              >
                {vesselMsg.text}
              </div>
            )}

            <div className="w2-table-scroll" style={{ marginTop: 10 }}>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Vessel</th>
                    <th>Class</th>
                    <th>Speed</th>
                    <th>Draft</th>
                    <th>Max SIC / Ice</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {vessels.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.name}</strong>
                      </td>
                      <td className="mono">{v.iceClass}</td>
                      <td className="mono">{v.openWaterSpeedKmh} km/h</td>
                      <td className="mono">{v.draftM} m</td>
                      <td className="mono">
                        {Math.round(v.maxSic * 100)}% / {v.maxIceThicknessM} m
                      </td>
                      <td>
                        <div className="w2-action-row">
                          <button
                            type="button"
                            className="w2-btn-secondary"
                            onClick={() => {
                              setEditingVesselId(v.id);
                              setVesselForm({
                                name: v.name,
                                iceClass: v.iceClass,
                                openWaterSpeedKmh: v.openWaterSpeedKmh,
                                draftM: v.draftM,
                                maxSic: v.maxSic,
                                maxIceThicknessM: v.maxIceThicknessM,
                                fuelBurnTpd: v.fuelBurnTpd,
                                fuelCapacityT: v.fuelCapacityT,
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="w2-btn-secondary"
                            onClick={() => handleDeleteVessel(v.id, v.name)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: POLARUNET v2.2, CONFORMAL CALIBRATION, SKILL GATE & NIGHTLY */}
      {/* ================================================================= */}
      {tab === "v22" && hindcastReport && (
        <div className="w2-section">
          {/* GFS vs ERA5 Mismatch Callout */}
          <div className="w67-callout-banner">
            <strong>GFS Operational Wind vs ERA5 Training Degradation (Day 32):</strong>{" "}
            {hindcastReport.gfsVsEra5Mismatch.summary}
          </div>

          <div className="w2-charts-row">
            {/* PolarUNet v2.2 Ablation Table */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>PolarUNet v2.2 Ablation &amp; 5-Member Deep Ensemble</strong>
                <span className="w2-sub-meta">
                  ONNX CPU: {hindcastReport.onnxEnsembleBenchmark.fiveMemberEnsembleMs} ms (5x)
                </span>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Model Variant</th>
                      <th>+1d MAE</th>
                      <th>+3d MAE</th>
                      <th>+7d MAE</th>
                      <th>Skill vs B2</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hindcastReport.v22Ablation.map((row) => (
                      <tr key={row.variant}>
                        <td>
                          <strong>{row.variant}</strong>
                          <div style={{ fontSize: 10, color: "#94a3b8" }}>{row.windForcing}</div>
                        </td>
                        <td className="mono">{row.maeDay1}%</td>
                        <td className="mono">{row.maeDay3}%</td>
                        <td className="mono">{row.maeDay7}%</td>
                        <td
                          className="mono"
                          style={{ color: row.skillVsB2Pct > 25 ? "#34d399" : "#94a3b8" }}
                        >
                          +{row.skillVsB2Pct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Conformal Calibration Per Lead Day SVG (Day 34 [B]) */}
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Conformal Calibration by Lead Day (90% Target Coverage)</strong>
                <span className="w2-sub-meta">Split Conformal Quantiles q̂</span>
              </div>
              <svg
                viewBox="0 0 380 165"
                className="w3-cost-svg"
                role="img"
                aria-label="Conformal Calibration Empirical Coverage Per Lead Day"
              >
                {/* 90% Target reference line */}
                <line x1="36" y1="54" x2="360" y2="54" stroke="#f59e0b" strokeDasharray="4 3" strokeWidth="1.2" />
                <text x="275" y="48" fill="#f59e0b" fontSize="9" fontFamily="monospace">
                  90% Target
                </text>
                {hindcastReport.conformalCalibration.map((c, idx) => {
                  const x = 48 + idx * 45;
                  // Map coverage 80..100% into y 124..14
                  const barTop = 124 - ((c.empiricalCoveragePct - 80) / 20) * 100;
                  const barH = Math.max(8, 124 - barTop);
                  return (
                    <g key={c.leadDay}>
                      <rect
                        x={x - 12}
                        y={barTop}
                        width={24}
                        height={barH}
                        fill="#38bdf8"
                        fillOpacity="0.72"
                        rx="3"
                      />
                      <text x={x} y={barTop - 4} textAnchor="middle" fill="#e2e8f0" fontSize="9" fontFamily="monospace">
                        {c.empiricalCoveragePct}%
                      </text>
                      <text x={x} y="140" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                        +{c.leadDay}d
                      </text>
                      <text x={x} y="153" textAnchor="middle" fill="#64748b" fontSize="8.5" fontFamily="monospace">
                        ±{c.qHatPct}%
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Skill Gate v2 + Seasonal Hindcasts (forecast_runs) */}
          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Skill Gate v2 (Trailing 30-Day Skill vs B2)</strong>
                <span className="w2-sub-meta">Auto-Fallback Where Skill ≤ 0%</span>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Sector</th>
                      <th>v2.2 / B2 MAE</th>
                      <th>Skill</th>
                      <th>Gate Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hindcastReport.skillGateRegions.map((g) => (
                      <tr key={g.region}>
                        <td>{g.region}</td>
                        <td className="mono">
                          {g.trailing30dModelMae}% / {g.trailing30dB2Mae}%
                        </td>
                        <td
                          className="mono"
                          style={{ color: g.skillScorePct > 0 ? "#34d399" : "#f87171" }}
                        >
                          {g.skillScorePct > 0 ? `+${g.skillScorePct}%` : `${g.skillScorePct}%`}
                        </td>
                        <td>
                          <span
                            className={`w67-badge ${
                              g.gateDecision === "USE_ML_FORECAST" ? "green" : "amber"
                            }`}
                          >
                            {g.gateDecision === "USE_ML_FORECAST" ? "ML ACTIVE" : "B2 FALLBACK"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Seasonal &amp; Regional Hindcasts (forecast_runs)</strong>
                <span className="w2-sub-meta">Data Completeness Verified</span>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Season / Region</th>
                      <th>Complete</th>
                      <th>v2.2 MAE</th>
                      <th>Skill vs B2</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hindcastReport.forecastRunsHindcast.map((r) => (
                      <tr key={r.runId}>
                        <td>
                          <strong>{r.season}</strong> · {r.region}
                        </td>
                        <td className="mono">{r.completenessPct}%</td>
                        <td className="mono">{r.maePct}%</td>
                        <td className="mono" style={{ color: "#34d399" }}>
                          +{r.skillPct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Nightly Prefect Zarr Pipeline & Model Card v2 */}
          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>Nightly Prefect Zarr Pipeline Log (Day 39 &amp; 42)</strong>
                <button
                  type="button"
                  className="w2-btn-primary"
                  disabled={triggeringNightly}
                  onClick={triggerNightlyRun}
                >
                  {triggeringNightly ? "Running..." : "Trigger Nightly Zarr Run"}
                </button>
              </div>
              {nightlyData?.latestRun && (
                <>
                  <div className="w67-pipeline-meta">
                    <span className="mono">{nightlyData.latestRun.runId}</span>
                    <span>{nightlyData.latestRun.zarrArtifactPath}</span>
                    <span className="w67-badge green">{nightlyData.latestRun.status}</span>
                  </div>
                  <div className="w2-table-scroll">
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Stage</th>
                          <th>Duration</th>
                          <th>Output</th>
                        </tr>
                      </thead>
                      <tbody>
                        {nightlyData.latestRun.stages.map((st) => (
                          <tr key={st.stage}>
                            <td className="mono" style={{ textTransform: "uppercase" }}>
                              {st.stage}
                            </td>
                            <td className="mono">{st.durationSec} s</td>
                            <td>{st.outputSummary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>{hindcastReport.modelCardV2.title}</strong>
                <span className="w2-sub-meta">{hindcastReport.modelCardV2.version}</span>
              </div>
              <div className="w67-model-card">
                <p>
                  <strong>Architecture:</strong> {hindcastReport.modelCardV2.architecture}
                </p>
                <p>
                  <strong>Inputs:</strong> {hindcastReport.modelCardV2.inputs}
                </p>
                <p>
                  <strong>Calibration &amp; Gate:</strong> {hindcastReport.modelCardV2.calibration}.{" "}
                  {hindcastReport.modelCardV2.skillGate}.
                </p>
                <div style={{ marginTop: 6 }}>
                  <strong>Documented Weak Regimes:</strong>
                  <ul style={{ margin: "4px 0 0 16px", padding: 0, color: "#cbd5e1", fontSize: 11.5 }}>
                    {hindcastReport.modelCardV2.knownWeaknesses.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
