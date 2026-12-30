import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import {
  disableAccount,
  listAuthorizationAccounts,
  recoverAccountLifecycle,
  setStudentLessonPermissions,
  setTeacherLessonPermissions,
  setTrustedRole
} from "../services/authorizationClient.js";
import RtdbManagementSection from "../components/admin/RtdbManagementSection.jsx";
import ManualCleanupSection from "../components/admin/ManualCleanupSection.jsx";

export default function AuthorizationAdmin() {
  const { user, roles, accountStatus, authorizationReady } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedUid, setSelectedUid] = useState("");
  const [assignedRole, setAssignedRole] = useState("teacher");
  const [selectedPermTeacher, setSelectedPermTeacher] = useState("");
  const [permissionForm, setPermissionForm] = useState({});
  const [savedForm, setSavedForm] = useState({});
  const [savedRevision, setSavedRevision] = useState(0);
  const [permCollapsed, setPermCollapsed] = useState(false);
  const [selectedPermStudent, setSelectedPermStudent] = useState("");
  const [studentPermissionForm, setStudentPermissionForm] = useState({});
  const [studentSavedForm, setStudentSavedForm] = useState({});
  const [studentSavedRevision, setStudentSavedRevision] = useState(0);
  const [studentPermCollapsed, setStudentPermCollapsed] = useState(false);

  const refresh = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const accountPage = await listAuthorizationAccounts();
      setAccounts(accountPage.users || []);
      setMessage("");
    } catch (error) {
      setAccounts([]);
      setLoadError(error?.message || "Authorization data could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authorizationReady && accountStatus === "active" && roles?.platformAdmin) refresh();
  }, [authorizationReady, accountStatus, roles?.platformAdmin]);

  const run = async (operation) => {
    setBusy(true);
    setMessage("");
    try {
      await operation();
      await refresh();
      setMessage("Authorization operation completed.");
    } catch (error) {
      setMessage(error?.message || "Authorization operation failed.");
    } finally {
      setBusy(false);
    }
  };

  const currentRole = (account) => account.roles?.platformAdmin
    ? "platformAdmin"
    : account.roles?.teacher
      ? "teacher"
      : "student";

  const selectedAccount = accounts.find((account) => account.uid === selectedUid) || null;
  const selectedAccountRole = selectedAccount ? currentRole(selectedAccount) : "student";
  const canAssignSelectedRole = Boolean(selectedAccount
    && selectedAccount.accountStatus === "active"
    && !selectedAccount.disabled
    && !selectedAccount.anonymous
    && selectedAccount.providers?.includes("password")
    && selectedAccountRole !== assignedRole);

  const assignSelectedRole = () => {
    if (!canAssignSelectedRole) return;
    return run(() => setTrustedRole({ targetUid: selectedAccount.uid, role: assignedRole, action: "grant" }));
  };

  const makeStudentByDefault = (account) => {
    const role = currentRole(account);
    if (role === "student") return;
    return run(() => setTrustedRole({ targetUid: account.uid, role, action: "revoke" }));
  };

  const LESSON_LEVELS = [
    { id: "beginner-1", label: "Beginner Level 1" },
    { id: "beginner-2", label: "Beginner Level 2" },
    { id: "intermediate-1", label: "Intermediate Level 1" },
    { id: "intermediate-2", label: "Intermediate Level 2" },
    { id: "advanced", label: "Advanced Level" }
  ];

  const teacherOptions = accounts.filter(
    (account) => account.roles?.teacher === true && account.accountStatus === "active" && !account.disabled && !account.anonymous
  );

  const studentOptions = accounts.filter(
    (account) => account.roles?.teacher !== true && account.roles?.platformAdmin !== true && account.accountStatus === "active" && !account.disabled && !account.anonymous
  );

  const savedLevels = (form) => LESSON_LEVELS.filter((l) => form[l.id] === true).map((l) => l.label);

  const studentSavedLevels = (form) => LESSON_LEVELS.filter((l) => form[l.id] === true).map((l) => l.label);

  const permDirty = JSON.stringify(permissionForm) !== JSON.stringify(savedForm);
  const studentPermDirty = JSON.stringify(studentPermissionForm) !== JSON.stringify(studentSavedForm);

  const grantedKeys = (form) =>
    Object.fromEntries(LESSON_LEVELS.filter((l) => form[l.id] === true).map((l) => [l.id, true]));

  // Sync the permission form to the selected teacher's saved permissions.
  useEffect(() => {
    const account = accounts.find((a) => a.uid === selectedPermTeacher) || null;
    const saved = account?.lessonPermissions || {};
    const next = {};
    LESSON_LEVELS.forEach((l) => { next[l.id] = !!saved[l.id]; });
    setPermissionForm(next);
    setSavedForm(next);
    setSavedRevision(Number(account?.lessonPermissionRevision || 0));
  }, [selectedPermTeacher, accounts]);

  // Sync the permission form to the selected student's saved permissions.
  // Students without a custom permission record resolve to defaults (beginner-1 + beginner-2).
  useEffect(() => {
    const account = accounts.find((a) => a.uid === selectedPermStudent) || null;
    const saved = account?.lessonPermissions || {};
    const revision = Number(account?.lessonPermissionRevision || 0);
    const hasCustom = saved && Object.keys(saved).length > 0;
    const isExplicitlyCleared = !hasCustom && revision > 0;
    const effective = isExplicitlyCleared ? {} : (hasCustom ? saved : { "beginner-1": true, "beginner-2": true });
    const next = {};
    LESSON_LEVELS.forEach((l) => { next[l.id] = !!effective[l.id]; });
    setStudentPermissionForm(next);
    setStudentSavedForm(next);
    setStudentSavedRevision(revision);
  }, [selectedPermStudent, accounts]);

  const handleSavePermissions = async () => {
    if (!selectedPermTeacher) return;
    setBusy(true);
    setMessage("");
    let saveSucceeded = false;
    try {
      const result = await setTeacherLessonPermissions({
        targetUid: selectedPermTeacher,
        permissions: grantedKeys(permissionForm),
        expectedRevision: savedRevision
      });
      saveSucceeded = true;
      setSavedForm(grantedKeys(permissionForm));
      setSavedRevision(result?.lessonPermissionRevision ?? savedRevision + 1);
      setMessage("Lesson permissions saved.");
    } catch (error) {
      const code = String(error?.code || "");
      if (code === "aborted" || code === "functions/aborted") {
        setMessage("Permissions were changed by another administrator. Reload and retry.");
      } else if (code === "permission-denied" || code === "functions/permission-denied") {
        setMessage("You are not authorized to manage lesson permissions.");
      } else if (code === "failed-precondition" || code === "functions/failed-precondition") {
        setMessage("The target teacher account is not eligible for lesson permissions.");
      } else if (code === "invalid-argument" || code === "functions/invalid-argument") {
        setMessage("Invalid permission request. Please check your selections and try again.");
      } else if (code === "already-exists" || code === "functions/already-exists") {
        setMessage("This save operation was already processed. Refresh and try again.");
      } else if (code === "functions/unavailable" || code === "functions/deadline-exceeded") {
        setMessage("Network error. Please check your connection and try again.");
      } else {
        setMessage("Failed to save lesson permissions. Server error.");
      }
    } finally {
      setBusy(false);
    }
    if (saveSucceeded) {
      try { await refresh(); } catch { /* refresh failure must not mask a successful save */ }
    }
  };

  const handleSaveStudentPermissions = async () => {
    if (!selectedPermStudent) return;
    setBusy(true);
    setMessage("");
    let saveSucceeded = false;
    try {
      const result = await setStudentLessonPermissions({
        targetUid: selectedPermStudent,
        permissions: grantedKeys(studentPermissionForm),
        expectedRevision: studentSavedRevision
      });
      saveSucceeded = true;
      setStudentSavedForm(grantedKeys(studentPermissionForm));
      setStudentSavedRevision(result?.lessonPermissionRevision ?? studentSavedRevision + 1);
      setMessage("Student lesson permissions saved.");
    } catch (error) {
      const code = String(error?.code || "");
      if (code === "aborted" || code === "functions/aborted") {
        setMessage("Permissions were changed by another administrator. Reload and retry.");
      } else if (code === "permission-denied" || code === "functions/permission-denied") {
        setMessage("You are not authorized to manage lesson permissions.");
      } else if (code === "failed-precondition" || code === "functions/failed-precondition") {
        setMessage("The target student account is not eligible for lesson permissions.");
      } else if (code === "invalid-argument" || code === "functions/invalid-argument") {
        setMessage("Invalid permission request. Please check your selections and try again.");
      } else if (code === "already-exists" || code === "functions/already-exists") {
        setMessage("This save operation was already processed. Refresh and try again.");
      } else if (code === "functions/unavailable" || code === "functions/deadline-exceeded") {
        setMessage("Network error. Please check your connection and try again.");
      } else {
        setMessage("Failed to save student lesson permissions. Server error.");
      }
    } finally {
      setBusy(false);
    }
    if (saveSucceeded) {
      try { await refresh(); } catch { /* refresh failure must not mask a successful save */ }
    }
  };

  if (!authorizationReady || loading) return <main className="page"><section className="card">Loading authorization administration…</section></main>;
  if (!user || accountStatus !== "active" || !roles?.platformAdmin) return <main className="page"><section className="card">Platform Admin authorization is required.</section></main>;

  return (
    <main className="page" style={{ display: "grid", gap: 16 }}>
      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div><h1>Authorization Administration</h1><p>Manage trusted roles and account access. Teachers choose students directly from the live online list.</p></div>
          <Link className="btn" to="/admin">Teaching panel</Link>
        </div>
        {message && <p role="status">{message}</p>}
      </section>

      <section className="card">
        <h2>User accounts and roles</h2>
        <p>Accounts without an elevated role are Students by default. Choose an account in the selector to view its role and manage it.</p>
        {loadError && <p role="alert" style={{ color: "#991b1b", fontWeight: 600 }}>{loadError}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) minmax(170px, 220px) auto", gap: 12, alignItems: "end", margin: "16px 0 20px" }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span>Select user</span>
            <select value={selectedUid} onChange={(event) => setSelectedUid(event.target.value)} disabled={busy || accounts.length === 0}>
              <option value="">Choose a user account</option>
              {accounts.length === 0 && <option value="" disabled>No user accounts were returned</option>}
              {accounts.map((account) => {
                const prefix = account.email?.includes("@") ? account.email.split("@")[0] : account.uid;
                const role = currentRole(account);
                const roleLabel = role === "platformAdmin" ? "Platform Admin" : role === "teacher" ? "Teacher" : "Student";
                return <option key={account.uid} value={account.uid}>{prefix} · {account.email || account.uid} · {roleLabel} · {account.accountStatus}</option>;
              })}
            </select>
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span>Assign role</span>
            <select value={assignedRole} onChange={(event) => setAssignedRole(event.target.value)} disabled={busy}>
              <option value="teacher">Teacher</option>
              <option value="platformAdmin">Platform Admin</option>
            </select>
          </label>
          <button className="btn" type="button" disabled={busy || !canAssignSelectedRole} onClick={assignSelectedRole}>
            {busy ? "Saving…" : "Assign role"}
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <small>{accounts.length} user account{accounts.length === 1 ? "" : "s"} loaded</small>
          <button type="button" disabled={busy || loading} onClick={refresh}>Refresh accounts</button>
        </div>
        {selectedAccount && (
          <p role="status" style={{ marginTop: -8 }}>
            Selected: <strong>{selectedAccount.email?.split("@")[0] || selectedAccount.uid}</strong> · Current role: {selectedAccountRole === "platformAdmin" ? "Platform Admin" : selectedAccountRole === "teacher" ? "Teacher" : "Student (default)"}
            {!canAssignSelectedRole && selectedAccountRole !== assignedRole ? " · This account cannot receive an elevated role." : ""}
          </p>
        )}
        {selectedAccount && selectedAccountRole !== "student" && (
          <button type="button" disabled={busy} onClick={() => makeStudentByDefault(selectedAccount)}>
            Set Student (default)
          </button>
        )}
      </section>

      <section className="card">
        <h2>Account disablement</h2>
        <p>Disabling marks RTDB access disabled first, then disables Auth and revokes sessions. Re-enablement still requires Auth Console enablement and the account owner’s fresh sign-in.</p>
        {!selectedAccount && <p>Select an account above to manage its access.</p>}
        {selectedAccount?.pendingLifecycleOperation && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginTop: 8 }}>
            <span>{selectedAccount.email || selectedAccount.uid}: {selectedAccount.pendingLifecycleOperation.action} ({selectedAccount.pendingLifecycleOperation.authSyncState})</span>
            <button disabled={busy} onClick={() => {
              const confirmed = window.confirm("Use recovery only after confirming that the earlier Cloud Function worker and any Firebase Auth request have fully settled. If uncertain, leave the account disabled and do not continue.");
              if (!confirmed) return;
              run(() => recoverAccountLifecycle({
                targetUid: selectedAccount.uid,
                operationId: selectedAccount.pendingLifecycleOperation.operationId,
                confirmedNoOutstandingAuthRequest: true
              }));
            }}>Recover operation</button>
          </div>
        )}
        {selectedAccount
          && selectedAccount.accountStatus === "active"
          && selectedAccount.uid !== user.uid
          && !selectedAccount.pendingLifecycleOperation
          && (
            <button disabled={busy} onClick={() => run(() => disableAccount({ targetUid: selectedAccount.uid }))}>
              Disable {selectedAccount.email || selectedAccount.uid}
            </button>
          )}
      </section>

      <section className="card" style={{ marginTop: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <h2 style={{ margin: 0 }}>Teacher Lesson Access Permissions</h2>
          <button
            type="button"
            onClick={() => setPermCollapsed((p) => !p)}
            style={{ padding: "2px 8px", fontSize: 12 }}
          >
            {permCollapsed ? "Expand" : "Collapse"}
          </button>
        </div>
        {!permCollapsed && (
          <>
            <p>Grant or revoke individual lesson levels for a Teacher. Missing permission means access denied.</p>
            {loadError && <p role="alert" style={{ color: "#991b1b", fontWeight: 600 }}>{loadError}</p>}
            <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) auto", gap: 12, alignItems: "end", margin: "12px 0 16px" }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span>Select teacher</span>
                <select
                  value={selectedPermTeacher}
                  onChange={(event) => setSelectedPermTeacher(event.target.value)}
                  disabled={busy || teacherOptions.length === 0}
                >
                  <option value="">Choose a teacher</option>
                  {teacherOptions.length === 0 && <option value="" disabled>No teacher accounts found</option>}
                  {teacherOptions.map((account) => (
                    <option key={account.uid} value={account.uid}>
                      {account.email || account.uid} ({account.accountStatus})
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn"
                type="button"
                disabled={busy || !selectedPermTeacher}
                onClick={handleSavePermissions}
              >
                {busy && selectedPermTeacher ? "Saving…" : "Save Permissions"}
              </button>
            </div>
            {selectedPermTeacher && (
              <>
                <div style={{ margin: "12px 0", display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setPermissionForm(LESSON_LEVELS.reduce((acc, l) => ({ ...acc, [l.id]: true }), {}))}
                    disabled={busy || permDirty === false}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setPermissionForm(LESSON_LEVELS.reduce((acc, l) => ({ ...acc, [l.id]: false }), {}))}
                    disabled={busy || permDirty === false}
                  >
                    Clear All
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10, marginBottom: 12 }}>
                  {LESSON_LEVELS.map((level) => (
                    <label key={level.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={permissionForm[level.id] === true}
                        onChange={() => setPermissionForm((prev) => ({ ...prev, [level.id]: !prev[level.id] }))}
                        disabled={busy}
                      />
                      {level.label}
                    </label>
                  ))}
                </div>
                <p role="status" style={{ margin: "8px 0 4px 0", fontSize: 13 }}>
                  Saved: {savedLevels(savedForm).length ? savedLevels(savedForm).join(", ") : "No lesson levels authorized"}
                  {permDirty ? " · Unsaved changes" : ""}
                </p>
                {message && <p role="status">{message}</p>}
              </>
            )}
          </>
        )}
      </section>

      <section className="card" style={{ marginTop: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <h2 style={{ margin: 0 }}>Student Lesson Access Permissions</h2>
          <button
            type="button"
            onClick={() => setStudentPermCollapsed((p) => !p)}
            style={{ padding: "2px 8px", fontSize: 12 }}
          >
            {studentPermCollapsed ? "Expand" : "Collapse"}
          </button>
        </div>
        {!studentPermCollapsed && (
          <>
            <p>Grant or revoke individual lesson levels for a Student. Default access: Beginner Level 1 and Beginner Level 2 allowed. Missing permission means access denied.</p>
            {loadError && <p role="alert" style={{ color: "#991b1b", fontWeight: 600 }}>{loadError}</p>}
            <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) auto", gap: 12, alignItems: "end", margin: "12px 0 16px" }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span>Select student</span>
                <select
                  value={selectedPermStudent}
                  onChange={(event) => setSelectedPermStudent(event.target.value)}
                  disabled={busy || studentOptions.length === 0}
                >
                  <option value="">Choose a student account</option>
                  {studentOptions.length === 0 && <option value="" disabled>No student accounts found</option>}
                  {studentOptions.map((account) => (
                    <option key={account.uid} value={account.uid}>
                      {account.email || account.uid} ({account.accountStatus})
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn"
                type="button"
                disabled={busy || !selectedPermStudent}
                onClick={handleSaveStudentPermissions}
              >
                {busy && selectedPermStudent ? "Saving…" : "Save Permissions"}
              </button>
            </div>
            {selectedPermStudent && (
              <>
                <div style={{ margin: "12px 0", display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setStudentPermissionForm(LESSON_LEVELS.reduce((acc, l) => ({ ...acc, [l.id]: true }), {}))}
                    disabled={busy || studentPermDirty === false}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentPermissionForm(LESSON_LEVELS.reduce((acc, l) => ({ ...acc, [l.id]: false }), {}))}
                    disabled={busy || studentPermDirty === false}
                  >
                    Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentPermissionForm(LESSON_LEVELS.reduce((acc, l) => ({ ...acc, [l.id]: l.id === "beginner-1" || l.id === "beginner-2" }), {}))}
                    disabled={busy || studentPermDirty === false}
                  >
                    Reset to Default
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10, marginBottom: 12 }}>
                  {LESSON_LEVELS.map((level) => (
                    <label key={level.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={studentPermissionForm[level.id] === true}
                        onChange={() => setStudentPermissionForm((prev) => ({ ...prev, [level.id]: !prev[level.id] }))}
                        disabled={busy}
                      />
                      {level.label}
                    </label>
                  ))}
                </div>
                <p role="status" style={{ margin: "8px 0 4px 0", fontSize: 13 }}>
                  Saved: {studentSavedLevels(studentSavedForm).length ? studentSavedLevels(studentSavedForm).join(", ") : "No lesson levels authorized (defaults: Beginner 1 + 2)"}
                  {studentPermDirty ? " · Unsaved changes" : ""}
                </p>
                {message && <p role="status">{message}</p>}
              </>
            )}
          </>
        )}
      </section>

      <ManualCleanupSection parentBusy={busy} onMessage={setMessage} />

      <RtdbManagementSection />
    </main>
  );
}
