import React, { useEffect, useState } from "react";
import { apiUrl } from "../api";

/**
 * ARGOS Week 12 (Days 67–72): Documentation, Final Report, Demo Script & Release v2.0 Hub
 * - Tab 1: Final Technical Report, 4-Stage Data Lineage & Downloadable Markdown Artifacts
 * - Tab 2: Scientific Methodology Notes & Complete DATA_SOURCES.md Table
 * - Tab 3: 5-Minute Live Demo Script (with Fallbacks) & 1-Click Showcase Launchers
 * - Tab 4: Release v2.0 Notes, Retro Summary & Phase 2 Operational Roadmap
 */
export default function Week12ReleaseDrawer({ onNavigateDrawer }) {
  const [tab, setTab] = useState("report");
  const [docs, setDocs] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(apiUrl("/api/v1/release/v2"));
        if (!res.ok) throw new Error(`Release v2 HTTP ${res.status}`);
        const json = await res.json();
        if (active) setDocs(json);
      } catch (e) {
        if (active) setError(e.message);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const downloadMarkdown = async (endpoint, filename) => {
    try {
      const res = await fetch(apiUrl(endpoint));
      if (!res.ok) throw new Error(`Download HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg(`Downloaded ${filename} (${(blob.size / 1024).toFixed(1)} KB).`);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="w2-root">
      <div className="w10-header-strip">
        <div>
          <div className="w10-kicker">Week 12 · Tagged Release v2.0.0 · Complete Documentation &amp; Operational Handoff</div>
          <p className="w10-lead">
            {docs?.featureFreezeStatus || "Loading ARGOS v2.0 release package..."}
          </p>
        </div>
        <div className="w10-chaos-actions">
          <button
            type="button"
            className="w2-btn-primary"
            onClick={() => downloadMarkdown("/api/v1/release/v2/final-report.md", "ARGOS_v2_Final_Report.md")}
          >
            Download Final Report (.md)
          </button>
          <button
            type="button"
            className="w2-btn-secondary"
            onClick={() => downloadMarkdown("/api/v1/release/v2/data-sources.md", "DATA_SOURCES.md")}
          >
            Download DATA_SOURCES.md
          </button>
        </div>
      </div>

      <div className="w2-tabs" role="tablist" aria-label="Week 12 Release Tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "report"}
          className={`w2-tab ${tab === "report" ? "active" : ""}`}
          onClick={() => setTab("report")}
        >
          01. Final Report &amp; Data Lineage
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "methodology"}
          className={`w2-tab ${tab === "methodology" ? "active" : ""}`}
          onClick={() => setTab("methodology")}
        >
          02. Methodology &amp; DATA_SOURCES
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "demo"}
          className={`w2-tab ${tab === "demo" ? "active" : ""}`}
          onClick={() => setTab("demo")}
        >
          03. 5-Min Demo Script &amp; Showcases
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "roadmap"}
          className={`w2-tab ${tab === "roadmap" ? "active" : ""}`}
          onClick={() => setTab("roadmap")}
        >
          04. Release v2.0 Notes &amp; Roadmap
        </button>
      </div>

      {error && (
        <div className="w2-error-banner" role="alert">
          {error}
        </div>
      )}
      {statusMsg && <div className="w10-success-bar">{statusMsg}</div>}

      {/* TAB 1: FINAL REPORT & DATA LINEAGE */}
      {tab === "report" && docs && (
        <div className="w2-section-stack">
          <div className="w2-kpi-grid">
            <div className="w2-kpi">
              <span>Release Version</span>
              <strong className="mono" style={{ color: "#22d3ee" }}>
                {docs.releaseTag}
              </strong>
              <small>Tagged &amp; smoke-tested</small>
            </div>
            <div className="w2-kpi">
              <span>Hindcast Evidence</span>
              <strong className="mono">100 Departures</strong>
              <small>2021–2025 · 0 ARGOS berg buffer clips</small>
            </div>
            <div className="w2-kpi">
              <span>Verified Data Feeds</span>
              <strong className="mono">{docs.dataSources.length} Sources</strong>
              <small>All versions, DOIs &amp; licences archived</small>
            </div>
            <div className="w2-kpi">
              <span>Live Showcases Ready</span>
              <strong className="mono">
                {docs.showcases.routes.length} Routes · {docs.showcases.scenes.length} SAR
              </strong>
              <small>Deterministic fallbacks verified</small>
            </div>
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>End-to-End Scientific Data Lineage Diagram</strong>
              <span className="w2-sub-meta">From Satellite Ingest to Bridge PDF Brief</span>
            </div>
            <div className="w10-lineage-grid">
              {docs.dataLineageStages.map((st) => (
                <div key={st.step} className="w10-lineage-step">
                  <div className="w10-lineage-num mono">Stage 0{st.step} · SLA {st.sla}</div>
                  <strong>{st.stage}</strong>
                  <p>
                    <span>In:</span> {st.inputs}
                  </p>
                  <p>
                    <span>Out:</span> {st.outputs}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="w10-disclaimer-panel">
            <strong>Operational Limitations &amp; Master Authority Disclaimer</strong>
            <p>{docs.operationalDisclaimer}</p>
          </div>
        </div>
      )}

      {/* TAB 2: METHODOLOGY & DATA_SOURCES */}
      {tab === "methodology" && docs && (
        <div className="w2-section-stack">
          <div className="w10-takeaway-grid">
            {docs.methodology.map((m) => (
              <div key={m.id} className="w2-card">
                <div className="w2-card-head">
                  <strong>{m.title}</strong>
                </div>
                <p style={{ fontSize: 12, color: "#cbd5e1", margin: "0 0 8px", lineHeight: 1.5 }}>{m.summary}</p>
                <ul className="w2-list">
                  {m.keyEquationsAndRules.map((eq) => (
                    <li key={eq}>{eq}</li>
                  ))}
                </ul>
                <div className="w10-limit-foot">
                  <strong>Limit:</strong> {m.knownLimits}
                </div>
              </div>
            ))}
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>DATA_SOURCES.md — Frozen Versions, Licences &amp; DOIs</strong>
              <span className="w2-sub-meta">Archived with Release v2.0.0</span>
            </div>
            <div className="w2-table-scroll">
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Dataset</th>
                    <th>Provider</th>
                    <th>Version</th>
                    <th>Cadence / Res</th>
                    <th>Licence</th>
                    <th>DOI / Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.dataSources.map((s) => (
                    <tr key={s.name}>
                      <td>
                        <strong>{s.name}</strong>
                      </td>
                      <td>{s.provider}</td>
                      <td className="mono">{s.version}</td>
                      <td className="mono">
                        {s.cadence} · {s.spatialRes}
                      </td>
                      <td>{s.licence}</td>
                      <td className="mono">{s.doi}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: 5-MIN DEMO SCRIPT & SHOWCASES */}
      {tab === "demo" && docs && (
        <div className="w2-section-stack">
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Rehearsed 5-Minute Live Demo Script &amp; Fallback Paths (Day 69)</strong>
              <span className="w2-sub-meta">Click Jump to launch each live step</span>
            </div>
            <table className="dss-table w2-compact-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Segment</th>
                  <th>Live Action</th>
                  <th>Fallback Path</th>
                  <th>Launch</th>
                </tr>
              </thead>
              <tbody>
                {docs.demoScript.map((step) => (
                  <tr key={step.minute}>
                    <td className="mono highlight">{step.minute}</td>
                    <td>
                      <strong>{step.stepTitle}</strong>
                    </td>
                    <td>{step.liveAction}</td>
                    <td style={{ color: "#94a3b8" }}>{step.fallbackPath}</td>
                    <td>
                      <button
                        type="button"
                        className="w2-btn-secondary"
                        onClick={() => onNavigateDrawer?.(step.targetDrawer)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="w2-charts-row">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>3 Verified Showcase Routes</strong>
                <span className="w2-sub-meta">Known Good Outputs</span>
              </div>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Dist</th>
                    <th>CVaR Gain</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.showcases.routes.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.title}</strong>
                      </td>
                      <td className="mono">{r.expectedDistKm} km</td>
                      <td className="mono" style={{ color: "#34d399" }}>
                        -{r.expectedCvarGainPct}%
                      </td>
                      <td>{r.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong>2 Showcase SAR Scenes &amp; Primary Forecast Benchmark</strong>
                <span className="w2-sub-meta">Cached Fallback Ready</span>
              </div>
              <table className="dss-table w2-compact-table">
                <thead>
                  <tr>
                    <th>Scene / Benchmark</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.showcases.scenes.map((sc) => (
                    <tr key={sc.sceneId}>
                      <td className="mono highlight">{sc.sceneId}</td>
                      <td>
                        {sc.region} ({sc.detectedBergs} bergs) — {sc.highlight}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="mono highlight">Forecast D0 {docs.showcases.forecastDate.date}</td>
                    <td>
                      {docs.showcases.forecastDate.regime} (+{docs.showcases.forecastDate.skillVsB2Pct}% vs B2) — {docs.showcases.forecastDate.note}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: RELEASE v2.0 NOTES, RETRO & PHASE 2 ROADMAP */}
      {tab === "roadmap" && docs && (
        <div className="w2-section-stack">
          <div className="w10-takeaway-grid">
            <div className="w2-card">
              <div className="w2-card-head">
                <strong style={{ color: "#34d399" }}>Retro: What Worked</strong>
              </div>
              <ul className="w2-list">
                {docs.retroSummary.whatWorked.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong style={{ color: "#38bdf8" }}>Retro: Key Refinements</strong>
              </div>
              <ul className="w2-list">
                {docs.retroSummary.whatAdjusted.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>

            <div className="w2-card">
              <div className="w2-card-head">
                <strong style={{ color: "#fbbf24" }}>v2.0 Production Hardening</strong>
              </div>
              <ul className="w2-list">
                {docs.retroSummary.productionHardening.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Phase 2 Post-v2.0 Roadmap (Day 72)</strong>
              <span className="w2-sub-meta">Operator Feedback, Thickness, Higher-Res SAR &amp; Certification</span>
            </div>
            <table className="dss-table w2-compact-table">
              <thead>
                <tr>
                  <th>Horizon</th>
                  <th>Milestone</th>
                  <th>Track</th>
                  <th>Scope</th>
                </tr>
              </thead>
              <tbody>
                {docs.roadmapPhase2.map((rm) => (
                  <tr key={rm.milestone}>
                    <td className="mono highlight">{rm.horizon}</td>
                    <td>
                      <strong>{rm.milestone}</strong>
                    </td>
                    <td className="mono">{rm.ownerTrack}</td>
                    <td>{rm.detail}</td>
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
