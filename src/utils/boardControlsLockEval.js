const PRESENCE_FRESH_MS = 90_000;

export function isPresenceRecordOnline(presenceVal, now = Date.now()) {
  if (!presenceVal || typeof presenceVal !== "object") return false;
  if (presenceVal.connections && typeof presenceVal.connections === "object") {
    const activeConn = Object.values(presenceVal.connections).some((conn) => {
      if (!conn || conn.online === false) return false;
      const lastActive = Number(conn.lastActive ?? conn.lastActiveAt);
      if (!Number.isFinite(lastActive) || lastActive <= 0) return true;
      return now - lastActive <= PRESENCE_FRESH_MS;
    });
    if (activeConn) return true;
    if (Object.keys(presenceVal.connections).length > 0) return false;
  }
  if (presenceVal.online === true) {
    const lastActive = Number(presenceVal.lastActive ?? presenceVal.lastActiveAt);
    if (!Number.isFinite(lastActive) || lastActive <= 0) return true;
    return now - lastActive <= PRESENCE_FRESH_MS;
  }
  return false;
}

/**
 * Pure realtime evaluator for `boardControlsLocks/{studentUid}`.
 * Validates Admin UID, live presence, active teaching session + generation,
 * watch assignment/generation, and watch lease expiration.
 */
export function evaluateRealtimeBoardControlsLock({
  lockVal,
  studentUid,
  adminOnline,
  session,
  pair,
  now = Date.now()
}) {
  if (!lockVal || lockVal === true || typeof lockVal !== "object" || lockVal.enabled !== true) {
    return { locked: false, reason: lockVal === true ? "legacy-boolean" : "disabled" };
  }
  if (!studentUid || typeof lockVal.adminUid !== "string" || !lockVal.adminUid) {
    return { locked: false, reason: "missing-admin-uid" };
  }
  if (adminOnline !== true) {
    return { locked: false, reason: "admin-offline" };
  }
  if (!lockVal.sessionId || !session || session.status !== "active" || session.activeSessionId !== lockVal.sessionId) {
    return { locked: false, reason: "session-inactive-or-mismatch" };
  }
  if (lockVal.sessionGeneration !== undefined && Number(session.generation) !== Number(lockVal.sessionGeneration)) {
    return { locked: false, reason: "session-generation-mismatch" };
  }
  const isSessionMember = session.primaryTeacherUid === lockVal.adminUid
    || session.members?.[lockVal.adminUid]?.status === "active";
  if (!isSessionMember) {
    return { locked: false, reason: "admin-not-in-session" };
  }
  if (!pair || pair.assignment?.active === false || pair.watch?.enabled !== true) {
    return { locked: false, reason: "watch-disabled" };
  }
  if (lockVal.watchGeneration !== undefined && pair.watch?.watchGeneration !== undefined
    && Number(pair.watch.watchGeneration) !== Number(lockVal.watchGeneration)) {
    return { locked: false, reason: "watch-generation-mismatch" };
  }
  const leaseUntil = Number(pair.watch?.leaseUntil || lockVal.leaseUntil || 0);
  if (!Number.isFinite(leaseUntil) || leaseUntil <= now) {
    return { locked: false, reason: "watch-lease-expired" };
  }
  return { locked: true, leaseUntil, remainingMs: leaseUntil - now };
}
