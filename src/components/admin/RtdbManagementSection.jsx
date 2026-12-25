import { useState } from "react";
import {
  deleteRtdbManagementRecords,
  editRtdbManagementRecord,
  listRtdbManagementAudit,
  listRtdbManagementDirectory,
  listRtdbManagementRoots,
  readRtdbManagementRecord,
  resumeRtdbManagementOperation
} from "../../services/rtdbManagementClient.js";
import "./RtdbManagementSection.css";

function newOperationId() {
  return globalThis.crypto?.randomUUID?.()
    || `rtdb_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

function recordOptions(rootId, entry, ownerUid, knownId, targetUid, challengeId) {
  if (rootId === "playInvites") return { rootId, id: entry.inviteId };
  if (rootId === "boardAnnotations") return { rootId, scope: entry.scope, id: entry.id };
  if (rootId === "savedPlayGames") return { rootId, ownerUid, gameId: entry.id };
  if (rootId === "rooms") return { rootId, id: knownId };
  if (rootId === "challenges") return { rootId, targetUid, challengeId: entry.id || challengeId };
  return { rootId, id: entry.id };
}

function deleteItem(rootId, entry, ownerUid, targetUid, roomId, roomNode) {
  if (!entry?.versionHash) return null;
  if (rootId === "playInvites") return { id: entry.inviteId, expectedHash: entry.versionHash };
  if (rootId === "boardAnnotations") return { scope: entry.scope, id: entry.id, expectedHash: entry.versionHash };
  if (rootId === "savedPlayGames") return { ownerUid, gameId: entry.id, expectedHash: entry.versionHash };
  if (rootId === "challenges") return { targetUid, challengeId: entry.id, expectedHash: entry.versionHash };
  if (rootId === "rooms") return { roomId, node: roomNode, id: entry.id, expectedHash: entry.versionHash };
  return null;
}

function confirmLabel(rootId, count) {
  const noun = rootId === "playInvites" ? "PLAY INVITATIONS"
    : rootId === "savedPlayGames" ? "FINISHED GAMES"
      : rootId === "challenges" ? "TERMINAL CHALLENGES"
        : rootId === "rooms" ? "ROOM HISTORY RECORDS"
          : "ROOM ANNOTATIONS";
  return `DELETE ${count} ${noun}`;
}

export default function RtdbManagementSection() {
  const [expanded, setExpanded] = useState(false);
  const [roots, setRoots] = useState([]);
  const [rootId, setRootId] = useState("");
  const [ownerUid, setOwnerUid] = useState("");
  const [knownId, setKnownId] = useState("");
  const [targetUid, setTargetUid] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [roomNode, setRoomNode] = useState("history");
  const [entries, setEntries] = useState([]);
  const [cursorStack, setCursorStack] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);
  const [record, setRecord] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [selection, setSelection] = useState({});
  const [confirmText, setConfirmText] = useState("");
  const [auditEntries, setAuditEntries] = useState([]);
  const [lastOperationId, setLastOperationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadRoots = async () => {
    setBusy(true); setError("");
    try {
      const result = await listRtdbManagementRoots();
      setRoots(result.roots);
      const first = result.roots[0]?.id || "";
      if (!rootId && first) {
        setRootId(first);
        setCursorStack([null]);
        await loadPage(null, first);
      }
    } catch (err) {
      setError(err?.message || "Verified RTDB roots could not be loaded.");
    } finally { setBusy(false); }
  };

  const loadPage = async (cursor = null, selectedRootId = rootId, selectedOwnerUid = ownerUid) => {
    if (!selectedRootId) return;
    if (selectedRootId === "savedPlayGames" && !selectedOwnerUid) {
      setEntries([]); setNextCursor(null); setError("Choose a student from Live Board Summaries or enter their UID first."); return;
    }
    setBusy(true); setError(""); setRecord(null); setSelection({});
    try {
      const result = await listRtdbManagementDirectory({
        rootId: selectedRootId, cursor, limit: 25,
        ...(selectedRootId === "savedPlayGames" ? { ownerUid: selectedOwnerUid } : {}),
        ...(selectedRootId === "challenges" && targetUid ? { targetUid } : {}),
        ...(selectedRootId === "rooms" && knownId && roomNode ? { roomId: knownId, node: roomNode } : {})
      });
      setEntries(result.entries);
      setNextCursor(result.nextCursor || null);
      if (result.requiresKnownId) setMessage("Enter a known record ID. Root-wide room and challenge scans are disabled because their parent branches have no safe index.");
      else setMessage("");
    } catch (err) {
      setEntries([]); setNextCursor(null); setError(err?.message || "The RTDB directory could not be loaded.");
    } finally { setBusy(false); }
  };

  const refresh = async () => { setCursorStack([null]); await loadPage(null); };

  const open = async () => {
    const next = !expanded;
    setExpanded(next);
    if (next) {
      if (roots.length === 0) await loadRoots();
      await loadAudit();
    }
  };

  const inspect = async (entry = {}) => {
    if (rootId === "challenges" && entry.id) setChallengeId(entry.id);
    setBusy(true); setError(""); setRecord(null); setEditValue("");
    try {
      const result = await readRtdbManagementRecord(recordOptions(rootId, entry, ownerUid, knownId, targetUid, challengeId));
      setRecord(result);
      if (rootId === "playInvites" && result.canEdit) setEditValue(result.record.initialFen || "");
      else if (rootId === "boardAnnotations" && result.canEdit) setEditValue(JSON.stringify(result.record.shapes || [], null, 2));
    } catch (err) { setError(err?.message || "The selected record could not be inspected."); }
    finally { setBusy(false); }
  };

  const saveEdit = async () => {
    if (!record?.versionHash) return;
    const operationId = newOperationId();
    setLastOperationId(operationId); setBusy(true); setError(""); setMessage("");
    try {
      const value = rootId === "boardAnnotations" ? JSON.parse(editValue) : editValue;
      const result = await editRtdbManagementRecord({
        rootId, id: record.id, ...(rootId === "boardAnnotations" ? { scope: "room" } : {}),
        field: rootId === "playInvites" ? "initialFen" : "shapes",
        value, expectedHash: record.versionHash, operationId
      });
      setMessage(`Record updated. Operation ${operationId}; version ${result.newVersionHash}.`);
      await inspect(rootId === "playInvites" ? { inviteId: record.id } : { scope: "room", id: record.id });
      await refresh();
    } catch (err) { setError(err?.message || "The record could not be updated."); }
    finally { setBusy(false); }
  };

  const selectedItems = Object.values(selection).filter(Boolean);
  const runDelete = async (items) => {
    if (!items.length) return;
    const required = confirmLabel(rootId, items.length);
    if (confirmText !== required) { setError(`Type “${required}” to confirm permanent deletion.`); return; }
    const operationId = newOperationId();
    setLastOperationId(operationId); setBusy(true); setError(""); setMessage("");
    try {
      const result = await deleteRtdbManagementRecords({ rootId, items, confirmToken: required, operationId });
      setMessage(`Permanent deletion finished: ${result.deleted} removed, ${result.alreadyAbsent} already absent, ${result.changed} changed, ${result.protected} protected. Operation ${operationId}.`);
      setConfirmText(""); setSelection({}); setRecord(null);
      await refresh();
      await loadAudit();
    } catch (err) { setError(err?.message || "The deletion could not be completed. The operation can be resumed from Recent operations."); }
    finally { setBusy(false); }
  };

  const loadAudit = async () => {
    setBusy(true); setError("");
    try {
      const result = await listRtdbManagementAudit({ limit: 20 });
      setAuditEntries(result.entries || []);
    } catch (err) { setError(err?.message || "Recent management operations could not be loaded."); }
    finally { setBusy(false); }
  };

  const resumeOperation = async (operationId) => {
    setBusy(true); setError(""); setMessage(""); setLastOperationId(operationId);
    try {
      const result = await resumeRtdbManagementOperation(operationId);
      setMessage(`Operation ${operationId} recovered with ${result?.affectedCount ?? 0} affected record(s).`);
      await loadAudit();
      await refresh();
    } catch (err) { setError(err?.message || "The operation could not be resumed safely."); }
    finally { setBusy(false); }
  };

  const toggleSelection = (entry, checked) => {
    const item = deleteItem(rootId, entry, ownerUid, targetUid, knownId, roomNode);
    if (!item) return;
    const key = `${rootId}:${entry.scope || ""}:${entry.inviteId || entry.id}`;
    setSelection((current) => {
      const next = { ...current };
      if (checked) next[key] = item;
      else delete next[key];
      return next;
    });
  };

  const canBulkDelete = ["playInvites", "boardAnnotations", "savedPlayGames", "challenges", "rooms"].includes(rootId);
  const shouldShowKnownInput = rootId === "rooms" || rootId === "challenges";
  const canInspectKnown = rootId === "rooms" ? Boolean(knownId) : rootId === "challenges" ? Boolean(targetUid && challengeId) : false;

  return (
    <section className="card rtdb-management" data-testid="rtdb-management-section">
      <div className="rtdb-management__heading">
        <div>
          <h2>Firebase RTDB Management</h2>
          <p>Bounded, manual browsing and audited path-specific management through trusted Cloud Functions.</p>
        </div>
        <button className="btn" type="button" aria-expanded={expanded} aria-controls="rtdb-management-browser"
          data-testid="rtdb-management-toggle" onClick={open}>
          {expanded ? "Hide browser" : "Open browser"}
        </button>
      </div>

      {expanded && (
        <div id="rtdb-management-browser" className="rtdb-management__browser">
          <div className="rtdb-management__toolbar">
            <label><span>Verified RTDB root</span>
              <select value={rootId} data-testid="rtdb-management-root-select" disabled={busy || roots.length === 0}
                onChange={async (event) => {
                  const selected = event.target.value;
                  setRootId(selected); setEntries([]); setRecord(null); setSelection({}); setCursorStack([null]); setNextCursor(null); setError("");
                  if (!["rooms", "challenges", "savedPlayGames"].includes(selected)) await loadPage(null, selected);
                }}>
                <option value="">Choose a root</option>
                {roots.map((root) => <option key={root.id} value={root.id}>{root.label}</option>)}
              </select>
            </label>
            {rootId && !shouldShowKnownInput && rootId !== "savedPlayGames" && (
              <button type="button" disabled={busy} onClick={() => loadPage(null)}>Refresh directory</button>
            )}
            {rootId === "savedPlayGames" && (
              <label><span>Student UID</span><input value={ownerUid} onChange={(event) => setOwnerUid(event.target.value)} maxLength={128} /></label>
            )}
            {rootId === "savedPlayGames" && <button type="button" disabled={busy || !ownerUid} onClick={() => { setCursorStack([null]); loadPage(null, rootId, ownerUid); }}>Load saved games</button>}
            {rootId === "rooms" && (
              <>
                <label><span>Known room ID</span><input value={knownId} onChange={(event) => setKnownId(event.target.value)} maxLength={128} /></label>
                <button type="button" disabled={busy || !knownId} onClick={() => inspect({})}>Inspect room</button>
                <label><span>Room child page</span><select value={roomNode} onChange={(event) => setRoomNode(event.target.value)}><option value="history">Move history</option><option value="redoStack">Redo history</option></select></label>
                <button type="button" disabled={busy || !knownId} onClick={() => { setCursorStack([null]); loadPage(null); }}>Load child page</button>
              </>
            )}
            {rootId === "challenges" && (
              <>
                <label><span>Target UID</span><input value={targetUid} onChange={(event) => setTargetUid(event.target.value)} maxLength={128} /></label>
                <button type="button" disabled={busy || !targetUid} onClick={() => { setCursorStack([null]); loadPage(null, rootId); }}>Browse target challenges</button>
                <label><span>Sender UID</span><input value={challengeId} onChange={(event) => setChallengeId(event.target.value)} maxLength={128} /></label>
                <button type="button" disabled={busy || !canInspectKnown} onClick={() => inspect({})}>Inspect challenge</button>
              </>
            )}
          </div>

          <p className="rtdb-management__note">
            Authorization state and server secrets are excluded. Live boards, pending or accepted challenges, active rooms, pending invitations, online presence, and operational locks stay protected. Room history can be removed only by known key after a terminal-state check; room-wide enumeration remains disabled.
          </p>
          {error && <p className="rtdb-management__error" role="alert">{error}</p>}
          {message && <p className="rtdb-management__message" role="status">{message}</p>}
          {busy && <p role="status">Working...</p>}

          {entries.length > 0 && (
            <>
              <div className="rtdb-management__table-wrap">
                <table className="rtdb-management__table">
                  <thead><tr>
                    {canBulkDelete && <th scope="col">Select</th>}
                    <th scope="col">Path / key</th><th scope="col">Details</th><th scope="col">Capability</th><th scope="col">Record</th>
                  </tr></thead>
                  <tbody>
                    {entries.map((entry) => {
                      const key = `${rootId}:${entry.scope || ""}:${entry.inviteId || entry.id}`;
                      const canDelete = entry.canDelete === true && Boolean(entry.versionHash);
                      const title = entry.inviteId || (entry.scope ? `${entry.scope}s/${entry.id}` : entry.id);
                      return <tr key={entry.recordKey || entry.id}>
                        {canBulkDelete && <td><input aria-label={`Select ${title} for deletion`} type="checkbox" disabled={!canDelete || busy || selectedItems.length >= 20 && !selection[key]}
                          checked={Boolean(selection[key])} onChange={(event) => toggleSelection(entry, event.target.checked)} /></td>}
                        <td><code>{title}</code></td>
                        <td>{entry.status || entry.email || entry.label || (entry.online !== undefined ? entry.online ? "online" : "offline" : entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : "—")}
                          {entry.moveCount !== undefined ? ` · ${entry.moveCount} moves` : ""}</td>
                        <td>{canDelete ? "Eligible (rechecked on server)" : entry.canEdit ? "Read / edit" : "Read only"}</td>
                        <td>
                        {rootId === "liveBoards" ? <>
                            <button type="button" disabled={busy} onClick={() => inspect(entry)}>Inspect summary</button>{" "}
                            <button type="button" disabled={busy} onClick={async () => {
                              setOwnerUid(entry.id); setRootId("savedPlayGames"); setCursorStack([null]); setEntries([]); setRecord(null);
                              await loadPage(null, "savedPlayGames", entry.id);
                            }}>Saved games</button>
                          </>
                            : rootId === "rooms" && (roomNode === "history" || roomNode === "redoStack") ? <code>{JSON.stringify(entry.value)}</code>
                              : <button type="button" disabled={busy} data-testid={`rtdb-management-inspect-${entry.inviteId || entry.id}`} onClick={() => inspect(entry)}>Inspect</button>}
                        </td>
                      </tr>;
                    })}
                    {entries.length === 0 && <tr><td colSpan={canBulkDelete ? 5 : 4}>No verified records on this page.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="rtdb-management__pagination">
                <button type="button" disabled={busy || cursorStack.length <= 1} onClick={async () => {
                  const previous = cursorStack.slice(0, -1); setCursorStack(previous); await loadPage(previous.at(-1) || null);
                }}>Previous</button>
                <span>{entries.length} verified rows; total not counted</span>
                <button type="button" disabled={busy || !nextCursor} onClick={async () => {
                  const next = nextCursor; setCursorStack((current) => [...current, next]); await loadPage(next);
                }}>Next</button>
              </div>
            </>
          )}

          {canBulkDelete && selectedItems.length > 0 && (
            <div className="rtdb-management__delete-box">
              <p>{selectedItems.length} selected record(s) will be permanently deleted only if the server still verifies their current schema and lifecycle.</p>
              <label><span>Type <code>{confirmLabel(rootId, selectedItems.length)}</code></span>
                <input value={confirmText} onChange={(event) => setConfirmText(event.target.value)} autoComplete="off" /></label>
              <button type="button" className="rtdb-management__danger" disabled={busy || confirmText !== confirmLabel(rootId, selectedItems.length)} onClick={() => runDelete(selectedItems)}>
                Permanently delete selected records
              </button>
            </div>
          )}

          {record && (
            <section className="rtdb-management__record" aria-label="Inspected RTDB record">
              <h3>Record: <code>{record.id || record.inviteId || knownId}</code></h3>
              {record.readOnlyReason && <p className="rtdb-management__note">{record.readOnlyReason}</p>}
              {record.truncated && <p className="rtdb-management__note">Structured preview only. Omitted children: {record.truncatedPaths?.join(", ") || "some large fields"}.</p>}
              <pre data-testid="rtdb-management-record">{JSON.stringify(record.record, null, 2)}</pre>
              {record.canEdit && rootId === "playInvites" && (
                <div className="rtdb-management__editor">
                  <label><span>Starting FEN (pending invitation only)</span><textarea value={editValue} onChange={(event) => setEditValue(event.target.value)} maxLength={128} rows={3} /></label>
                  <button type="button" disabled={busy || !editValue.trim()} onClick={saveEdit}>Save starting position</button>
                </div>
              )}
              {record.canEdit && rootId === "boardAnnotations" && (
                <div className="rtdb-management__editor">
                  <label><span>Room annotation shapes JSON</span><textarea value={editValue} onChange={(event) => setEditValue(event.target.value)} rows={8} /></label>
                  <button type="button" disabled={busy} onClick={saveEdit}>Save shapes</button>
                </div>
              )}
              {record.canDelete && canBulkDelete && (
                <div className="rtdb-management__delete-box">
                  <p>{record.deleteReason || "This record appears eligible; the server rechecks eligibility immediately before mutation."}</p>
                  <label><span>Type <code>{confirmLabel(rootId, 1)}</code></span>
                    <input value={confirmText} onChange={(event) => setConfirmText(event.target.value)} autoComplete="off" /></label>
                  <button type="button" className="rtdb-management__danger" disabled={busy || confirmText !== confirmLabel(rootId, 1)} onClick={() => {
                    const entry = rootId === "playInvites" ? { inviteId: record.id, versionHash: record.versionHash }
                      : rootId === "boardAnnotations" ? { scope: "room", id: record.id, versionHash: record.versionHash }
                        : rootId === "challenges" ? { id: challengeId, versionHash: record.versionHash }
                          : { id: record.id, versionHash: record.versionHash };
                    const item = deleteItem(rootId, entry, ownerUid, targetUid, knownId, roomNode);
                    if (item) runDelete([item]);
                  }}>Permanently delete this record</button>
                </div>
              )}
            </section>
          )}

          <section className="rtdb-management__audit">
            <div className="rtdb-management__audit-heading">
              <div><h3>Recent management operations</h3><p>Started operations remain visible for recovery; completed audit events are immutable.</p></div>
              <button type="button" disabled={busy} onClick={loadAudit}>Refresh audit</button>
            </div>
            {auditEntries.length > 0 && <div className="rtdb-management__table-wrap">
              <table className="rtdb-management__table"><thead><tr><th>Operation</th><th>Path</th><th>Status</th><th>Results</th><th>Recovery</th></tr></thead>
                <tbody>{auditEntries.map((entry) => <tr key={entry.key}>
                  <td><code>{entry.operationId}</code><br /><small>{entry.opType} · {entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : ""}</small></td>
                  <td><code>{entry.path}</code></td>
                  <td>{entry.operationStatus || entry.state}</td>
                  <td>{entry.affectedCount ?? "—"}{entry.progress && Object.keys(entry.progress).length ? ` · ${JSON.stringify(entry.progress)}` : ""}</td>
                  <td>{entry.operationStatus === "started" && <button type="button" disabled={busy} onClick={() => resumeOperation(entry.operationId)}>Resume / reconcile</button>}</td>
                </tr>)}</tbody>
              </table>
            </div>}
          </section>
        </div>
      )}
    </section>
  );
}
