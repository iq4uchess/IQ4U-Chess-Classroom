import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import {
  disableAccount,
  listAuthorizationAccounts,
  recoverAccountLifecycle,
  setTrustedRole
} from "../services/authorizationClient.js";

export default function AuthorizationAdmin() {
  const { user, roles, accountStatus, authorizationReady } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedUid, setSelectedUid] = useState("");
  const [assignedRole, setAssignedRole] = useState("teacher");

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
    </main>
  );
}
