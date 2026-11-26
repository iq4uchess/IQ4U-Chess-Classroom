// Play admin mirror effects (extracted from src/pages/play.jsx in refactor phase E3).
//
// Owns two admin-mirror effects: E03 (mark this client as on the Play page so Admin's
// read-only watcher can auto-switch back) and E33 (listen to the admin `liveBoards/{uid}`
// push and reconcile the board, gated by `suppressLiveWriteRef`).
//
// Effect-order contract (blueprint §4 / §7 / §12): these two effects are NON-adjacent in the
// original 42-effect sequence (E03 is near the top, right after E02; E33 is near the bottom,
// right after E32), so per §7 this hook is called at TWO non-adjacent slots. `slot: "mark"`
// registers ONLY E03 at the E03 source position; `slot: "listen"` registers E33 at the E33
// source position. Because `slot` is a literal constant per call site the Rules of Hooks hold
// and the 42-effect sequence is byte-identical (Global Behavior Preservation Rule §0, which
// overrides the single-listing in §4).
//
// `updateLiveBoard`, `listenLiveBoard` and `normalizeFen` are imported directly (as in the
// original sources and mirroring the other extracted hooks); `ADMIN_LIVE_SYNC_MAX_AGE_MS` comes
// from `src/constants/playConstants.js`. All effect bodies, dep arrays and closure captures are
// relocated byte-for-byte. No runtime behavior is changed.
import { useEffect } from "react";
import { updateLiveBoard, listenLiveBoard, normalizeFen } from "../../services/firebase";
import { ADMIN_LIVE_SYNC_MAX_AGE_MS } from "../../constants/playConstants.js";

export function usePlayAdminMirror(deps) {
  const { slot } = deps;

  if (slot === "mark") {
    useEffect(() => {
      if (!deps.user?.uid) return;
      if (deps.suppressLiveWriteRef.current) return;
      updateLiveBoard(deps.user.uid, {
        page: "play",
        source: "student",
        roomId: deps.currentRoom || null
      }).catch(() => {});
    }, [deps.user?.uid]);
  }

  if (slot === "listen") {
    useEffect(() => {
      if (!deps.user?.uid) return;
      if (deps.liveBoardUnsubRef.current) {
        try { deps.liveBoardUnsubRef.current(); } catch {}
        deps.liveBoardUnsubRef.current = null;
      }
      deps.liveBoardUnsubRef.current = listenLiveBoard(deps.user.uid, (data) => {
        if (!data) return;
        if (data.source !== "admin") return;
        const isAdminReset = data.adminAction === "reset";
        if (deps.aiModeRef.current !== "none" && !isAdminReset) return;
        if (!deps.currentRoomRef.current) {
          const updatedAt = Number(data.updatedAt || 0);
          if (!updatedAt) return;
          if (Date.now() - updatedAt > ADMIN_LIVE_SYNC_MAX_AGE_MS) return;
        }
        const chess = deps.chessRef.current;
        if (!chess) return;
        deps.suppressLiveWriteRef.current = true;
        try {
          if (isAdminReset) {
            deps.roomMoveEpochRef.current += 1;
            deps.roomMovePendingRef.current = false;
            deps.redoRef.current = [];
            deps.moveHistoryRef.current = [];
            deps.gameStartFenRef.current = data.fen || chess.fen();
            deps.resetPositionPlayState();
            deps.setSelectedMoveIndex(-1);
            try {
              globalThis.__playTrainingResetForNewGame?.({ fenLoadedStart: false });
            } catch {}
          }
          if (data.fen) {
            try {
              chess.load(normalizeFen(data.fen));
            } catch {}
          }
          deps.updateGround();
          if (deps.groundRef.current) {
            if (Array.isArray(data.lastMove) && data.lastMove.length === 2) {
              deps.groundRef.current.set({ lastMove: data.lastMove });
            } else {
              deps.groundRef.current.set({ lastMove: [] });
            }
          }
          deps.updateNotation();
        } finally {
          deps.suppressLiveWriteRef.current = false;
        }
        if (isAdminReset) {
          if (!deps.currentRoomRef.current && data.fen) {
            try {
              localStorage.setItem(`iq4u_play_fen_${deps.user.uid}`, JSON.stringify({
                fen: data.fen,
                startingFen: data.fen,
                moveHistory: [],
                updatedAt: Date.now()
              }));
            } catch {}
          }
          updateLiveBoard(deps.user.uid, {
            adminAction: null,
            source: "student",
            page: "play",
            ...(!deps.currentRoomRef.current ? {
              moveHistory: [],
              roomId: null,
              lastMove: null,
              lastSan: null,
              lastUci: null,
              savedPlay: {
                fen: data.fen || chess.fen(),
                source: "student",
                page: "play",
                roomId: null,
                moveHistory: [],
                lastMove: [],
                updatedAt: Date.now()
              }
            } : {})
          }).catch(() => {});
        }
      });

      return () => {
        if (deps.liveBoardUnsubRef.current) {
          try { deps.liveBoardUnsubRef.current(); } catch {}
          deps.liveBoardUnsubRef.current = null;
        }
      };
    }, [deps.user?.uid, deps.aiMode]);
  }
}
