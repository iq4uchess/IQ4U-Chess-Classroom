import { useEffect } from "react";
import { listenLocksForUids } from "../services/firebase.js";
import {
  getActionTarget as getActionTargetPure,
  getRoomParticipantUids as getRoomParticipantUidsPure,
  getWatchedStudentUids
} from "../utils/lockTargets.js";

export function useUndoLock({
  undoLocks,
  setUndoLocks,
  watches,
  watchTargets,
  liveGames,
  liveBoardsMap,
  setUndoLock
}) {
  // Undo Lock state (admin <-> student sync via undoLocks/{uid})
  useEffect(() => {
    const uids = getWatchedStudentUids(watchTargets, watches, liveGames, liveBoardsMap);
    const unsub = listenLocksForUids("undoLocks", uids, (locks) => setUndoLocks(locks || {}));
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [watches, liveGames, liveBoardsMap, watchTargets]);

  /* ================= UNDO LOCK ================= */
  // Resolve every student uid affected by board i's Undo Lock toggle.
  // A student target locks that student; a room target locks both players.
  const getUndoLockUids = (i) => {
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

  const isUndoLocked = (i) => {
    const uids = getUndoLockUids(i);
    if (!uids.length) return false;
    return uids.every((uid) => undoLocks?.[uid] === true);
  };

  const toggleUndoLock = (i) => {
    const uids = getUndoLockUids(i);
    if (!uids.length) return;
    const next = !isUndoLocked(i);
    uids.forEach((uid) => {
      setUndoLock(uid, next).catch(() => {});
    });
  };

  return { getUndoLockUids, isUndoLocked, toggleUndoLock };
}
