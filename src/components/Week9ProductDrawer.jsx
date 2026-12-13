import React, { useEffect, useState, useCallback } from "react";
import { apiUrl } from "../api";
import { UI_TRANSLATIONS } from "../lib/i18n";

/**
 * ARGOS Week 9 (Days 49–54): Product Layer Workbench Drawer
 * - Tab 1: JWT Authentication (First-Run Admin Claim, Sign-In, Register) + Saved Voyages CRUD, Route Versioning & PDF Brief Export
 * - Tab 2: Alert Subscriptions (Email / Telegram / SSRF-hardened Webhook + Throttling) & External API Keys (Per-Key Rate Limit)
 * - Tab 3: Admin Labeling Queue Moderation (RBAC Admin Only) + MLflow-Style Model Registry & Zarr Retention Policy
 * - Tab 4: Live Feed/Job Status Page, Structured JSON Ops Logs & Deterministic Route Reproducibility Audit
 */
export default function Week9ProductDrawer({
  lang = "en",
  onToggleLang,
  jwtToken,
  currentUser,
  onAuthChange,
}) {
  const t = UI_TRANSLATIONS[lang] || UI_TRANSLATIONS.en;
  const [tab, setTab] = useState("account");

  // Auth status & forms
  const [authStatus, setAuthStatus] = useState({
    adminClaimed: false,
    envAdminConfigured: false,
    totalUsers: 0,
    cacheNamespace: "usr:public:routes:*",
  });
  const [authMode, setAuthMode] = useState("claim"); // claim | login | register
  const [email, setEmail] = useState("captain@ncpor.gov.in");
  const [displayName, setDisplayName] = useState("Capt. R. Verma");
  const [organization, setOrganization] = useState("NCPOR Antarctic Ops");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState(null);

  // Saved voyages
  const [voyages, setVoyages] = useState([]);
  const [voyageForm, setVoyageForm] = useState({
    name: "Bharati Summer Resupply V1",
    corridorId: "bharati_maitri",
    vesselName: "RV Polar Explorer (PC6)",
    mode: "full_6_25km",
    riskAppetite: 0.3,
  });
  const [voyageMsg, setVoyageMsg] = useState(null);
  const [reproResult, setReproResult] = useState(null);

  // Alerts & API Keys
  const [alertSubs, setAlertSubs] = useState([]);
  const [alertEvents, setAlertEvents] = useState([]);
  const [alertForm, setAlertForm] = useState({
    channel: "email",
    target: "bridge-watch@ncpor.gov.in",
    minConfidence: 0.85,
    throttleMinutes: 30,
    ruleTypes: ["corridor_berg", "gate_change", "forecast_skill_drop"],
  });
  const [alertMsg, setAlertMsg] = useState(null);

  const [apiKeys, setApiKeys] = useState([]);
  const [keyLabel, setKeyLabel] = useState("Bridge ECDIS Feed");
  const [keyRateLimit, setKeyRateLimit] = useState(60);
  const [newlyIssuedKey, setNewlyIssuedKey] = useState(null);
  const [keyMsg, setKeyMsg] = useState(null);

  // Admin Labeling Queue & Model Registry
  const [adminQueue, setAdminQueue] = useState([]);
  const [adminQueueError, setAdminQueueError] = useState(null);
  const [registryData, setRegistryData] = useState(null);

  // Ops Status & Structured Logs
  const [opsStatus, setOpsStatus] = useState(null);
  const [opsLogs, setOpsLogs] = useState([]);

  const authHeaders = useCallback(
    (extra = {}) => (jwtToken ? { ...extra, Authorization: `Bearer ${jwtToken}` } : { ...extra }),
    [jwtToken]
  );

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/v1/auth/status"), { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setAuthStatus(data);
        if (data.adminClaimed || data.envAdminConfigured) {
          setAuthMode((prev) => (prev === "claim" ? "login" : prev));
        }
      }
    } catch {
      // ignore
    }
  }, [authHeaders]);

  const loadProtectedData = useCallback(async () => {
    if (!jwtToken) {
      setVoyages([]);
      setAlertSubs([]);
      setAlertEvents([]);
      setApiKeys([]);
      setAdminQueue([]);
      return;
    }
    try {
      const [vRes, aRes, kRes, qRes] = await Promise.all([
        fetch(apiUrl("/api/v1/voyages"), { headers: authHeaders() }),
        fetch(apiUrl("/api/v1/alerts/subscriptions"), { headers: authHeaders() }),
        fetch(apiUrl("/api/v1/api-keys"), { headers: authHeaders() }),
        fetch(apiUrl("/api/v1/admin/labeling-queue"), { headers: authHeaders() }),
      ]);
      if (vRes.ok) {
        const vj = await vRes.json();
        setVoyages(vj.voyages || []);
      }
      if (aRes.ok) {
        const aj = await aRes.json();
        setAlertSubs(aj.subscriptions || []);
        setAlertEvents(aj.events || []);
      }
      if (kRes.ok) {
        const kj = await kRes.json();
        setApiKeys(kj.keys || []);
      }
      if (qRes.ok) {
        const qj = await qRes.json();
        setAdminQueue(qj.reports || []);
        setAdminQueueError(null);
      } else if (qRes.status === 403) {
        setAdminQueue([]);
        setAdminQueueError("Signed in as Operator. Admin role is required to moderate the SAR labeling queue.");
      }
    } catch {
      // ignore
    }
  }, [jwtToken, authHeaders]);

  const loadPublicOps = useCallback(async () => {
    try {
      const [rRes, sRes, lRes] = await Promise.all([
        fetch(apiUrl("/api/v1/registry/models")),
        fetch(apiUrl("/api/v1/ops/status")),
        fetch(apiUrl("/api/v1/ops/logs")),
      ]);
      if (rRes.ok) setRegistryData(await rRes.json());
      if (sRes.ok) setOpsStatus(await sRes.json());
      if (lRes.ok) {
        const lj = await lRes.json();
        setOpsLogs(lj.logs || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
    loadPublicOps();
  }, [loadAuthStatus, loadPublicOps]);

  useEffect(() => {
    loadProtectedData();
  }, [loadProtectedData]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthMsg(null);
    const endpoint =
      authMode === "claim"
        ? "/api/v1/auth/claim-admin"
        : authMode === "register"
          ? "/api/v1/auth/register"
          : "/api/v1/auth/login";
    try {
      const res = await fetch(apiUrl(endpoint), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, displayName, organization, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthMsg({ ok: false, text: data?.error?.message || "Authentication failed." });
        return;
      }
      onAuthChange(data.token, data.user);
      setPassword("");
      setAuthMsg({
        ok: true,
        text: `Signed in as ${data.user.displayName} (${data.user.role.toUpperCase()}) with verified JWT.`,
      });
      loadAuthStatus();
      loadPublicOps();
    } catch {
      setAuthMsg({ ok: false, text: "Network error during authentication." });
    }
  };

  const handleSaveVoyage = async (e) => {
    e.preventDefault();
    setVoyageMsg(null);
    try {
      const res = await fetch(apiUrl("/api/v1/voyages"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          ...voyageForm,
          riskAppetite: Number(voyageForm.riskAppetite),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVoyageMsg({ ok: false, text: data?.error?.message || "Failed to save voyage." });
        return;
      }
      setVoyageMsg({ ok: true, text: `Saved voyage ${data.voyage.name} (${data.voyage.id}) · Route v1 stored.` });
      loadProtectedData();
      loadPublicOps();
    } catch {
      setVoyageMsg({ ok: false, text: "Network error saving voyage." });
    }
  };

  const handleAdvanceSavedVoyage = async (voyageId) => {
    setVoyageMsg(null);
    try {
      const res = await fetch(apiUrl(`/api/v1/voyages/${encodeURIComponent(voyageId)}/advance-day`), {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        setVoyageMsg({
          ok: true,
          text: `Advanced ${data.voyage.name} to Day +${data.voyage.currentDayIndex} (Route v${data.voyage.activeVersion}).`,
        });
        loadProtectedData();
      }
    } catch {
      setVoyageMsg({ ok: false, text: "Failed to advance voyage." });
    }
  };

  const handleDownloadPdfBrief = async (voyage) => {
    setVoyageMsg(null);
    try {
      const res = await fetch(apiUrl(`/api/v1/voyages/${encodeURIComponent(voyage.id)}/brief`), {
        headers: authHeaders(),
      });
      if (!res.ok) {
        setVoyageMsg({ ok: false, text: "Failed to generate PDF brief." });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `argos-voyage-${voyage.id}-v${voyage.activeVersion}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setVoyageMsg({
        ok: true,
        text: `Downloaded PDF brief (${(blob.size / 1024).toFixed(1)} KB · application/pdf) for ${voyage.name}.`,
      });
      loadPublicOps();
    } catch {
      setVoyageMsg({ ok: false, text: "Network error downloading PDF brief." });
    }
  };

  const handleVerifyReproducibility = async (voyageId) => {
    setReproResult(null);
    try {
      const res = await fetch(apiUrl(`/api/v1/voyages/${encodeURIComponent(voyageId)}/verify-reproducibility`), {
        method: "POST",
        headers: authHeaders(),
      });
      if (res.ok) setReproResult(await res.json());
    } catch {
      // ignore
    }
  };

  const handleCreateAlertSub = async (e) => {
    e.preventDefault();
    setAlertMsg(null);
    try {
      const res = await fetch(apiUrl("/api/v1/alerts/subscriptions"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          ...alertForm,
          minConfidence: Number(alertForm.minConfidence),
          throttleMinutes: Number(alertForm.throttleMinutes),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAlertMsg({ ok: false, text: data?.error?.message || "Invalid alert subscription." });
        return;
      }
      setAlertMsg({
        ok: true,
        text: `Subscribed ${data.subscription.channel.toUpperCase()} alert (${data.subscription.id}).`,
      });
      loadProtectedData();
    } catch {
      setAlertMsg({ ok: false, text: "Network error creating alert subscription." });
    }
  };

  const handleEvaluateAlert = async (ruleType = "corridor_berg") => {
    setAlertMsg(null);
    try {
      const res = await fetch(apiUrl("/api/v1/alerts/evaluate"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ ruleType, confidence: 0.93 }),
      });
      const data = await res.json();
      if (res.ok) {
        setAlertMsg({
          ok: true,
          text: `Evaluated ${ruleType}: ${data.dispatchedCount} channel event(s) processed (throttle & confidence checked).`,
        });
        loadProtectedData();
      }
    } catch {
      setAlertMsg({ ok: false, text: "Failed to evaluate alert rules." });
    }
  };

  const handleIssueApiKey = async (e) => {
    e.preventDefault();
    setKeyMsg(null);
    setNewlyIssuedKey(null);
    try {
      const res = await fetch(apiUrl("/api/v1/api-keys"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ label: keyLabel, rateLimitPerMin: Number(keyRateLimit) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setKeyMsg({ ok: false, text: data?.error?.message || "Key creation failed." });
        return;
      }
      setNewlyIssuedKey(data.plaintextKey);
      setKeyMsg({ ok: true, text: `Issued API key ${data.key.id} (shown once; SHA-256 hash stored on server).` });
      loadProtectedData();
    } catch {
      setKeyMsg({ ok: false, text: "Network error creating API key." });
    }
  };

  const handleRevokeKey = async (keyId) => {
    try {
      const res = await fetch(apiUrl(`/api/v1/api-keys/${encodeURIComponent(keyId)}`), {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (res.ok) loadProtectedData();
    } catch {
      // ignore
    }
  };

  const handleModerateReport = async (reportId, decision) => {
    try {
      const res = await fetch(apiUrl(`/api/v1/admin/labeling-queue/${encodeURIComponent(reportId)}`), {
        method: "PATCH",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ decision }),
      });
      if (res.ok) {
        loadProtectedData();
        loadPublicOps();
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="w2-workbench mvp-workbench">
      {/* Account Session & Bilingual Language Strip */}
      <div className="w89-top-bar">
        <div className="w89-account-chip">
          {currentUser ? (
            <>
              <span className={`w67-badge ${currentUser.role === "admin" ? "purple" : "cyan"}`}>
                {currentUser.role.toUpperCase()} · JWT VERIFIED
              </span>
              <strong>{currentUser.displayName}</strong>
              <span className="mono" style={{ color: "#94a3b8", fontSize: 11 }}>
                {currentUser.email} · {authStatus.cacheNamespace}
              </span>
              <button
                type="button"
                className="w2-btn-secondary"
                onClick={() => {
                  onAuthChange("", null);
                  setAuthMsg({ ok: true, text: "Signed out (in-memory JWT cleared)." });
                }}
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <span className="w67-badge amber">SIGNED OUT</span>
              <span style={{ fontSize: 12, color: "#cbd5e1" }}>
                Sign in with JWT to save voyages, configure alerts, manage API keys, and export PDF briefs.
              </span>
            </>
          )}
        </div>
        <div className="w2-seg-row" role="group" aria-label="Interface Language">
          <button type="button" className={lang === "en" ? "active" : ""} onClick={() => onToggleLang && onToggleLang("en")}>
            EN
          </button>
          <button type="button" className={lang === "hi" ? "active" : ""} onClick={() => onToggleLang && onToggleLang("hi")}>
            हिन्दी
          </button>
        </div>
      </div>

      {/* 4 Week 9 Tabs */}
      <div className="w2-tabs" role="tablist" aria-label="Week 9 Product Layer Views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "account"}
          className={`w2-tab ${tab === "account" ? "active" : ""}`}
          onClick={() => setTab("account")}
        >
          {t.tabAccountVoyages}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "alerts"}
          className={`w2-tab ${tab === "alerts" ? "active" : ""}`}
          onClick={() => setTab("alerts")}
        >
          {t.tabAlertsKeys}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "admin"}
          className={`w2-tab ${tab === "admin" ? "active" : ""}`}
          onClick={() => setTab("admin")}
        >
          {t.tabAdminRegistry}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ops"}
          className={`w2-tab ${tab === "ops" ? "active" : ""}`}
          onClick={() => setTab("ops")}
        >
          {t.tabOpsStatus}
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: AUTHENTICATION (JWT) & SAVED VOYAGES + PDF VOYAGE BRIEFS    */}
      {/* ================================================================= */}
      {tab === "account" && (
        <div className="w2-section">
          {!currentUser ? (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>ARGOS Account Access (HMAC-SHA256 JWT + Scrypt Server Auth)</strong>
                <div className="w2-seg-row">
                  {!authStatus.adminClaimed && !authStatus.envAdminConfigured && (
                    <button
                      type="button"
                      className={authMode === "claim" ? "active" : ""}
                      onClick={() => setAuthMode("claim")}
                    >
                      First-Run Admin Claim
                    </button>
                  )}
                  <button
                    type="button"
                    className={authMode === "login" ? "active" : ""}
                    onClick={() => setAuthMode("login")}
                  >
                    {t.signInBtn}
                  </button>
                  <button
                    type="button"
                    className={authMode === "register" ? "active" : ""}
                    onClick={() => setAuthMode("register")}
                  >
                    {t.registerBtn}
                  </button>
                </div>
              </div>

              {authMode === "claim" && !authStatus.adminClaimed && !authStatus.envAdminConfigured && (
                <p className="w67-callout-banner" style={{ marginBottom: 10 }}>
                  <strong>First-Run Admin Setup:</strong> No admin account has been claimed yet. Choose your admin
                  email and password below — this one-time bootstrap locks automatically once claimed.
                </p>
              )}

              <form onSubmit={handleAuthSubmit} className="w67-inline-grid">
                <label>
                  Email
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </label>
                {authMode !== "login" && (
                  <>
                    <label>
                      Display Name
                      <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                    </label>
                    <label>
                      Organization
                      <input type="text" value={organization} onChange={(e) => setOrganization(e.target.value)} />
                    </label>
                  </>
                )}
                <label>
                  Password (min 8 chars)
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="Enter strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <div style={{ display: "flex", alignItems: "flex-end" }}>
                  <button type="submit" className="w2-btn-primary">
                    {authMode === "claim" ? "Claim Admin Account" : authMode === "register" ? t.registerBtn : t.signInBtn}
                  </button>
                </div>
              </form>
              {authMsg && (
                <p className={authMsg.ok ? "w67-ok-inline" : "mvp-error-inline"} style={{ marginTop: 8 }}>
                  {authMsg.text}
                </p>
              )}
            </div>
          ) : (
            <>
              {/* Save Active Voyage Form */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>Save Voyage &amp; Route Version Snapshot (Day 50)</strong>
                  <span className="w2-sub-meta">Persisted per user · Stores full reproducible request</span>
                </div>
                <form onSubmit={handleSaveVoyage} className="w67-vessel-form">
                  <label>
                    Voyage Name
                    <input
                      type="text"
                      required
                      value={voyageForm.name}
                      onChange={(e) => setVoyageForm({ ...voyageForm, name: e.target.value })}
                    />
                  </label>
                  <label>
                    Corridor
                    <select
                      value={voyageForm.corridorId}
                      onChange={(e) => setVoyageForm({ ...voyageForm, corridorId: e.target.value })}
                    >
                      <option value="bharati_maitri">Bharati → Maitri</option>
                      <option value="gate56_bharati">56°S → Bharati</option>
                      <option value="gate56_maitri">56°S → Maitri</option>
                      <option value="capetown_bharati">Cape Town → Bharati</option>
                    </select>
                  </label>
                  <label>
                    Vessel
                    <input
                      type="text"
                      value={voyageForm.vesselName}
                      onChange={(e) => setVoyageForm({ ...voyageForm, vesselName: e.target.value })}
                    />
                  </label>
                  <label>
                    Grid Mode
                    <select
                      value={voyageForm.mode}
                      onChange={(e) => setVoyageForm({ ...voyageForm, mode: e.target.value })}
                    >
                      <option value="full_6_25km">6.25 km Full</option>
                      <option value="preview_25km">25 km Preview</option>
                    </select>
                  </label>
                  <label>
                    Risk Appetite
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      value={voyageForm.riskAppetite}
                      onChange={(e) => setVoyageForm({ ...voyageForm, riskAppetite: e.target.value })}
                    />
                  </label>
                  <button type="submit" className="w2-btn-primary">
                    {t.saveVoyageBtn}
                  </button>
                </form>
                {voyageMsg && (
                  <p className={voyageMsg.ok ? "w67-ok-inline" : "mvp-error-inline"} style={{ marginTop: 8 }}>
                    {voyageMsg.text}
                  </p>
                )}
              </div>

              {/* Saved Voyages Table with Route Versioning, Reproducibility & PDF Brief Export */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>Saved Voyages ({voyages.length})</strong>
                  <span className="w2-sub-meta">Versioned Replans · Binary PDF 1.4 Voyage Brief</span>
                </div>
                {voyages.length === 0 ? (
                  <p className="w67-note-box">No saved voyages yet. Save a voyage above to track versions and export a PDF brief.</p>
                ) : (
                  <div className="w2-table-scroll">
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Voyage &amp; Vessel</th>
                          <th>Progress &amp; Versions</th>
                          <th>Latest Route Summary</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {voyages.map((v) => {
                          const latest = v.versions[v.versions.length - 1];
                          return (
                            <tr key={v.id}>
                              <td>
                                <strong>{v.name}</strong>
                                <div className="mvp-subcell">
                                  {v.id} · {v.vesselName} · {v.mode}
                                </div>
                              </td>
                              <td>
                                <span className="w67-badge cyan">
                                  Day +{v.currentDayIndex} · v{v.activeVersion}
                                </span>
                                <div className="mvp-subcell">{latest?.reason}</div>
                              </td>
                              <td className="mono">
                                {latest?.distanceKm} km · {latest?.durationHours} h
                                <div className="mvp-subcell">
                                  CVaR {latest?.cvar10Cost} · {latest?.modelVersion}
                                </div>
                              </td>
                              <td>
                                <div className="w2-action-row">
                                  <button
                                    type="button"
                                    className="w2-btn-secondary"
                                    onClick={() => handleAdvanceSavedVoyage(v.id)}
                                  >
                                    +1d Replan
                                  </button>
                                  <button
                                    type="button"
                                    className="w2-btn-primary"
                                    onClick={() => handleDownloadPdfBrief(v)}
                                  >
                                    {t.downloadBriefBtn}
                                  </button>
                                  <button
                                    type="button"
                                    className="w2-btn-secondary"
                                    onClick={() => handleVerifyReproducibility(v.id)}
                                  >
                                    Verify Repro
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {reproResult && (
                  <p className="w67-ok-inline" style={{ marginTop: 8 }}>
                    <strong>Reproducibility Check ({reproResult.voyageId}):</strong>{" "}
                    {reproResult.identical && reproResult.matchesStoredV1 ? "PASS — 100% deterministic match" : "DRIFT DETECTED"} ·
                    Hash <span className="mono">{reproResult.hashA}</span> (Δdist {reproResult.distanceDeltaKm} km)
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: ALERT SUBSCRIPTIONS (EMAIL/TELEGRAM/WEBHOOK) & API KEYS     */}
      {/* ================================================================= */}
      {tab === "alerts" && (
        <div className="w2-section">
          {!currentUser ? (
            <p className="w67-callout-banner">Sign in on Tab 01 to manage alert subscriptions and external API keys.</p>
          ) : (
            <div className="w2-charts-row">
              {/* Alert Subscriptions */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>Alert Subscriptions (Email · Telegram · HTTPS Webhook)</strong>
                  <span className="w2-sub-meta">Confidence Gate + Deduplication Throttle</span>
                </div>
                <form onSubmit={handleCreateAlertSub} className="w67-inline-grid">
                  <label>
                    Channel
                    <select
                      value={alertForm.channel}
                      onChange={(e) => setAlertForm({ ...alertForm, channel: e.target.value })}
                    >
                      <option value="email">Email (Resend / SMTP)</option>
                      <option value="telegram">Telegram Bot</option>
                      <option value="webhook">Webhook (HTTPS Public Only)</option>
                    </select>
                  </label>
                  <label>
                    Target (Email / @handle / https://...)
                    <input
                      type="text"
                      required
                      value={alertForm.target}
                      onChange={(e) => setAlertForm({ ...alertForm, target: e.target.value })}
                    />
                  </label>
                  <label>
                    Min Conf (0.5–0.99)
                    <input
                      type="number"
                      step="0.05"
                      min="0.5"
                      max="0.99"
                      value={alertForm.minConfidence}
                      onChange={(e) => setAlertForm({ ...alertForm, minConfidence: e.target.value })}
                    />
                  </label>
                  <label>
                    Throttle (min)
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      value={alertForm.throttleMinutes}
                      onChange={(e) => setAlertForm({ ...alertForm, throttleMinutes: e.target.value })}
                    />
                  </label>
                  <div className="w2-action-row" style={{ gridColumn: "1 / -1" }}>
                    <button type="submit" className="w2-btn-primary">
                      Add Alert Subscription
                    </button>
                    <button
                      type="button"
                      className="w2-btn-secondary"
                      onClick={() => handleEvaluateAlert("corridor_berg")}
                    >
                      Trigger Corridor Berg Alert
                    </button>
                    <button
                      type="button"
                      className="w2-btn-secondary"
                      onClick={() => handleEvaluateAlert("forecast_skill_drop")}
                    >
                      Trigger Skill-Drop Alert
                    </button>
                  </div>
                </form>
                {alertMsg && (
                  <p className={alertMsg.ok ? "w67-ok-inline" : "mvp-error-inline"} style={{ marginTop: 8 }}>
                    {alertMsg.text}
                  </p>
                )}

                <div className="w2-table-scroll" style={{ marginTop: 10 }}>
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th>Target</th>
                        <th>Conf / Throttle</th>
                        <th>Rules</th>
                      </tr>
                    </thead>
                    <tbody>
                      {alertSubs.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <span className="w67-badge cyan">{s.channel.toUpperCase()}</span>
                          </td>
                          <td className="mono">{s.target}</td>
                          <td className="mono">
                            ≥{Math.round(s.minConfidence * 100)}% · {s.throttleMinutes}m
                          </td>
                          <td>{s.ruleTypes.join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {alertEvents.length > 0 && (
                  <div className="w2-table-scroll" style={{ marginTop: 10 }}>
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Recent Dispatch Event</th>
                          <th>Channel</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {alertEvents.slice(0, 5).map((ev) => (
                          <tr key={ev.id}>
                            <td>
                              <strong>{ev.title}</strong>
                              <div className="mvp-subcell">{ev.summary}</div>
                            </td>
                            <td className="mono">{ev.channel}</td>
                            <td>
                              <span className={`w67-badge ${ev.status === "THROTTLED" ? "amber" : "green"}`}>
                                {ev.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* External API Keys & Per-Key Rate Limit */}
              <div className="w2-card">
                <div className="w2-card-head">
                  <strong>External API Keys &amp; Per-Key Rate Limiting (Day 50 &amp; 52)</strong>
                  <span className="w2-sub-meta">SHA-256 Hashed at Rest · X-API-Key Header</span>
                </div>
                <form onSubmit={handleIssueApiKey} className="w67-inline-grid">
                  <label>
                    Key Label
                    <input type="text" required value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} />
                  </label>
                  <label>
                    Rate Limit (req/min)
                    <input
                      type="number"
                      min="5"
                      max="600"
                      value={keyRateLimit}
                      onChange={(e) => setKeyRateLimit(Number(e.target.value))}
                    />
                  </label>
                  <div style={{ display: "flex", alignItems: "flex-end" }}>
                    <button type="submit" className="w2-btn-primary">
                      Generate API Key
                    </button>
                  </div>
                </form>

                {newlyIssuedKey && (
                  <div className="w67-callout-banner" style={{ marginTop: 10 }}>
                    <strong>Copy Once (never displayed again):</strong>{" "}
                    <code className="mono" style={{ wordBreak: "break-all" }}>
                      {newlyIssuedKey}
                    </code>
                  </div>
                )}
                {keyMsg && (
                  <p className={keyMsg.ok ? "w67-ok-inline" : "mvp-error-inline"} style={{ marginTop: 8 }}>
                    {keyMsg.text}
                  </p>
                )}

                <div className="w2-table-scroll" style={{ marginTop: 10 }}>
                  <table className="dss-table w2-compact-table">
                    <thead>
                      <tr>
                        <th>Label &amp; Prefix</th>
                        <th>Quota</th>
                        <th>Usage</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {apiKeys.map((k) => (
                        <tr key={k.id}>
                          <td>
                            <strong>{k.label}</strong>
                            <div className="mvp-subcell mono">{k.keyPrefix}</div>
                          </td>
                          <td className="mono">{k.rateLimitPerMin} req/min</td>
                          <td className="mono">{k.totalRequests} calls</td>
                          <td>
                            <button type="button" className="w2-btn-secondary" onClick={() => handleRevokeKey(k.id)}>
                              Revoke
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: ADMIN LABELING QUEUE & MODEL REGISTRY                       */}
      {/* ================================================================= */}
      {tab === "admin" && (
        <div className="w2-section">
          <div className="w2-card">
            <div className="w2-card-head">
              <strong>Admin SAR Labeling Queue Moderation (Day 49–50 RBAC)</strong>
              <span className="w2-sub-meta">Requires Admin JWT Role</span>
            </div>
            {!currentUser ? (
              <p className="w67-note-box">Sign in with an Admin account on Tab 01 to review queued false-detection reports.</p>
            ) : adminQueueError ? (
              <p className="mvp-error-inline">{adminQueueError}</p>
            ) : (
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Report ID</th>
                      <th>Detection</th>
                      <th>Reason &amp; Reporter</th>
                      <th>Status</th>
                      <th>Admin Moderation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminQueue.map((r) => (
                      <tr key={r.reportId}>
                        <td className="mono">{r.reportId}</td>
                        <td className="mono">{r.detectionId}</td>
                        <td>
                          <strong>{r.reason}</strong>
                          <div className="mvp-subcell">
                            {r.reportedBy} ({r.organization})
                          </div>
                        </td>
                        <td>
                          <span
                            className={`w67-badge ${
                              r.status === "APPROVED_FALSE_POSITIVE"
                                ? "green"
                                : r.status === "REJECTED_TRUE_BERG"
                                  ? "purple"
                                  : "amber"
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td>
                          <div className="w2-action-row">
                            <button
                              type="button"
                              className="w2-btn-secondary"
                              onClick={() => handleModerateReport(r.reportId, "APPROVED_FALSE_POSITIVE")}
                            >
                              Approve False
                            </button>
                            <button
                              type="button"
                              className="w2-btn-secondary"
                              onClick={() => handleModerateReport(r.reportId, "REJECTED_TRUE_BERG")}
                            >
                              Reject (True Berg)
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {registryData && (
            <div className="w2-card">
              <div className="w2-card-head">
                <strong>{registryData.registry}</strong>
                <span className="w2-sub-meta">{registryData.retentionPolicy}</span>
              </div>
              <div className="w2-table-scroll">
                <table className="dss-table w2-compact-table">
                  <thead>
                    <tr>
                      <th>Model &amp; Version</th>
                      <th>Stage</th>
                      <th>Artifact URI</th>
                      <th>Key Metrics</th>
                      <th>Retention Policy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {registryData.models.map((m) => (
                      <tr key={m.modelId}>
                        <td>
                          <strong>{m.name}</strong>
                          <div className="mvp-subcell mono">
                            {m.modelId} · v{m.version}
                          </div>
                        </td>
                        <td>
                          <span className={`w67-badge ${m.stage === "Production" ? "green" : "amber"}`}>{m.stage}</span>
                        </td>
                        <td className="mono" style={{ fontSize: 10.5 }}>
                          {m.artifactUri}
                        </td>
                        <td className="mono" style={{ fontSize: 10.5 }}>
                          {Object.entries(m.metrics)
                            .map(([k, v]) => `${k}:${v}`)
                            .join(" · ")}
                        </td>
                        <td>{m.retentionPolicy}</td>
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
      {/* TAB 4: OPS STATUS PAGE & STRUCTURED JSON LOGS (DAY 53)             */}
      {/* ================================================================= */}
      {tab === "ops" && (
        <div className="w2-section">
          {opsStatus && (
            <>
              <div className="w2-kpi-grid">
                <div className="w2-kpi">
                  <span>Platform Health</span>
                  <strong style={{ color: "#34d399" }}>{opsStatus.overallStatus}</strong>
                  <small>Sentry: {opsStatus.monitoring.sentryConnected ? "Connected" : "Env Placeholder Ready"}</small>
                </div>
                <div className="w2-kpi">
                  <span>Accounts &amp; Voyages</span>
                  <strong className="mono">
                    {opsStatus.counts.registeredUsers} Users · {opsStatus.counts.savedVoyages} Voyages
                  </strong>
                  <small>Persisted in server-side store</small>
                </div>
                <div className="w2-kpi">
                  <span>Keys &amp; Alert Rules</span>
                  <strong className="mono">
                    {opsStatus.counts.activeApiKeys} Keys · {opsStatus.counts.alertSubscriptions} Alerts
                  </strong>
                  <small>Per-key rate limit &amp; throttling active</small>
                </div>
                <div className="w2-kpi">
                  <span>Routing v2 Cache</span>
                  <strong className="mono">
                    {opsStatus.caches.routingV2.hits} Hits / {opsStatus.caches.routingV2.misses} Miss
                  </strong>
                  <small>Per-user cache key isolation</small>
                </div>
              </div>

              <div className="w2-charts-row">
                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>Scheduled &amp; Event-Driven Jobs</strong>
                    <span className="w2-sub-meta">Status Page Telemetry (Day 53)</span>
                  </div>
                  <div className="w2-table-scroll">
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Job</th>
                          <th>Schedule</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {opsStatus.jobs.map((j) => (
                          <tr key={j.job}>
                            <td>
                              <strong>{j.job}</strong>
                            </td>
                            <td className="mono">{j.schedule}</td>
                            <td>
                              <span className="w67-badge green">{j.status}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="w2-card">
                  <div className="w2-card-head">
                    <strong>Structured Ops Audit Log ({opsLogs.length})</strong>
                    <button type="button" className="w2-btn-secondary" onClick={loadPublicOps}>
                      Refresh
                    </button>
                  </div>
                  <div className="w2-table-scroll" style={{ maxHeight: 230 }}>
                    <table className="dss-table w2-compact-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Component</th>
                          <th>Event</th>
                        </tr>
                      </thead>
                      <tbody>
                        {opsLogs.slice(0, 14).map((l, idx) => (
                          <tr key={`${l.timestamp}-${idx}`}>
                            <td className="mono">{l.timestamp.slice(11, 19)}Z</td>
                            <td className="mono">{l.component}</td>
                            <td>
                              <span className={`w67-badge ${l.level === "WARN" ? "amber" : "cyan"}`}>{l.event}</span>
                            </td>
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
    </div>
  );
}
