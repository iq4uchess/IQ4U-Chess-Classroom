import { useEffect } from "react";

// Debug console logging hooks (P28) — E8 + E9.
//
// E8 logs the liveGames (room) state whenever it changes; E9 logs the
// watchable/profile/liveBoards presence maps. Both are pure console.log/debug
// effects with no side effects on Firebase/Stockfish/sync behavior. They are
// moved byte-for-byte from admin.jsx so the global effect order
// L1 -> E1 -> E2 -> E3 ... -> E8 -> E9 -> ... -> E12 is preserved: this hook is
// called at the E8 slot (after useAdminWatch / E11, before useEngineTeardown /
// E12).
export function useAdminDebugLogs({
  liveGames,
  watchableStudents,
  profileMap,
  liveBoardsMap
}) {
  // High-frequency debug serialization is dev-only. `[AL]`/`[DIAG]` test
  // instrumentation is emitted elsewhere and is never gated here.
  const debugEnabled = Boolean(import.meta.env?.DEV);
  useEffect(() => {
    if (!debugEnabled) return;
    console.log("[ROOM DEBUG] REACT STATE", JSON.stringify({
      timestamp: Date.now(),
      liveGamesLength: liveGames.length,
      roomIds: liveGames.map((game) => game.roomId)
    }));
  }, [liveGames, debugEnabled]);

  // Debug: log watchable and profile data to help diagnose missing labels
  useEffect(() => {
    if (!debugEnabled) return;
    try {
      console.debug("[admin.debug] watchableStudents:", watchableStudents);
      console.debug("[admin.debug] profileMap keys:", Object.keys(profileMap || {}));
      console.debug("[admin.debug] liveBoardsMap keys:", Object.keys(liveBoardsMap || {}));
    } catch (e) {}
  }, [watchableStudents, profileMap, liveBoardsMap, debugEnabled]);
}
