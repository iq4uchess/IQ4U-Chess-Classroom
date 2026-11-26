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

export { fenPositionKey };
