import { fenPositionKey } from "./fenUtils.js";

export const getActionTarget = (i, watchTargets, watches) => {
  if (watchTargets.current[i]) return watchTargets.current[i];
  let persisted = watches[i];
  try {
    persisted = persisted || localStorage.getItem(`admin_watch_board_${i}`);
  } catch {}
  if (persisted?.startsWith("room:")) return { type: "room", id: persisted.slice(5) };
  if (persisted?.startsWith("student:")) return { type: "student", id: persisted.slice(8) };
  return null;
};

export const getRoomParticipantUids = (roomId, liveGames, liveBoardsMap) => {
  if (!roomId) return [];
  const game = liveGames.find((g) => g.roomId === roomId);
  const uids = Array.isArray(game?.participants) ? game.participants : [];
  if (uids.length) return uids;
  return Object.keys(liveBoardsMap || {}).filter((uid) => liveBoardsMap?.[uid]?.roomId === roomId);
};

export const getWatchedStudentUids = (watchTargets, watches, liveGames, liveBoardsMap) => {
  const boardCount = Math.max(8, Array.isArray(watches) ? watches.length : 0, Object.keys(watchTargets.current || {}).length);
  const uids = new Set();
  for (let i = 0; i < boardCount; i += 1) {
    const target = getActionTarget(i, watchTargets, watches || []);
    if (!target?.id) continue;
    if (target.type === "room") getRoomParticipantUids(target.id, liveGames || [], liveBoardsMap || {}).forEach((uid) => uids.add(uid));
    else uids.add(target.id);
  }
  return [...uids];
};

export { fenPositionKey };
