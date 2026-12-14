import { useEffect, useRef } from "react";
import { listenLocksForUids } from "../services/firebase.js";
import {
  getActionTarget as getActionTargetPure,
  getRoomParticipantUids as getRoomParticipantUidsPure
} from "../utils/lockTargets.js";

export function useBoardControlsLock({
  boardControlsLocks,
  setBoardControlsLocks,
  watches,
  watchTargets,
  liveGames,
  liveBoardsMap,
  setBoardControlsLock
}) {
  const activeLockUidsRef = useRef(new Set());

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
    departedUids.forEach((uid) => setBoardControlsLock(uid, false).catch(() => {}));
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
    activeLockUidsRef.current.forEach((uid) => setBoardControlsLock(uid, false).catch(() => {}));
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
    return uids.every((uid) => boardControlsLocks?.[uid] === true);
  };

  const toggleBoardControlsLock = (i) => {
    const uids = getBoardControlsLockUids(i);
    if (!uids.length) return;
    const next = !isBoardControlsLocked(i);
    uids.forEach((uid) => {
      setBoardControlsLock(uid, next).catch(() => {});
    });
  };

  const bulkUnlockBoardControls = () => {
    Object.keys(boardControlsLocks || {}).forEach((uid) => {
      setBoardControlsLock(uid, false).catch(() => {});
    });
  };

  return { getBoardControlsLockUids, isBoardControlsLocked, toggleBoardControlsLock, bulkUnlockBoardControls };
}
