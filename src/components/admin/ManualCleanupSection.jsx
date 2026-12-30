import { useState } from "react";
import {
  manualCleanupPreview,
  manualCleanupRun,
  manualCleanupStatus,
  manualCleanupResume,
  manualCleanupHistory,
} from "../../services/manualCleanupClient.js";

const HOUR_OPTIONS = [1, 5, 12, 24, 48, 72];

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

function formatTime(ms) {
  if (!ms) return "—";
  try {
    return new Date(Number(ms)).toLocaleString();
  } catch {
    return "—";
  }
}

function statusLabel(status) {
  switch (status) {
    case "pending": return "Pending";
    case "running": return "Running";
    case "paused": return "Paused / interrupted";
    case "completed": return "Completed";
    case "partially_completed": return "Partially completed";
    case "failed": return "Failed";
    default: return status || "Unknown";
  }
}

export default function ManualCleanupSection({ parentBusy = false, onMessage }) {
  const [cleanupHours, setCleanupHours] = useState(48);
  const [preview, setPreview] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localMsg, setLocalMsg] = useState("");
  const [operationId, setOperationId] = useState(null);
  const [opResult, setOpResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const isBusy = busy || parentBusy;
  const setStatusMsg = (msg) => {
    setLocalMsg(msg);
    if (typeof onMessage === "function") onMessage(msg);
  };

  const canExecuteCleanup = !isBusy
    && Boolean(preview?.previewId)
    && preview.selectedHours === cleanupHours
    && preview.truncated !== true
    && Number(preview.eligible || 0) > 0;

  const handlePreview = async () => {
    if (isBusy) return;
    setBusy(true);
    setPreview(null);
    setConfirmOpen(false);
    setStatusMsg("");
    try {
      const r = await manualCleanupPreview({ selectedHours: cleanupHours, maxPages: 25 });
      setPreview(r);
      setStatusMsg(`Preview ready: ${r.eligible ?? 0} eligible record(s) at ${cleanupHours}h threshold.`);
    } catch (e) {
      setPreview(null);
      setConfirmOpen(false);
      setStatusMsg(e?.message || "Manual cleanup preview failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleExecute = async () => {
    if (!canExecuteCleanup) return;
    setConfirmOpen(false);
    setBusy(true);
    setStatusMsg("Starting manual cleanup...");
    setOpResult({ status: "running", progress: { totalEligible: preview?.eligible ?? 0, processed: 0, deleted: 0, protected: 0, skipped: 0, failed: 0 } });
    try {
      let r = await manualCleanupRun({ selectedHours: cleanupHours, previewId: preview.previewId, maxPages: 25 });
      setPreview(null);
      setOperationId(r.operationId || null);
      setOpResult(r);
      // Automatically continue bounded server invocations until drained so one click cleans all eligible records.
      let autoRounds = 0;
      while (r?.operationId && r?.status === "paused" && r?.stopReason === "execution-deadline" && autoRounds < 20) {
        autoRounds += 1;
        setStatusMsg(`Continuing cleanup (pass ${autoRounds + 1})... deleted ${r.progress?.deleted ?? 0} so far.`);
        r = await manualCleanupResume({ operationId: r.operationId, maxPages: 25 });
        setOpResult(r);
      }
      setStatusMsg(`Cleanup ${statusLabel(r.status)}: deleted ${r.progress?.deleted ?? 0}, failed ${r.progress?.failed ?? 0}.`);
    } catch (e) {
      setOpResult({ status: "failed", reason: e?.message || "Cleanup run failed." });
      setStatusMsg(e?.message || "Manual cleanup failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshStatus = async () => {
    if (isBusy || !operationId) return;
    setBusy(true);
    try {
      const r = await manualCleanupStatus({ operationId });
      if (r?.operation) {
        setOpResult({ ...r.operation, operationId });
        setStatusMsg(`Status: ${statusLabel(r.operation.status)}.`);
      }
    } catch (e) {
      setStatusMsg(e?.message || "Status refresh failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    if (isBusy || !operationId) return;
    setBusy(true);
    setStatusMsg("Resuming manual cleanup...");
    try {
      const r = await manualCleanupResume({ operationId, maxPages: 25 });
      setOpResult(r);
      setStatusMsg(`Resume ${statusLabel(r.status)}: deleted ${r.progress?.deleted ?? 0}.`);
    } catch (e) {
      setStatusMsg(e?.message || "Resume failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleLoadHistory = async () => {
    if (isBusy) return;
    setBusy(true);
    try {
      const r = await manualCleanupHistory({ limit: 30 });
      setHistory(Array.isArray(r?.entries) ? r.entries : []);
      setHistoryLoaded(true);
    } catch (e) {
      setStatusMsg(e?.message || "History load failed.");
    } finally {
      setBusy(false);
    }
  };

  const totalEligible = Number(opResult?.progress?.totalEligible || 0);
  const processed = Number(opResult?.progress?.processed || 0);
  const pct = totalEligible > 0 ? Math.min(100, Math.round((processed / totalEligible) * 100)) : (opResult?.status === "completed" ? 100 : 0);
  const canResume = Boolean(operationId) && ["paused", "partially_completed", "pending"].includes(opResult?.status);

  return (
    <section
      className="card"
      data-testid="manual-cleanup-section"
      style={{ marginTop: 24, padding: 16, borderRadius: 10, border: "1px solid #cbd5e1", background: "#f8fafc" }}
    >
      <h2 style={{ marginTop: 0, marginBottom: 6 }}>Database Cleanup</h2>
      <p style={{ marginTop: 0, color: "#475569", fontSize: 14 }}>
        Owner-controlled manual RTDB cleanup. Select an age threshold, preview eligible temporary records, and run cleanup when ready. No automatic deletion runs from this panel.
      </p>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
          <span>Age threshold:</span>
          <select
            data-testid="manual-cleanup-hours"
            value={cleanupHours}
            onChange={(e) => {
              setCleanupHours(Number(e.target.value));
              setPreview(null);
              setConfirmOpen(false);
            }}
            disabled={isBusy}
          >
            {HOUR_OPTIONS.map((h) => (
              <option key={h} value={h}>{h} {h === 1 ? "Hour" : "Hours"}</option>
            ))}
          </select>
        </label>

        <button type="button" data-testid="manual-cleanup-preview-btn" disabled={isBusy} onClick={handlePreview}>
          Preview Cleanup
        </button>

        <button
          type="button"
          data-testid="manual-cleanup-run-btn"
          disabled={!canExecuteCleanup}
          onClick={() => { if (canExecuteCleanup) setConfirmOpen(true); }}
          style={{
            background: canExecuteCleanup ? "#b91c1c" : "#94a3b8",
            color: "#fff",
            border: "none",
            padding: "6px 12px",
            borderRadius: 6,
            cursor: canExecuteCleanup ? "pointer" : "not-allowed",
          }}
        >
          Clean Up Now
        </button>

        {canResume && (
          <button type="button" data-testid="manual-cleanup-resume-btn" disabled={isBusy} onClick={handleResume}>
            Resume
          </button>
        )}

        {operationId && (
          <button type="button" data-testid="manual-cleanup-status-btn" disabled={isBusy} onClick={handleRefreshStatus}>
            Refresh Status
          </button>
        )}

        <button type="button" data-testid="manual-cleanup-history-btn" disabled={isBusy} onClick={handleLoadHistory}>
          Load History
        </button>
      </div>

      {confirmOpen && canExecuteCleanup && (
        <div
          data-testid="manual-cleanup-confirm"
          role="alertdialog"
          aria-label="Confirm permanent cleanup"
          style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "#fef2f2", border: "1px solid #fca5a5" }}
        >
          <p style={{ margin: "0 0 8px", color: "#7f1d1d", fontSize: 14 }}>
            Permanently delete eligible temporary records older than <strong>{cleanupHours} {cleanupHours === 1 ? "hour" : "hours"}</strong>?
            {preview ? ` Preview found ${preview.eligible} eligible record(s) (~${preview.estimatedReclaimableBytesFormatted || formatBytes(preview.estimatedReclaimableBytes)})${preview.truncated ? " [preview truncated; additional records may exist]" : ""}.` : ""}
            {" "}Active games, profiles, roles, progress, and permanent records are protected.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              data-testid="manual-cleanup-confirm-yes"
              disabled={isBusy}
              onClick={handleExecute}
              style={{ background: "#991b1b", color: "#fff", border: "none", padding: "6px 12px", borderRadius: 6, cursor: "pointer" }}
            >
              Confirm Permanent Delete
            </button>
            <button type="button" data-testid="manual-cleanup-confirm-cancel" disabled={isBusy} onClick={() => setConfirmOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {localMsg && (
        <p data-testid="manual-cleanup-message" style={{ marginTop: 10, marginBottom: 0, fontSize: 13, color: "#0f172a" }}>
          {localMsg}
        </p>
      )}

      {preview && (
        <div data-testid="manual-cleanup-preview-summary" style={{ marginTop: 14, padding: 12, background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0" }}>
          <h3 style={{ marginTop: 0, marginBottom: 8, fontSize: 15 }}>Read-Only Preview ({preview.selectedHours}h threshold)</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, fontSize: 13 }}>
            <div><strong>Inspected:</strong> {preview.inspected ?? 0}</div>
            <div><strong>Eligible:</strong> {preview.eligible ?? 0}</div>
            <div><strong>Protected:</strong> {preview.protected ?? 0}</div>
            <div><strong>Missing Timestamp:</strong> {preview.missingTimestamp ?? 0}</div>
            <div><strong>Ambiguous:</strong> {preview.ambiguous ?? 0}</div>
            <div><strong>Est. Reclaimable:</strong> {preview.estimatedReclaimableBytesFormatted || formatBytes(preview.estimatedReclaimableBytes)}</div>
          </div>
          <p style={{ margin: "8px 0", fontSize: 12, color: "#64748b" }}>
            Cutoff: {formatTime(preview.cutoff)} | Truncated: {preview.truncated ? "Yes" : "No"}
          </p>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                  <th style={{ padding: "4px 6px" }}>Category</th>
                  <th style={{ padding: "4px 6px" }}>Inspected</th>
                  <th style={{ padding: "4px 6px" }}>Eligible</th>
                  <th style={{ padding: "4px 6px" }}>Protected</th>
                  <th style={{ padding: "4px 6px" }}>Missing TS</th>
                  <th style={{ padding: "4px 6px" }}>Ambiguous</th>
                  <th style={{ padding: "4px 6px" }}>Est. Size</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(preview.byCategory || {}).map(([cat, row]) => (
                  <tr key={cat} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "4px 6px" }}>{cat}</td>
                    <td style={{ padding: "4px 6px" }}>{row.inspected ?? 0}</td>
                    <td style={{ padding: "4px 6px" }}>{row.eligible ?? 0}</td>
                    <td style={{ padding: "4px 6px" }}>{row.protected ?? 0}</td>
                    <td style={{ padding: "4px 6px" }}>{row.missingTimestamp ?? 0}</td>
                    <td style={{ padding: "4px 6px" }}>{row.ambiguous ?? 0}</td>
                    <td style={{ padding: "4px 6px" }}>{formatBytes(row.estimatedBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {opResult && (
        <div data-testid="manual-cleanup-progress" style={{ marginTop: 14, padding: 12, background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0" }}>
          <h3 style={{ marginTop: 0, marginBottom: 8, fontSize: 15 }}>
            Operation Status: <span data-testid="manual-cleanup-status">{statusLabel(opResult.status)}</span>
          </h3>
          {operationId && <p style={{ margin: "0 0 8px", fontSize: 12, color: "#64748b" }}>ID: {operationId}</p>}
          <div style={{ width: "100%", height: 10, background: "#e2e8f0", borderRadius: 999, overflow: "hidden", marginBottom: 8 }}>
            <div style={{ width: `${pct}%`, height: "100%", background: opResult.status === "failed" ? "#dc2626" : "#0284c7" }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, fontSize: 13 }}>
            <div><strong>Progress:</strong> {pct}%</div>
            <div><strong>Total Eligible:</strong> {totalEligible}</div>
            <div><strong>Processed:</strong> {processed}</div>
            <div><strong>Deleted:</strong> {opResult.progress?.deleted ?? 0}</div>
            <div><strong>Protected:</strong> {opResult.progress?.protected ?? 0}</div>
            <div><strong>Skipped:</strong> {opResult.progress?.skipped ?? 0}</div>
            <div><strong>Failed:</strong> {opResult.progress?.failed ?? 0}</div>
            <div><strong>Current:</strong> {opResult.progress?.currentCategory || "—"}</div>
          </div>
          {(opResult.startedAt || opResult.completedAt || opResult.elapsedMs != null) && (
            <p style={{ margin: "8px 0 0", fontSize: 12, color: "#64748b" }}>
              Age: {opResult.selectedHours ?? cleanupHours}h | Cutoff: {formatTime(opResult.cutoff)} | Started: {formatTime(opResult.startedAt)} | Completed: {formatTime(opResult.completedAt)} | Elapsed: {opResult.elapsedMs != null ? `${opResult.elapsedMs} ms` : "—"} | Est. Reduced: {formatBytes(opResult.estimatedReclaimableBytes)}
            </p>
          )}
        </div>
      )}

      {historyLoaded && (
        <div data-testid="manual-cleanup-history" style={{ marginTop: 14, padding: 12, background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0" }}>
          <h3 style={{ marginTop: 0, marginBottom: 8, fontSize: 15 }}>Recent Cleanup History ({history.length})</h3>
          {history.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>No manual cleanup runs recorded yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                    <th style={{ padding: "4px 6px" }}>Operation</th>
                    <th style={{ padding: "4px 6px" }}>Age</th>
                    <th style={{ padding: "4px 6px" }}>Status</th>
                    <th style={{ padding: "4px 6px" }}>Deleted</th>
                    <th style={{ padding: "4px 6px" }}>Protected</th>
                    <th style={{ padding: "4px 6px" }}>Failed</th>
                    <th style={{ padding: "4px 6px" }}>Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.operationId} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "4px 6px" }}>{h.operationId}</td>
                      <td style={{ padding: "4px 6px" }}>{h.selectedHours}h</td>
                      <td style={{ padding: "4px 6px" }}>{statusLabel(h.status)}</td>
                      <td style={{ padding: "4px 6px" }}>{h.deleted ?? 0}</td>
                      <td style={{ padding: "4px 6px" }}>{h.protected ?? 0}</td>
                      <td style={{ padding: "4px 6px" }}>{h.failed ?? 0}</td>
                      <td style={{ padding: "4px 6px" }}>{formatTime(h.completedAt || h.recordedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
