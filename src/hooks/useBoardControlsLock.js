import { useEffect, useRef, useState } from "react";
import { listenLocksForUids, listenBoardControlsLocks, getBoardControlsLocks } from "../services/firebase.js";
import {
  getActionTarget as getActionTargetPure,
  getRoomParticipantUids as getRoomParticipantUidsPure
} from "../utils/lockTargets.js";

function isLockEnabled(lockVal) {
  if (lockVal === true) return true;
  if (typeof lockVal === "object" && lockVal.enabled === true) return true;
  return false;
}

export function useBoardControlsLock({
  boardControlsLocks,
  setBoardControlsLocks,
  watches,
  watchTargets,
  liveGames,
  liveBoardsMap,
  setBoardControlsLock,
  ensureStudentWatchSession = null,
  invalidateStudentWatchSession = null,
  adminUid = null
}) {
  const activeLockUidsRef = useRef(new Set());
  const allLocksRef = useRef({});
  const staleCleanupDoneRef = useRef(false);
  const mountedAtRef = useRef(Date.now());
  const pendingBoardRefs = useRef({});
  const [lockError, setLockError] = useState(null);
  const [pendingBoardIndex, setPendingBoardIndex] = useState(null);

  // Board Controls Lock state (admin <-> student sync via boardControlsLocks/{uid})
  useEffect(() => {
    const uids = [];
    const boardCount = Math.max(8, Array.isArray(watches) ? watches.length : 0, Object.keys(watchTargets.current || {}).length);
    for (let i = 0; i < boardCount; i += 1) {
      const target = getActionTargetPure(i, watchTargets, watches || []);
      if (target?.type === "student" && target.id) {
        const roomId = liveBoardsMap?.[target.id]?.roomId;
        const roomUids = roomId ? getRoomParticipantUidsPure(roomId, liveGames, liveBoardsMap) : [];
        uids.push(...(roomUids.length ? roomUids : [target.id]));
      }
      if (target?.type === "room" && target.id) {
        uids.push(...getRoomParticipantUidsPure(target.id, liveGames, liveBoardsMap));
      }
    }
    const nextUids = new Set(uids);
    const departedUids = [...activeLockUidsRef.current].filter((uid) => !nextUids.has(uid));
    departedUids.forEach((uid) => setBoardControlsLock(uid, false, { requireExactOwnership: true }).catch(() => {}));
    activeLockUidsRef.current = nextUids;
    const unsub = listenLocksForUids("boardControlsLocks", uids, (locks) => setBoardControlsLocks(locks || {}));
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [watches, liveGames, liveBoardsMap, watchTargets]);

  // A lock belongs to the Admin's active board selection. Release any remaining
  // locks when leaving the Admin page so they cannot persist into the student's
  // next session without a selected board.
  useEffect(() => () => {
    activeLockUidsRef.current.forEach((uid) => setBoardControlsLock(uid, false, { requireExactOwnership: true }).catch(() => {}));
    activeLockUidsRef.current = new Set();
  }, []);

  /* ================= BOARD CONTROLS LOCK ================= */
  // Resolve every student uid affected by board i's Board Controls Lock toggle.
  // A student target locks that student; a room target locks both players.
  const getBoardControlsLockUids = (i) => {
    const target = getActionTargetPure(i, watchTargets, watches);
    if (!target?.id) return [];
    if (target.type === "room") return getRoomParticipantUidsPure(target.id, liveGames, liveBoardsMap);
    const roomId = liveBoardsMap?.[target.id]?.roomId;
    if (roomId) {
      const uids = getRoomParticipantUidsPure(roomId, liveGames, liveBoardsMap);
      if (uids.length) return uids;
    }
    return [target.id];
  };

  const isBoardControlsLocked = (i) => {
    const uids = getBoardControlsLockUids(i);
    if (!uids.length) return false;
    return uids.every((uid) => isLockEnabled(allLocksRef.current?.[uid] ?? boardControlsLocks?.[uid]));
  };

  const releaseOwnedAdminLocks = async (locksSnapshot) => {
    if (!adminUid) return;
    const snapshot = locksSnapshot || allLocksRef.current || {};
    const owned = Object.entries(snapshot)
      .filter(([, lock]) => lock && lock.enabled === true && lock.adminUid === adminUid)
      .map(([uid]) => uid);
    if (!owned.length) return;
    const results = await Promise.allSettled(owned.map((uid) => (
      setBoardControlsLock(uid, false, { requireExactOwnership: true })
    )));
    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length) console.warn("[boardLock] stale unlock failed", failures.map((f) => f.reason));
  };

  const invalidateUids = (uids) => {
    if (typeof invalidateStudentWatchSession === "function") {
      uids.forEach((uid) => invalidateStudentWatchSession(uid));
    }
  };

  const ensureWithRetry = async (uid) => {
    if (typeof ensureStudentWatchSession !== "function") return true;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let ok = false;
      try {
        const result = ensureStudentWatchSession(uid);
        ok = result === null || result === undefined || result === true || (await result) === true;
      } catch {
        ok = false;
      }
      if (ok) return true;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return false;
  };

  const toggleBoardControlsLock = async (i) => {
    if (pendingBoardRefs.current[i]) return false;
    const uids = getBoardControlsLockUids(i);
    if (!uids.length) {
      setLockError("Select a student or game before toggling the Board Controls Lock.");
      return false;
    }
    let currentLocks = boardControlsLocks || allLocksRef.current;
    try {
      const fresh = await getBoardControlsLocks(uids);
      if (fresh && Object.keys(fresh).length) currentLocks = fresh;
    } catch {
      // Fall back to the cached listener state if the one-time read fails.
    }
    const next = !uids.every((uid) => isLockEnabled(currentLocks?.[uid] ?? allLocksRef.current?.[uid]));
    const attemptUids = [...uids];
    pendingBoardRefs.current[i] = true;
    setPendingBoardIndex(i);
    setLockError(null);
    // Clear any cached ensureStudentWatchSession promise from a prior
    // subscribeToStudent call so the lock path always re-invokes the callables.
    invalidateUids(attemptUids);
    try {
      if (next) {
        for (const uid of attemptUids) {
          const ok = await ensureWithRetry(uid);
          if (!ok) {
            invalidateUids([uid]);
            setLockError(`Could not initialize the teaching session/watch for ${uid}. The Board Controls Lock was not applied. Check the student/teacher session and try again.`);
            return false;
          }
        }
      }
      const results = await Promise.allSettled(attemptUids.map((uid) => (
        setBoardControlsLock(uid, next, next ? {} : { requireExactOwnership: true })
      )));
      const failures = results.filter((r) => r.status === "rejected");
      if (failures.length) {
        const first = failures[0].reason;
        const message = first?.message || first?.code || "Unknown error";
        invalidateUids(attemptUids);
        setLockError(`Board Controls Lock ${next ? "enable" : "disable"} failed: ${message}`);
        return false;
      }
      if (next) {
        const currentUids = getBoardControlsLockUids(i);
        if (currentUids.some((uid) => !attemptUids.includes(uid))) {
          invalidateUids(attemptUids);
          await Promise.allSettled(attemptUids.map((uid) => (
            setBoardControlsLock(uid, false, { requireExactOwnership: true }).catch(() => {})
          )));
          setLockError("The watched board changed while the lock was being applied; the lock was not applied to the new board.");
          return false;
        }
      }
      return true;
    } catch (e) {
      setLockError(`Board Controls Lock failed: ${e?.message || e?.code || "Unknown error"}`);
      return false;
    } finally {
      delete pendingBoardRefs.current[i];
      setPendingBoardIndex(null);
    }
  };

  const bulkUnlockBoardControls = async () => {
    const uids = new Set([
      ...Object.keys(boardControlsLocks || {}),
      ...Object.keys(allLocksRef.current || {}),
      ...activeLockUidsRef.current
    ]);
    const results = await Promise.allSettled([...uids].map((uid) => (
      setBoardControlsLock(uid, false, { requireExactOwnership: true })
    )));
    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length) {
      setLockError(`Bulk board-controls unlock failed for ${failures.length} target(s).`);
      return false;
    }
    return true;
  };

  useEffect(() => {
    if (!adminUid) return undefined;
    const unsub = listenBoardControlsLocks((locks) => {
      allLocksRef.current = locks || {};
      if (staleCleanupDoneRef.current) return;
      staleCleanupDoneRef.current = true;
      const stale = Object.entries(locks || {})
        .filter(([, lock]) => lock && lock.enabled === true && lock.adminUid === adminUid && (!lock.timestamp || Number(lock.timestamp) < mountedAtRef.current))
        .map(([uid]) => uid);
      if (stale.length) {
        stale.forEach((uid) => {
          setBoardControlsLock(uid, false, { requireExactOwnership: true }).catch(() => {});
        });
      }
    });
    return () => { try { unsub?.(); } catch {} };
  }, [adminUid, setBoardControlsLock]);

  useEffect(() => {
    if (!adminUid) return undefined;
    let releaseOnConnect = false;
    const releaseOwned = async () => { await releaseOwnedAdminLocks(allLocksRef.current); };
    const onOffline = () => { releaseOnConnect = true; releaseOwned(); };
    const onOnline = () => { if (releaseOnConnect) { releaseOnConnect = false; releaseOwned(); } };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [adminUid, setBoardControlsLock]);

  return {
    getBoardControlsLockUids,
    isBoardControlsLocked,
    toggleBoardControlsLock,
    bulkUnlockBoardControls,
    lockError,
    clearLockError: () => setLockError(null),
    pendingBoardIndex
  };
}
