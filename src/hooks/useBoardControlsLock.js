import { useEffect } from "react";
import { listenBoardControlsLocks } from "../services/firebase.js";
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
  // Board Controls Lock state (admin <-> student sync via boardControlsLocks/{uid})
  useEffect(() => {
    const unsub = listenBoardControlsLocks((locks) => setBoardControlsLocks(locks || {}));
    return () => {
      try { unsub?.(); } catch {}
    };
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
